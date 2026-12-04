import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { schema } from './schema.js';

export interface SqliteStatementLike {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

export interface SqliteRawClient {
  exec(sql: string): void;
  pragma?(pragma: string): unknown;
  prepare(sql: string): SqliteStatementLike;
  transaction<TArgs extends unknown[], TReturn>(
    fn: (...args: TArgs) => TReturn,
  ): (...args: TArgs) => TReturn;
  close(): void;
}

export interface SqliteConnection {
  raw: SqliteRawClient;
  db: BetterSQLite3Database<typeof schema>;
  close(): void;
}

const SCHEMA_DDL = `
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS files (
  path TEXT PRIMARY KEY,
  lang TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  role_tag TEXT NOT NULL,
  is_legacy INTEGER NOT NULL DEFAULT 0,
  hotspot_score REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS symbols (
  id TEXT PRIMARY KEY,
  file_path TEXT NOT NULL REFERENCES files(path) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  signature TEXT NOT NULL,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  exported INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_symbols_file_path ON symbols(file_path);

CREATE TABLE IF NOT EXISTS edges (
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  edge_type TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 1,
  PRIMARY KEY (source_id, target_id, edge_type)
);

CREATE INDEX IF NOT EXISTS idx_edges_source ON edges(source_id);
CREATE INDEX IF NOT EXISTS idx_edges_target ON edges(target_id);

CREATE TABLE IF NOT EXISTS db_entities (
  table_name TEXT PRIMARY KEY,
  schema_name TEXT NOT NULL,
  columns_json TEXT NOT NULL,
  relations_json TEXT NOT NULL,
  mapped_symbol_id TEXT
);

CREATE TABLE IF NOT EXISTS co_changes (
  file_a TEXT NOT NULL,
  file_b TEXT NOT NULL,
  co_commit_count INTEGER NOT NULL,
  confidence_score REAL NOT NULL,
  last_seen_at TEXT NOT NULL,
  PRIMARY KEY (file_a, file_b)
);

CREATE TABLE IF NOT EXISTS business_flows (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  domain TEXT NOT NULL,
  entry_point_id TEXT,
  path_nodes_json TEXT NOT NULL,
  summary TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS learned_rules (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  rule_text TEXT NOT NULL,
  scope_glob TEXT NOT NULL,
  status TEXT NOT NULL,
  source_pr TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_state (
  repo_id TEXT PRIMARY KEY,
  current_branch TEXT NOT NULL,
  last_indexed_sha TEXT,
  last_synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conflicts (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  dominant_pattern TEXT NOT NULL,
  legacy_pattern TEXT NOT NULL,
  dominant_files_json TEXT NOT NULL,
  legacy_files_json TEXT NOT NULL,
  recency_score_dominant REAL NOT NULL,
  recency_score_legacy REAL NOT NULL,
  resolution TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS technology_profile (
  key TEXT PRIMARY KEY,
  profile_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_reports (
  id TEXT PRIMARY KEY,
  repo_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  report_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sync_reports_repo_created ON sync_reports(repo_id, created_at);

CREATE VIRTUAL TABLE IF NOT EXISTS symbols_fts USING fts5(
  symbol_id UNINDEXED,
  file_path,
  name,
  signature
);
`;

interface BunStatementLike {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  finalize?: () => void;
  isFinalized?: boolean;
}

interface BunSqliteDatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): BunStatementLike;
  query?(sql: string): BunStatementLike;
  transaction<TArgs extends unknown[], TReturn>(
    fn: (...args: TArgs) => TReturn,
  ): (...args: TArgs) => TReturn;
  close(throwOnError?: boolean): void;
}

export function createSqliteConnection(dbPath: string): SqliteConnection {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const isBunRuntime = typeof process.versions?.bun === 'string';

  if (isBunRuntime) {
    try {
      const require = createRequire(import.meta.url);
      const { Database: BunDatabase } = require('bun:sqlite') as {
        Database: new (path: string) => BunSqliteDatabaseLike;
      };
      const { drizzle: drizzleBun } = require('drizzle-orm/bun-sqlite') as {
        drizzle: (
          client: BunSqliteDatabaseLike,
          opts: { schema: typeof schema },
        ) => BetterSQLite3Database<typeof schema>;
      };

      const bunDb = new BunDatabase(dbPath);
      const trackedStatements = new Set<BunStatementLike>();
      const origPrepare = bunDb.prepare.bind(bunDb);
      const origQuery = bunDb.query?.bind(bunDb);

      bunDb.prepare = (sql: string): BunStatementLike => {
        const stmt = origPrepare(sql);
        trackedStatements.add(stmt);
        return stmt;
      };
      if (origQuery) {
        bunDb.query = (sql: string): BunStatementLike => {
          const stmt = origQuery(sql);
          trackedStatements.add(stmt);
          return stmt;
        };
      }

      bunDb.exec(SCHEMA_DDL);
      const db = drizzleBun(bunDb, { schema });
      const raw: SqliteRawClient = {
        exec: (sql) => bunDb.exec(sql),
        prepare: (sql) => bunDb.prepare(sql),
        transaction: (fn) => bunDb.transaction(fn),
        close: () => {
          for (const stmt of trackedStatements) {
            try {
              if (!stmt.isFinalized) stmt.finalize?.();
            } catch {
              // Ignore already-finalized statement
            }
          }
          trackedStatements.clear();
          try {
            bunDb.exec('PRAGMA wal_checkpoint(TRUNCATE);');
          } catch {
            // Ignore for :memory: or read-only DB
          }
          bunDb.close(false);
        },
      };
      return { raw, db, close: () => raw.close() };
    } catch {
      // Fallback to better-sqlite3 below if bun:sqlite wrapper is unavailable
    }
  }

  const sqlite = new Database(dbPath);
  sqlite.exec(SCHEMA_DDL);
  const db = drizzle(sqlite, { schema });
  const raw: SqliteRawClient = {
    exec: (sql) => {
      sqlite.exec(sql);
    },
    prepare: (sql) => sqlite.prepare(sql),
    transaction: (fn) => sqlite.transaction(fn),
    close: () => sqlite.close(),
  };

  return {
    raw,
    db,
    close: () => raw.close(),
  };
}

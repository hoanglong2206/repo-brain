import { desc, eq, inArray, or, sql } from 'drizzle-orm';
import type {
  CodeEdge,
  CoChangePair,
  ConflictCategory,
  ConflictItem,
  ConflictResolution,
  DbColumn,
  DbEntity,
  DbRelation,
  EdgeType,
  FileNode,
  FullScanSnapshotPayload,
  IGraphRepository,
  LearnedRule,
  LearnedRuleStatus,
  RepoStats,
  SubgraphTraversalResult,
  SymbolKind,
  SymbolNode,
  SyncChangeReport,
  SyncState,
  TechnologyProfile,
  BusinessFlow,
} from '@repo-brain/core-domain';
import {
  createSqliteConnection,
  type SqliteConnection,
  type SqliteStatementLike,
} from './connection.js';
import {
  businessFlowsTable,
  coChangesTable,
  conflictsTable,
  dbEntitiesTable,
  edgesTable,
  filesTable,
  learnedRulesTable,
  symbolsTable,
  syncReportsTable,
  syncStateTable,
  technologyProfileTable,
} from './schema.js';

const SQLITE_IN_CHUNK = 400;

export class SqliteGraphRepository implements IGraphRepository {
  private readonly conn: SqliteConnection;
  private readonly stmtCache = new Map<string, SqliteStatementLike>();

  constructor(dbPath = ':memory:') {
    this.conn = createSqliteConnection(dbPath);
  }

  private getStmt(key: string, querySql: string): SqliteStatementLike {
    let cached = this.stmtCache.get(key);
    if (!cached) {
      cached = this.conn.raw.prepare(querySql);
      this.stmtCache.set(key, cached);
    }
    return cached;
  }

  close(): void {
    this.stmtCache.clear();
    this.conn.close();
  }

  async upsertFiles(files: FileNode[]): Promise<void> {
    if (files.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      this.upsertFilesInternal(files);
    });
    runTx();
  }

  private upsertFilesInternal(files: FileNode[]): void {
    const stmt = this.getStmt(
      'upsertFiles',
      `INSERT INTO files (path, lang, content_hash, role_tag, is_legacy, hotspot_score, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET
         lang = excluded.lang,
         content_hash = excluded.content_hash,
         role_tag = excluded.role_tag,
         is_legacy = excluded.is_legacy,
         hotspot_score = excluded.hotspot_score,
         updated_at = excluded.updated_at`,
    );
    for (const file of files) {
      stmt.run(
        file.path,
        file.lang,
        file.contentHash,
        file.roleTag,
        file.isLegacy ? 1 : 0,
        file.hotspotScore,
        file.updatedAt,
      );
    }
  }

  async deleteFiles(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      const existingSymbols = this.conn.db
        .select({ id: symbolsTable.id })
        .from(symbolsTable)
        .where(inArray(symbolsTable.filePath, paths))
        .all();

      const symbolIds = existingSymbols.map((s) => s.id);
      if (symbolIds.length > 0) {
        this.conn.db
          .delete(edgesTable)
          .where(
            or(inArray(edgesTable.sourceId, symbolIds), inArray(edgesTable.targetId, symbolIds)),
          )
          .run();
      }

      const deleteFts = this.conn.raw.prepare('DELETE FROM symbols_fts WHERE file_path = ?');
      for (const filePath of paths) {
        deleteFts.run(filePath);
      }

      this.conn.db.delete(filesTable).where(inArray(filesTable.path, paths)).run();
    });
    runTx();
  }

  async getFiles(options?: { excludeLegacy?: boolean }): Promise<FileNode[]> {
    const rows = options?.excludeLegacy
      ? this.conn.db.select().from(filesTable).where(eq(filesTable.isLegacy, false)).all()
      : this.conn.db.select().from(filesTable).all();

    return rows.map((row) => ({
      path: row.path,
      lang: row.lang,
      contentHash: row.contentHash,
      roleTag: row.roleTag,
      isLegacy: row.isLegacy,
      hotspotScore: row.hotspotScore,
      updatedAt: row.updatedAt,
    }));
  }

  async markFilesLegacy(paths: string[], isLegacy: boolean): Promise<void> {
    if (paths.length === 0) return;
    this.conn.db.update(filesTable).set({ isLegacy }).where(inArray(filesTable.path, paths)).run();
  }

  async replaceFileSymbols(filePath: string, symbols: SymbolNode[]): Promise<void> {
    const runTx = this.conn.raw.transaction(() => {
      this.conn.db.delete(symbolsTable).where(eq(symbolsTable.filePath, filePath)).run();
      this.conn.raw.prepare('DELETE FROM symbols_fts WHERE file_path = ?').run(filePath);
      this.insertSymbolsInternal(symbols);
    });
    runTx();
  }

  async upsertSymbols(symbols: SymbolNode[]): Promise<void> {
    if (symbols.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      this.insertSymbolsInternal(symbols);
    });
    runTx();
  }

  private insertSymbolsInternal(symbols: SymbolNode[]): void {
    if (symbols.length === 0) return;
    const upsertSym = this.getStmt(
      'upsertSymbol',
      `INSERT INTO symbols (id, file_path, name, kind, signature, start_line, end_line, exported)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         file_path = excluded.file_path,
         name = excluded.name,
         kind = excluded.kind,
         signature = excluded.signature,
         start_line = excluded.start_line,
         end_line = excluded.end_line,
         exported = excluded.exported`,
    );
    const deleteFts = this.getStmt('deleteFtsById', 'DELETE FROM symbols_fts WHERE symbol_id = ?');
    const insertFts = this.getStmt(
      'insertFts',
      'INSERT INTO symbols_fts (symbol_id, file_path, name, signature) VALUES (?, ?, ?, ?)',
    );

    for (const sym of symbols) {
      upsertSym.run(
        sym.id,
        sym.filePath,
        sym.name,
        sym.kind,
        sym.signature,
        sym.startLine,
        sym.endLine,
        sym.exported ? 1 : 0,
      );
      deleteFts.run(sym.id);
      insertFts.run(sym.id, sym.filePath, sym.name, sym.signature);
    }
  }

  async getSymbolsByFiles(filePaths: string[]): Promise<SymbolNode[]> {
    if (filePaths.length === 0) return [];
    const rows = this.conn.db
      .select()
      .from(symbolsTable)
      .where(inArray(symbolsTable.filePath, filePaths))
      .all();
    return rows.map(mapSymbolRow);
  }

  async getAllSymbols(): Promise<SymbolNode[]> {
    return this.conn.db.select().from(symbolsTable).all().map(mapSymbolRow);
  }

  async searchSymbolsFts(query: string, limit = 25): Promise<SymbolNode[]> {
    const tokens = query.match(/[a-zA-Z0-9_]+/g) ?? [];
    if (tokens.length === 0) {
      return [];
    }

    const matchExpr = tokens.map((t) => `"${t}"*`).join(' OR ');
    const stmt = this.conn.raw.prepare(
      `SELECT symbol_id FROM symbols_fts WHERE symbols_fts MATCH ? ORDER BY bm25(symbols_fts) LIMIT ?`,
    );
    const matchedRows = stmt.all(matchExpr, limit) as Array<{ symbol_id: string }>;

    if (matchedRows.length === 0) {
      return [];
    }

    const ids = matchedRows.map((r) => r.symbol_id);
    const rows = this.conn.db
      .select()
      .from(symbolsTable)
      .where(inArray(symbolsTable.id, ids))
      .all();

    const byId = new Map(rows.map((r) => [r.id, mapSymbolRow(r)]));
    return ids.map((id) => byId.get(id)).filter((item): item is SymbolNode => item !== undefined);
  }

  async replaceFileOutgoingEdges(sourceFilePath: string, edges: CodeEdge[]): Promise<void> {
    const runTx = this.conn.raw.transaction(() => {
      const fileSymbols = this.conn.db
        .select({ id: symbolsTable.id })
        .from(symbolsTable)
        .where(eq(symbolsTable.filePath, sourceFilePath))
        .all();

      const symbolIds = fileSymbols.map((s) => s.id);
      if (symbolIds.length > 0) {
        this.conn.db.delete(edgesTable).where(inArray(edgesTable.sourceId, symbolIds)).run();
      }

      const sourcePrefix = `${sourceFilePath.replace(/\\/g, '/')}::%`;
      this.conn.raw.prepare('DELETE FROM edges WHERE source_id LIKE ?').run(sourcePrefix);

      this.insertEdgesInternal(edges);
    });
    runTx();
  }

  async upsertEdges(edges: CodeEdge[]): Promise<void> {
    if (edges.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      this.insertEdgesInternal(edges);
    });
    runTx();
  }

  private insertEdgesInternal(edges: CodeEdge[]): void {
    if (edges.length === 0) return;
    const upsertEdge = this.getStmt(
      'upsertEdge',
      `INSERT INTO edges (source_id, target_id, edge_type, weight)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(source_id, target_id, edge_type) DO UPDATE SET weight = excluded.weight`,
    );
    for (const edge of edges) {
      upsertEdge.run(edge.sourceId, edge.targetId, edge.edgeType, edge.weight);
    }
  }

  async getAllEdges(): Promise<CodeEdge[]> {
    return this.conn.db
      .select()
      .from(edgesTable)
      .all()
      .map((row) => ({
        sourceId: row.sourceId,
        targetId: row.targetId,
        edgeType: row.edgeType as EdgeType,
        weight: row.weight,
      }));
  }

  private fetchSymbolsMapByIds(ids: string[]): Map<string, SymbolNode> {
    const result = new Map<string, SymbolNode>();
    if (ids.length === 0) return result;
    for (let i = 0; i < ids.length; i += SQLITE_IN_CHUNK) {
      const chunk = ids.slice(i, i + SQLITE_IN_CHUNK);
      const placeholders = chunk.map(() => '?').join(', ');
      const rows = this.conn.raw
        .prepare(
          `SELECT id, file_path AS filePath, name, kind, signature, start_line AS startLine, end_line AS endLine, exported
           FROM symbols WHERE id IN (${placeholders})`,
        )
        .all(...chunk) as Array<{
        id: string;
        filePath: string;
        name: string;
        kind: string;
        signature: string;
        startLine: number;
        endLine: number;
        exported: number;
      }>;
      for (const row of rows) {
        result.set(row.id, {
          id: row.id,
          filePath: row.filePath,
          name: row.name,
          kind: row.kind as SymbolKind,
          signature: row.signature,
          startLine: row.startLine,
          endLine: row.endLine,
          exported: Boolean(row.exported),
        });
      }
    }
    return result;
  }

  private fetchLegacyFilesSet(filePaths: string[]): Set<string> {
    const legacy = new Set<string>();
    if (filePaths.length === 0) return legacy;
    for (let i = 0; i < filePaths.length; i += SQLITE_IN_CHUNK) {
      const chunk = filePaths.slice(i, i + SQLITE_IN_CHUNK);
      const placeholders = chunk.map(() => '?').join(', ');
      const rows = this.conn.raw
        .prepare(`SELECT path FROM files WHERE path IN (${placeholders}) AND is_legacy = 1`)
        .all(...chunk) as Array<{ path: string }>;
      for (const row of rows) {
        legacy.add(row.path);
      }
    }
    return legacy;
  }

  private fetchIncidentEdgesForFrontier(frontierIds: string[]): CodeEdge[] {
    if (frontierIds.length === 0) return [];
    const seen = new Set<string>();
    const edges: CodeEdge[] = [];
    for (let i = 0; i < frontierIds.length; i += SQLITE_IN_CHUNK) {
      const chunk = frontierIds.slice(i, i + SQLITE_IN_CHUNK);
      const placeholders = chunk.map(() => '?').join(', ');
      const rows = this.conn.raw
        .prepare(
          `SELECT source_id AS sourceId, target_id AS targetId, edge_type AS edgeType, weight
           FROM edges WHERE source_id IN (${placeholders})
           UNION
           SELECT source_id AS sourceId, target_id AS targetId, edge_type AS edgeType, weight
           FROM edges WHERE target_id IN (${placeholders})`,
        )
        .all(...chunk, ...chunk) as Array<{
        sourceId: string;
        targetId: string;
        edgeType: string;
        weight: number;
      }>;
      for (const row of rows) {
        const key = `${row.sourceId}->${row.targetId}:${row.edgeType}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push({
          sourceId: row.sourceId,
          targetId: row.targetId,
          edgeType: row.edgeType as EdgeType,
          weight: row.weight,
        });
      }
    }
    return edges;
  }

  async traverseSubgraphBfs(
    seedSymbolIds: string[],
    depth: number,
    options?: { excludeLegacy?: boolean },
  ): Promise<SubgraphTraversalResult> {
    const excludeLegacy = options?.excludeLegacy ?? true;
    const extractModuleFile = (nodeId: string): string | null =>
      nodeId.endsWith('::__module__') ? nodeId.slice(0, -'::__module__'.length) : null;

    const visitedNodes = new Set<string>();
    const visitedModuleFiles = new Set<string>();
    const excludedLegacyFiles = new Set<string>();
    const collectedSymbols = new Map<string, SymbolNode>();
    const symbolDistances: Record<string, number> = {};
    const collectedEdgeKeys = new Set<string>();
    const collectedEdges: CodeEdge[] = [];

    const seedSymMap = this.fetchSymbolsMapByIds(seedSymbolIds);
    const seedFileCandidates = new Set<string>();
    for (const seedId of seedSymbolIds) {
      const sym = seedSymMap.get(seedId);
      const file = sym?.filePath ?? extractModuleFile(seedId);
      if (file) seedFileCandidates.add(file);
    }
    const seedLegacyFiles = excludeLegacy
      ? this.fetchLegacyFilesSet([...seedFileCandidates])
      : new Set<string>();

    let frontier: string[] = [];
    for (const seedId of seedSymbolIds) {
      const sym = seedSymMap.get(seedId);
      const moduleFile = sym?.filePath ?? extractModuleFile(seedId);
      if (moduleFile && excludeLegacy && seedLegacyFiles.has(moduleFile)) {
        excludedLegacyFiles.add(moduleFile);
        continue;
      }
      if (!visitedNodes.has(seedId)) {
        visitedNodes.add(seedId);
        frontier.push(seedId);
        if (sym) {
          collectedSymbols.set(sym.id, sym);
          symbolDistances[sym.id] = 0;
        } else if (moduleFile) {
          visitedModuleFiles.add(moduleFile);
        }
      }
    }

    for (let currentDist = 0; currentDist < depth && frontier.length > 0; currentDist++) {
      const nextDist = currentDist + 1;
      const frontierSet = new Set(frontier);
      const incidentEdges = this.fetchIncidentEdgesForFrontier(frontier);

      const candidateNeighborIds: string[] = [];
      for (const edge of incidentEdges) {
        if (frontierSet.has(edge.sourceId) && !visitedNodes.has(edge.targetId)) {
          candidateNeighborIds.push(edge.targetId);
        }
        if (frontierSet.has(edge.targetId) && !visitedNodes.has(edge.sourceId)) {
          candidateNeighborIds.push(edge.sourceId);
        }
      }

      const uniqueCandidates = Array.from(new Set(candidateNeighborIds));
      const neighborSymMap = this.fetchSymbolsMapByIds(uniqueCandidates);
      const neighborFileCandidates = new Set<string>();
      for (const id of uniqueCandidates) {
        const file = neighborSymMap.get(id)?.filePath ?? extractModuleFile(id);
        if (file) neighborFileCandidates.add(file);
      }
      const neighborLegacyFiles = excludeLegacy
        ? this.fetchLegacyFilesSet([...neighborFileCandidates])
        : new Set<string>();

      const nextFrontier: string[] = [];
      for (const edge of incidentEdges) {
        const sourceInFrontier = frontierSet.has(edge.sourceId);
        const targetInFrontier = frontierSet.has(edge.targetId);
        const endpoints: string[] = [];
        if (sourceInFrontier) endpoints.push(edge.targetId);
        if (targetInFrontier && edge.sourceId !== edge.targetId) endpoints.push(edge.sourceId);

        for (const neighborId of endpoints) {
          const neighborSym = neighborSymMap.get(neighborId);
          const neighborFile = neighborSym?.filePath ?? extractModuleFile(neighborId);
          if (neighborFile && excludeLegacy && neighborLegacyFiles.has(neighborFile)) {
            excludedLegacyFiles.add(neighborFile);
            continue;
          }

          const edgeKey = `${edge.sourceId}->${edge.targetId}:${edge.edgeType}`;
          if (!collectedEdgeKeys.has(edgeKey)) {
            collectedEdgeKeys.add(edgeKey);
            collectedEdges.push(edge);
          }

          if (!visitedNodes.has(neighborId)) {
            visitedNodes.add(neighborId);
            if (neighborSym) {
              collectedSymbols.set(neighborSym.id, neighborSym);
              symbolDistances[neighborSym.id] = nextDist;
            } else if (neighborFile) {
              visitedModuleFiles.add(neighborFile);
            }
            nextFrontier.push(neighborId);
          }
        }
      }

      frontier = nextFrontier;
    }

    const visitedFiles = Array.from(
      new Set([...[...collectedSymbols.values()].map((s) => s.filePath), ...visitedModuleFiles]),
    );

    return {
      symbols: [...collectedSymbols.values()],
      edges: collectedEdges,
      visitedFiles,
      excludedLegacyFilesCount: excludedLegacyFiles.size,
      symbolDistances,
    };
  }

  async upsertDbEntities(entities: DbEntity[]): Promise<void> {
    if (entities.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      this.upsertDbEntitiesInternal(entities);
    });
    runTx();
  }

  private upsertDbEntitiesInternal(entities: DbEntity[]): void {
    const stmt = this.getStmt(
      'upsertDbEntity',
      `INSERT INTO db_entities (table_name, schema_name, columns_json, relations_json, mapped_symbol_id)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(table_name) DO UPDATE SET
         schema_name = excluded.schema_name,
         columns_json = excluded.columns_json,
         relations_json = excluded.relations_json,
         mapped_symbol_id = excluded.mapped_symbol_id`,
    );
    for (const entity of entities) {
      stmt.run(
        entity.tableName,
        entity.schemaName,
        JSON.stringify(entity.columns),
        JSON.stringify(entity.relations),
        entity.mappedSymbolId,
      );
    }
  }

  async getDbEntities(): Promise<DbEntity[]> {
    return this.conn.db
      .select()
      .from(dbEntitiesTable)
      .all()
      .map((row) => ({
        tableName: row.tableName,
        schemaName: row.schemaName,
        columns: JSON.parse(row.columnsJson) as DbColumn[],
        relations: JSON.parse(row.relationsJson) as DbRelation[],
        mappedSymbolId: row.mappedSymbolId,
      }));
  }

  async upsertCoChanges(pairs: CoChangePair[]): Promise<void> {
    if (pairs.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      this.upsertCoChangesInternal(pairs);
    });
    runTx();
  }

  private upsertCoChangesInternal(pairs: CoChangePair[]): void {
    const stmt = this.getStmt(
      'upsertCoChange',
      `INSERT INTO co_changes (file_a, file_b, co_commit_count, confidence_score, last_seen_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(file_a, file_b) DO UPDATE SET
         co_commit_count = excluded.co_commit_count,
         confidence_score = excluded.confidence_score,
         last_seen_at = excluded.last_seen_at`,
    );
    for (const pair of pairs) {
      stmt.run(pair.fileA, pair.fileB, pair.coCommitCount, pair.confidenceScore, pair.lastSeenAt);
    }
  }

  async getStrongCoChanges(filePaths: string[], minConfidence: number): Promise<CoChangePair[]> {
    if (filePaths.length === 0) return [];
    const rows = this.conn.db
      .select()
      .from(coChangesTable)
      .where(
        sql`(${inArray(coChangesTable.fileA, filePaths)} OR ${inArray(coChangesTable.fileB, filePaths)}) AND ${coChangesTable.confidenceScore} > ${minConfidence}`,
      )
      .all();

    return rows.map((row) => ({
      fileA: row.fileA,
      fileB: row.fileB,
      coCommitCount: row.coCommitCount,
      confidenceScore: row.confidenceScore,
      lastSeenAt: row.lastSeenAt,
    }));
  }

  async upsertBusinessFlows(flows: BusinessFlow[]): Promise<void> {
    if (flows.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      this.upsertBusinessFlowsInternal(flows);
    });
    runTx();
  }

  private upsertBusinessFlowsInternal(flows: BusinessFlow[]): void {
    const stmt = this.getStmt(
      'upsertBusinessFlow',
      `INSERT INTO business_flows (id, name, domain, entry_point_id, path_nodes_json, summary, verified)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         domain = excluded.domain,
         entry_point_id = excluded.entry_point_id,
         path_nodes_json = excluded.path_nodes_json,
         summary = excluded.summary,
         verified = excluded.verified`,
    );
    for (const flow of flows) {
      stmt.run(
        flow.id,
        flow.name,
        flow.domain,
        flow.entryPointId,
        JSON.stringify(flow.pathNodes),
        flow.summary,
        flow.verified ? 1 : 0,
      );
    }
  }

  async deleteBusinessFlowsByEntryFiles(filePaths: string[]): Promise<void> {
    if (filePaths.length === 0) return;
    const delStmt = this.getStmt(
      'deleteFlowByEntryPrefix',
      'DELETE FROM business_flows WHERE entry_point_id LIKE ?',
    );
    const runTx = this.conn.raw.transaction(() => {
      for (const fp of filePaths) {
        const normalized = fp.replace(/\\/g, '/');
        delStmt.run(`${normalized}::%`);
      }
    });
    runTx();
  }

  async getBusinessFlows(): Promise<BusinessFlow[]> {
    return this.conn.db
      .select()
      .from(businessFlowsTable)
      .all()
      .map((row) => ({
        id: row.id,
        name: row.name,
        domain: row.domain,
        entryPointId: row.entryPointId,
        pathNodes: JSON.parse(row.pathNodesJson) as string[],
        summary: row.summary,
        verified: row.verified,
      }));
  }

  async updateBusinessFlow(
    id: string,
    patch: Partial<Pick<BusinessFlow, 'name' | 'domain' | 'summary' | 'pathNodes' | 'verified'>>,
  ): Promise<BusinessFlow | null> {
    const existing = this.conn.db
      .select()
      .from(businessFlowsTable)
      .where(eq(businessFlowsTable.id, id))
      .get();
    if (!existing) return null;

    const updated: BusinessFlow = {
      id: existing.id,
      name: patch.name ?? existing.name,
      domain: patch.domain ?? existing.domain,
      entryPointId: existing.entryPointId,
      pathNodes: patch.pathNodes ?? (JSON.parse(existing.pathNodesJson) as string[]),
      summary: patch.summary ?? existing.summary,
      verified: patch.verified ?? existing.verified,
    };

    this.conn.db
      .update(businessFlowsTable)
      .set({
        name: updated.name,
        domain: updated.domain,
        pathNodesJson: JSON.stringify(updated.pathNodes),
        summary: updated.summary,
        verified: updated.verified,
      })
      .where(eq(businessFlowsTable.id, id))
      .run();

    return updated;
  }

  async upsertConflicts(conflicts: ConflictItem[]): Promise<void> {
    if (conflicts.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      for (const c of conflicts) {
        this.conn.db
          .insert(conflictsTable)
          .values({
            id: c.id,
            category: c.category,
            title: c.title,
            description: c.description,
            dominantPattern: c.dominantPattern,
            legacyPattern: c.legacyPattern,
            dominantFilesJson: JSON.stringify(c.dominantFiles),
            legacyFilesJson: JSON.stringify(c.legacyFiles),
            recencyScoreDominant: c.recencyScoreDominant,
            recencyScoreLegacy: c.recencyScoreLegacy,
            resolution: c.resolution,
          })
          .onConflictDoUpdate({
            target: conflictsTable.id,
            set: {
              category: c.category,
              title: c.title,
              description: c.description,
              dominantPattern: c.dominantPattern,
              legacyPattern: c.legacyPattern,
              dominantFilesJson: JSON.stringify(c.dominantFiles),
              legacyFilesJson: JSON.stringify(c.legacyFiles),
              recencyScoreDominant: c.recencyScoreDominant,
              recencyScoreLegacy: c.recencyScoreLegacy,
            },
          })
          .run();
      }
    });
    runTx();
  }

  async getConflicts(): Promise<ConflictItem[]> {
    return this.conn.db
      .select()
      .from(conflictsTable)
      .all()
      .map((row) => ({
        id: row.id,
        category: row.category as ConflictCategory,
        title: row.title,
        description: row.description,
        dominantPattern: row.dominantPattern,
        legacyPattern: row.legacyPattern,
        dominantFiles: JSON.parse(row.dominantFilesJson) as string[],
        legacyFiles: JSON.parse(row.legacyFilesJson) as string[],
        recencyScoreDominant: row.recencyScoreDominant,
        recencyScoreLegacy: row.recencyScoreLegacy,
        resolution: row.resolution as ConflictResolution,
      }));
  }

  async resolveConflict(id: string, resolution: ConflictResolution): Promise<ConflictItem | null> {
    const existing = this.conn.db
      .select()
      .from(conflictsTable)
      .where(eq(conflictsTable.id, id))
      .get();
    if (!existing) return null;

    this.conn.db.update(conflictsTable).set({ resolution }).where(eq(conflictsTable.id, id)).run();

    return {
      id: existing.id,
      category: existing.category as ConflictCategory,
      title: existing.title,
      description: existing.description,
      dominantPattern: existing.dominantPattern,
      legacyPattern: existing.legacyPattern,
      dominantFiles: JSON.parse(existing.dominantFilesJson) as string[],
      legacyFiles: JSON.parse(existing.legacyFilesJson) as string[],
      recencyScoreDominant: existing.recencyScoreDominant,
      recencyScoreLegacy: existing.recencyScoreLegacy,
      resolution,
    };
  }

  async insertLearnedRule(rule: LearnedRule): Promise<LearnedRule> {
    this.conn.db
      .insert(learnedRulesTable)
      .values({
        id: rule.id,
        title: rule.title,
        ruleText: rule.ruleText,
        scopeGlob: rule.scopeGlob,
        status: rule.status,
        sourcePr: rule.sourcePr,
        createdAt: rule.createdAt,
      })
      .onConflictDoUpdate({
        target: learnedRulesTable.id,
        set: {
          title: rule.title,
          ruleText: rule.ruleText,
          scopeGlob: rule.scopeGlob,
          status: rule.status,
          sourcePr: rule.sourcePr,
        },
      })
      .run();
    return rule;
  }

  async getLearnedRules(status?: LearnedRuleStatus): Promise<LearnedRule[]> {
    const rows = status
      ? this.conn.db
          .select()
          .from(learnedRulesTable)
          .where(eq(learnedRulesTable.status, status))
          .all()
      : this.conn.db.select().from(learnedRulesTable).all();

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      ruleText: row.ruleText,
      scopeGlob: row.scopeGlob,
      status: row.status as LearnedRuleStatus,
      sourcePr: row.sourcePr,
      createdAt: row.createdAt,
    }));
  }

  async updateLearnedRuleStatus(
    id: string,
    status: LearnedRuleStatus,
    scopeGlob?: string,
    patch?: { title?: string; ruleText?: string },
  ): Promise<LearnedRule | null> {
    const existing = this.conn.db
      .select()
      .from(learnedRulesTable)
      .where(eq(learnedRulesTable.id, id))
      .get();
    if (!existing) return null;

    const nextScope = scopeGlob ?? existing.scopeGlob;
    const nextTitle = patch?.title?.trim() || existing.title;
    const nextRuleText = patch?.ruleText?.trim() || existing.ruleText;
    this.conn.db
      .update(learnedRulesTable)
      .set({ status, scopeGlob: nextScope, title: nextTitle, ruleText: nextRuleText })
      .where(eq(learnedRulesTable.id, id))
      .run();

    return {
      id: existing.id,
      title: nextTitle,
      ruleText: nextRuleText,
      scopeGlob: nextScope,
      status,
      sourcePr: existing.sourcePr,
      createdAt: existing.createdAt,
    };
  }

  async getSyncState(repoId: string): Promise<SyncState | null> {
    const row = this.conn.db
      .select()
      .from(syncStateTable)
      .where(eq(syncStateTable.repoId, repoId))
      .get();
    if (!row) return null;
    return {
      repoId: row.repoId,
      currentBranch: row.currentBranch,
      lastIndexedSha: row.lastIndexedSha,
      lastSyncedAt: row.lastSyncedAt,
    };
  }

  async saveSyncState(state: SyncState): Promise<void> {
    this.conn.db
      .insert(syncStateTable)
      .values({
        repoId: state.repoId,
        currentBranch: state.currentBranch,
        lastIndexedSha: state.lastIndexedSha,
        lastSyncedAt: state.lastSyncedAt,
      })
      .onConflictDoUpdate({
        target: syncStateTable.repoId,
        set: {
          currentBranch: state.currentBranch,
          lastIndexedSha: state.lastIndexedSha,
          lastSyncedAt: state.lastSyncedAt,
        },
      })
      .run();
  }

  async saveSyncReport(repoId: string, report: SyncChangeReport): Promise<void> {
    const id = `sync_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.conn.db
      .insert(syncReportsTable)
      .values({
        id,
        repoId,
        createdAt: report.syncedAt,
        reportJson: JSON.stringify(report),
      })
      .run();

    const rows = this.conn.db
      .select({ id: syncReportsTable.id })
      .from(syncReportsTable)
      .where(eq(syncReportsTable.repoId, repoId))
      .orderBy(desc(syncReportsTable.createdAt))
      .all();
    const staleIds = rows.slice(20).map((r) => r.id);
    if (staleIds.length > 0) {
      this.conn.db.delete(syncReportsTable).where(inArray(syncReportsTable.id, staleIds)).run();
    }
  }

  async getLatestSyncReport(repoId: string): Promise<SyncChangeReport | null> {
    const row = this.conn.db
      .select()
      .from(syncReportsTable)
      .where(eq(syncReportsTable.repoId, repoId))
      .orderBy(desc(syncReportsTable.createdAt))
      .get();
    return row ? (JSON.parse(row.reportJson) as SyncChangeReport) : null;
  }

  async getTechnologyProfile(): Promise<TechnologyProfile | null> {
    const row = this.conn.db
      .select()
      .from(technologyProfileTable)
      .where(eq(technologyProfileTable.key, 'latest'))
      .get();
    return row ? (JSON.parse(row.profileJson) as TechnologyProfile) : null;
  }

  async saveTechnologyProfile(profile: TechnologyProfile): Promise<void> {
    this.conn.db
      .insert(technologyProfileTable)
      .values({ key: 'latest', profileJson: JSON.stringify(profile) })
      .onConflictDoUpdate({
        target: technologyProfileTable.key,
        set: { profileJson: JSON.stringify(profile) },
      })
      .run();
  }

  async clearAll(): Promise<void> {
    const runTx = this.conn.raw.transaction(() => {
      this.clearAllInternal();
    });
    runTx();
  }

  private clearAllInternal(): void {
    this.conn.raw.exec(`
      DELETE FROM edges;
      DELETE FROM symbols;
      DELETE FROM symbols_fts;
      DELETE FROM db_entities;
      DELETE FROM co_changes;
      DELETE FROM business_flows;
      DELETE FROM conflicts;
      DELETE FROM technology_profile;
      DELETE FROM files;
    `);
  }

  async replaceFullScanSnapshot(snapshot: FullScanSnapshotPayload): Promise<void> {
    const runTx = this.conn.raw.transaction(() => {
      this.clearAllInternal();
      this.upsertFilesInternal(snapshot.files);
      this.insertSymbolsInternal(snapshot.symbols);
      this.insertEdgesInternal(snapshot.edges);
      this.upsertDbEntitiesInternal(snapshot.dbEntities);
      this.upsertCoChangesInternal(snapshot.coChanges);
      for (const c of snapshot.conflicts) {
        this.conn.db
          .insert(conflictsTable)
          .values({
            id: c.id,
            category: c.category,
            title: c.title,
            description: c.description,
            dominantPattern: c.dominantPattern,
            legacyPattern: c.legacyPattern,
            dominantFilesJson: JSON.stringify(c.dominantFiles),
            legacyFilesJson: JSON.stringify(c.legacyFiles),
            recencyScoreDominant: c.recencyScoreDominant,
            recencyScoreLegacy: c.recencyScoreLegacy,
            resolution: c.resolution,
          })
          .onConflictDoUpdate({
            target: conflictsTable.id,
            set: {
              category: c.category,
              title: c.title,
              description: c.description,
              dominantPattern: c.dominantPattern,
              legacyPattern: c.legacyPattern,
              dominantFilesJson: JSON.stringify(c.dominantFiles),
              legacyFilesJson: JSON.stringify(c.legacyFiles),
              recencyScoreDominant: c.recencyScoreDominant,
              recencyScoreLegacy: c.recencyScoreLegacy,
            },
          })
          .run();
      }
      for (const rule of snapshot.learnedRules) {
        this.conn.db
          .insert(learnedRulesTable)
          .values({
            id: rule.id,
            title: rule.title,
            ruleText: rule.ruleText,
            scopeGlob: rule.scopeGlob,
            status: rule.status,
            sourcePr: rule.sourcePr,
            createdAt: rule.createdAt,
          })
          .onConflictDoUpdate({
            target: learnedRulesTable.id,
            set: {
              title: rule.title,
              ruleText: rule.ruleText,
              scopeGlob: rule.scopeGlob,
              status: rule.status,
              sourcePr: rule.sourcePr,
            },
          })
          .run();
      }
      this.upsertBusinessFlowsInternal(snapshot.flows);
      this.conn.db
        .insert(technologyProfileTable)
        .values({ key: 'latest', profileJson: JSON.stringify(snapshot.technologyProfile) })
        .onConflictDoUpdate({
          target: technologyProfileTable.key,
          set: { profileJson: JSON.stringify(snapshot.technologyProfile) },
        })
        .run();
      this.conn.db
        .insert(syncStateTable)
        .values({
          repoId: snapshot.syncState.repoId,
          currentBranch: snapshot.syncState.currentBranch,
          lastIndexedSha: snapshot.syncState.lastIndexedSha,
          lastSyncedAt: snapshot.syncState.lastSyncedAt,
        })
        .onConflictDoUpdate({
          target: syncStateTable.repoId,
          set: {
            currentBranch: snapshot.syncState.currentBranch,
            lastIndexedSha: snapshot.syncState.lastIndexedSha,
            lastSyncedAt: snapshot.syncState.lastSyncedAt,
          },
        })
        .run();
    });
    runTx();
  }

  async getStats(): Promise<RepoStats> {
    const row = this.getStmt(
      'getStats',
      `SELECT
        (SELECT COUNT(*) FROM files) AS filesCount,
        (SELECT COUNT(*) FROM symbols) AS symbolsCount,
        (SELECT COUNT(*) FROM edges) AS edgesCount,
        (SELECT COUNT(*) FROM db_entities) AS dbEntitiesCount,
        (SELECT COUNT(*) FROM business_flows) AS flowsCount,
        (SELECT COUNT(*) FROM conflicts WHERE resolution = 'pending') AS pendingConflictsCount,
        (SELECT COUNT(*) FROM learned_rules WHERE status = 'pending') AS pendingRulesCount`,
    ).get() as RepoStats;

    return {
      filesCount: row?.filesCount ?? 0,
      symbolsCount: row?.symbolsCount ?? 0,
      edgesCount: row?.edgesCount ?? 0,
      dbEntitiesCount: row?.dbEntitiesCount ?? 0,
      flowsCount: row?.flowsCount ?? 0,
      pendingConflictsCount: row?.pendingConflictsCount ?? 0,
      pendingRulesCount: row?.pendingRulesCount ?? 0,
    };
  }
}

function mapSymbolRow(row: typeof symbolsTable.$inferSelect): SymbolNode {
  return {
    id: row.id,
    filePath: row.filePath,
    name: row.name,
    kind: row.kind as SymbolKind,
    signature: row.signature,
    startLine: row.startLine,
    endLine: row.endLine,
    exported: row.exported,
  };
}

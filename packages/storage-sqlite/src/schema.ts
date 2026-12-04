import { integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const filesTable = sqliteTable('files', {
  path: text('path').primaryKey(),
  lang: text('lang').notNull(),
  contentHash: text('content_hash').notNull(),
  roleTag: text('role_tag').notNull(),
  isLegacy: integer('is_legacy', { mode: 'boolean' }).notNull().default(false),
  hotspotScore: real('hotspot_score').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
});

export const symbolsTable = sqliteTable('symbols', {
  id: text('id').primaryKey(),
  filePath: text('file_path')
    .notNull()
    .references(() => filesTable.path, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind').notNull(),
  signature: text('signature').notNull(),
  startLine: integer('start_line').notNull(),
  endLine: integer('end_line').notNull(),
  exported: integer('exported', { mode: 'boolean' }).notNull().default(false),
});

export const edgesTable = sqliteTable(
  'edges',
  {
    sourceId: text('source_id').notNull(),
    targetId: text('target_id').notNull(),
    edgeType: text('edge_type').notNull(),
    weight: real('weight').notNull().default(1),
  },
  (table) => [primaryKey({ columns: [table.sourceId, table.targetId, table.edgeType] })],
);

export const dbEntitiesTable = sqliteTable('db_entities', {
  tableName: text('table_name').primaryKey(),
  schemaName: text('schema_name').notNull(),
  columnsJson: text('columns_json').notNull(),
  relationsJson: text('relations_json').notNull(),
  mappedSymbolId: text('mapped_symbol_id'),
});

export const coChangesTable = sqliteTable(
  'co_changes',
  {
    fileA: text('file_a').notNull(),
    fileB: text('file_b').notNull(),
    coCommitCount: integer('co_commit_count').notNull(),
    confidenceScore: real('confidence_score').notNull(),
    lastSeenAt: text('last_seen_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.fileA, table.fileB] })],
);

export const businessFlowsTable = sqliteTable('business_flows', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  domain: text('domain').notNull(),
  entryPointId: text('entry_point_id'),
  pathNodesJson: text('path_nodes_json').notNull(),
  summary: text('summary').notNull(),
  verified: integer('verified', { mode: 'boolean' }).notNull().default(false),
});

export const learnedRulesTable = sqliteTable('learned_rules', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  ruleText: text('rule_text').notNull(),
  scopeGlob: text('scope_glob').notNull(),
  status: text('status').notNull(),
  sourcePr: text('source_pr').notNull(),
  createdAt: text('created_at').notNull(),
});

export const syncStateTable = sqliteTable('sync_state', {
  repoId: text('repo_id').primaryKey(),
  currentBranch: text('current_branch').notNull(),
  lastIndexedSha: text('last_indexed_sha'),
  lastSyncedAt: text('last_synced_at').notNull(),
});

export const conflictsTable = sqliteTable('conflicts', {
  id: text('id').primaryKey(),
  category: text('category').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  dominantPattern: text('dominant_pattern').notNull(),
  legacyPattern: text('legacy_pattern').notNull(),
  dominantFilesJson: text('dominant_files_json').notNull(),
  legacyFilesJson: text('legacy_files_json').notNull(),
  recencyScoreDominant: real('recency_score_dominant').notNull(),
  recencyScoreLegacy: real('recency_score_legacy').notNull(),
  resolution: text('resolution').notNull(),
});

export const technologyProfileTable = sqliteTable('technology_profile', {
  key: text('key').primaryKey(),
  profileJson: text('profile_json').notNull(),
});

export const syncReportsTable = sqliteTable('sync_reports', {
  id: text('id').primaryKey(),
  repoId: text('repo_id').notNull(),
  createdAt: text('created_at').notNull(),
  reportJson: text('report_json').notNull(),
});

export const schema = {
  filesTable,
  symbolsTable,
  edgesTable,
  dbEntitiesTable,
  coChangesTable,
  businessFlowsTable,
  learnedRulesTable,
  syncStateTable,
  conflictsTable,
  technologyProfileTable,
  syncReportsTable,
};

export type EdgeType = 'IMPORTS' | 'CALLS' | 'IMPLEMENTS' | 'USES_TABLE' | 'EXPOSES_ROUTE';

export type SymbolKind =
  | 'function'
  | 'class'
  | 'interface'
  | 'type'
  | 'method'
  | 'variable'
  | 'route'
  | 'component';

export interface FileNode {
  path: string;
  lang: string;
  contentHash: string;
  roleTag: string;
  isLegacy: boolean;
  hotspotScore: number;
  updatedAt: string;
}

export interface SymbolNode {
  id: string;
  filePath: string;
  name: string;
  kind: SymbolKind;
  signature: string;
  startLine: number;
  endLine: number;
  exported: boolean;
}

export interface CodeEdge {
  sourceId: string;
  targetId: string;
  edgeType: EdgeType;
  weight: number;
}

export interface DbColumn {
  name: string;
  type: string;
  nullable: boolean;
  isPrimaryKey: boolean;
}

export interface DbRelation {
  field: string;
  targetTable: string;
  kind: 'one-to-one' | 'one-to-many' | 'many-to-one' | 'many-to-many';
}

export interface DbEntity {
  tableName: string;
  schemaName: string;
  columns: DbColumn[];
  relations: DbRelation[];
  mappedSymbolId: string | null;
}

export interface CoChangePair {
  fileA: string;
  fileB: string;
  coCommitCount: number;
  confidenceScore: number;
  lastSeenAt: string;
}

export interface SyncState {
  repoId: string;
  currentBranch: string;
  lastIndexedSha: string | null;
  lastSyncedAt: string;
}

export type ConflictCategory =
  | 'naming'
  | 'architecture'
  | 'state-management'
  | 'api-style'
  | 'git-convention';

export type ConflictResolution = 'pending' | 'adopt_dominant' | 'mark_legacy_ignore' | 'keep_both';

export interface ConflictItem {
  id: string;
  category: ConflictCategory;
  title: string;
  description: string;
  dominantPattern: string;
  legacyPattern: string;
  dominantFiles: string[];
  legacyFiles: string[];
  recencyScoreDominant: number;
  recencyScoreLegacy: number;
  resolution: ConflictResolution;
}

export interface RepoStats {
  filesCount: number;
  symbolsCount: number;
  edgesCount: number;
  dbEntitiesCount: number;
  flowsCount: number;
  pendingConflictsCount: number;
  pendingRulesCount: number;
}

export type SyncChangeCategory =
  | 'feature'
  | 'bugfix'
  | 'schema'
  | 'refactor'
  | 'removal'
  | 'chore';

export interface SyncCommitSummary {
  sha: string;
  subject: string;
  intent: SyncChangeCategory;
}

export interface SyncFileChangeDetail {
  filePath: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  previousPath?: string;
  addedSymbols: string[];
  modifiedSymbols: string[];
  removedSymbols: string[];
  addedRoutes: string[];
  removedRoutes: string[];
  schemaChanges: string[];
}

export interface SyncChangeReport {
  fromSha: string | null;
  toSha: string | null;
  syncedAt: string;
  headline: string;
  summaryLines: string[];
  dominantIntent: SyncChangeCategory;
  commits: SyncCommitSummary[];
  fileChanges: SyncFileChangeDetail[];
  affectedFlowIds: string[];
  affectedFlowNames: string[];
}

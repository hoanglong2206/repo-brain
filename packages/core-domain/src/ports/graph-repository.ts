import type {
  CodeEdge,
  CoChangePair,
  ConflictItem,
  ConflictResolution,
  DbEntity,
  FileNode,
  RepoStats,
  SymbolNode,
  SyncChangeReport,
  SyncState,
} from '../entities/graph.js';
import type { BusinessFlow, LearnedRule, LearnedRuleStatus } from '../entities/knowledge.js';
import type { TechnologyProfile } from '../entities/technology-profile.js';

export interface FullScanSnapshotPayload {
  files: FileNode[];
  symbols: SymbolNode[];
  edges: CodeEdge[];
  dbEntities: DbEntity[];
  coChanges: CoChangePair[];
  conflicts: ConflictItem[];
  learnedRules: LearnedRule[];
  flows: BusinessFlow[];
  technologyProfile: TechnologyProfile;
  syncState: SyncState;
}

export interface SubgraphTraversalResult {
  symbols: SymbolNode[];
  edges: CodeEdge[];
  visitedFiles: string[];
  excludedLegacyFilesCount: number;
  /** Optional shortest BFS hop distance by node/symbol ID (`0` for seeds). */
  symbolDistances?: Record<string, number>;
}

export interface IGraphRepository {
  upsertFiles(files: FileNode[]): Promise<void>;
  deleteFiles(paths: string[]): Promise<void>;
  getFiles(options?: { excludeLegacy?: boolean }): Promise<FileNode[]>;
  markFilesLegacy(paths: string[], isLegacy: boolean): Promise<void>;

  replaceFileSymbols(filePath: string, symbols: SymbolNode[]): Promise<void>;
  upsertSymbols(symbols: SymbolNode[]): Promise<void>;
  getSymbolsByFiles(filePaths: string[]): Promise<SymbolNode[]>;
  getAllSymbols(): Promise<SymbolNode[]>;
  searchSymbolsFts(query: string, limit?: number): Promise<SymbolNode[]>;

  replaceFileOutgoingEdges(sourceFilePath: string, edges: CodeEdge[]): Promise<void>;
  upsertEdges(edges: CodeEdge[]): Promise<void>;
  getAllEdges(): Promise<CodeEdge[]>;
  traverseSubgraphBfs(
    seedSymbolIds: string[],
    depth: number,
    options?: { excludeLegacy?: boolean },
  ): Promise<SubgraphTraversalResult>;

  upsertDbEntities(entities: DbEntity[]): Promise<void>;
  getDbEntities(): Promise<DbEntity[]>;

  upsertCoChanges(pairs: CoChangePair[]): Promise<void>;
  getStrongCoChanges(filePaths: string[], minConfidence: number): Promise<CoChangePair[]>;

  upsertBusinessFlows(flows: BusinessFlow[]): Promise<void>;
  getBusinessFlows(): Promise<BusinessFlow[]>;
  deleteBusinessFlowsByEntryFiles?(filePaths: string[]): Promise<void>;
  updateBusinessFlow(
    id: string,
    patch: Partial<Pick<BusinessFlow, 'name' | 'domain' | 'summary' | 'pathNodes' | 'verified'>>,
  ): Promise<BusinessFlow | null>;

  upsertConflicts(conflicts: ConflictItem[]): Promise<void>;
  getConflicts(): Promise<ConflictItem[]>;
  resolveConflict(id: string, resolution: ConflictResolution): Promise<ConflictItem | null>;

  insertLearnedRule(rule: LearnedRule): Promise<LearnedRule>;
  getLearnedRules(status?: LearnedRuleStatus): Promise<LearnedRule[]>;
  updateLearnedRuleStatus(
    id: string,
    status: LearnedRuleStatus,
    scopeGlob?: string,
    patch?: { title?: string; ruleText?: string },
  ): Promise<LearnedRule | null>;

  getSyncState(repoId: string): Promise<SyncState | null>;
  saveSyncState(state: SyncState): Promise<void>;
  saveSyncReport?(repoId: string, report: SyncChangeReport): Promise<void>;
  getLatestSyncReport?(repoId: string): Promise<SyncChangeReport | null>;

  getTechnologyProfile(): Promise<TechnologyProfile | null>;
  saveTechnologyProfile(profile: TechnologyProfile): Promise<void>;

  clearAll(): Promise<void>;
  replaceFullScanSnapshot?(snapshot: FullScanSnapshotPayload): Promise<void>;
  getStats(): Promise<RepoStats>;
}

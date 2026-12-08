import type { DirectoryMap } from './directory-map.js';
import type {
  CoChangePair,
  CodeEdge,
  ConflictCategory,
  ConflictItem,
  ConflictResolution,
  DbEntity,
  FileNode,
  SymbolNode,
  SyncChangeReport,
} from './graph.js';
import type { TechnologyProfile } from './technology-profile.js';

export interface BusinessFlow {
  id: string;
  name: string;
  domain: string;
  entryPointId: string | null;
  pathNodes: string[];
  summary: string;
  verified: boolean;
}

export type LearnedRuleStatus = 'pending' | 'approved' | 'rejected';

export interface LearnedRule {
  id: string;
  title: string;
  ruleText: string;
  scopeGlob: string;
  status: LearnedRuleStatus;
  sourcePr: string;
  createdAt: string;
}

export interface NamingConventionRule {
  scope: string;
  pattern: string;
  description: string;
  confidence: number;
}

export interface GitRulesSummary {
  branchPatterns: string[];
  commitMessageRegex: string;
  commitTypes: string[];
  prChecklist: string[];
}

export interface ExemplarItem {
  category: string;
  title: string;
  filePath: string;
  reason: string;
  symbols: string[];
}

export interface VerificationProfileItem {
  scopeGlob: string;
  moduleName: string;
  commands: {
    lint?: string;
    typecheck?: string;
    test?: string;
    build?: string;
  };
}

export interface ArchitecturalGuardrail {
  id: string;
  category: ConflictCategory;
  preferredPattern: string;
  avoidPattern: string;
  rationale: string;
  resolution: ConflictResolution;
  legacyFilesSample: string[];
}

export interface ArchitectureHygieneSummary {
  autoResolvedConflictsCount: number;
  autoIsolatedLegacyFilesCount: number;
  isolatedLegacyFiles: Array<{ path: string; reason: string }>;
  guardrails: ArchitecturalGuardrail[];
  generatedAt: string;
}

export interface ContextPackInput {
  projectRoot: string;
  projectName: string;
  architectureOverview: string;
  domainGlossary: Record<string, string>;
  namingRules: NamingConventionRule[];
  legacyIgnore: string[];
  conflictsResolved: number;
  conflicts?: ConflictItem[];
  architectureHygiene?: ArchitectureHygieneSummary;
  gitRules: GitRulesSummary;
  exemplars: ExemplarItem[];
  verificationProfiles: VerificationProfileItem[];
  approvedLearnedRules: LearnedRule[];
  businessFlows: BusinessFlow[];
  dbEntitiesCount: number;
  dbEntities?: DbEntity[];
  files?: FileNode[];
  symbols?: SymbolNode[];
  edges?: CodeEdge[];
  technologyProfile?: TechnologyProfile | null;
  directoryMap?: DirectoryMap | null;
  conventions?: ProjectConventionsSummary | null;
  latestSyncReport?: SyncChangeReport | null;
  strongCoChanges?: CoChangePair[];
  filesCount: number;
  symbolsCount: number;
}

export interface ImpactHotspotWarning {
  filePath: string;
  hotspotScore: number;
  reason: string;
}

export interface CoChangeSuggestion {
  sourceFile: string;
  coupledFile: string;
  confidenceScore: number;
}

export interface ProjectConventionsSummary {
  fileNaming: {
    style: string;
    description: string;
    confidence: number;
    examples: string[];
  };
  classNaming: {
    style: string;
    dominantSuffixes: string[];
    examples: string[];
  };
  functionNaming: {
    style: string;
    patterns: string[];
    examples: string[];
  };
  loggingConvention: {
    library: string;
    style: string;
    evidencePaths: string[];
    examples: string[];
  };
  gitConventions: {
    currentBranch: string | null;
    branchPatterns: string[];
    observedBranches: string[];
    environmentBranches?: string[];
    branchStructureSummary?: string;
    commitFormat: string;
    commitTypes: string[];
    sampleCommits: string[];
  };
  migrationNaming?: {
    detected: boolean;
    style: string;
    examples: string[];
    patterns?: Array<{
      pattern: string;
      description: string;
      count: number;
      examples: string[];
    }>;
  };
  dbNaming?: {
    tableStyle: string;
    columnStyle: string;
    examples: string[];
    profiles?: Array<{
      engineOrSchema: string;
      tableCount: number;
      tableStyle: string;
      columnStyle: string;
      examples: string[];
    }>;
  };
  extraNaming?: {
    constantStyle: string;
    testStyle: string;
    apiRouteStyle: string;
  };
}

import type { CoChangePair, ConflictItem } from '../entities/graph.js';
import type { GitRulesSummary, NamingConventionRule } from '../entities/knowledge.js';

export interface GitMiningOptions {
  recencyWindowDays: number;
  hotspotCommitPrefixes: string[];
  maxCommits?: number;
}

export interface GitMiningResult {
  currentBranch: string;
  headSha: string | null;
  coChanges: CoChangePair[];
  fileHotspotScores: Record<string, number>;
  fileRecencyScores: Record<string, number>;
  namingRules: NamingConventionRule[];
  gitRules: GitRulesSummary;
  conflicts: ConflictItem[];
}

export interface GitDiffEntry {
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  filePath: string;
  previousPath?: string;
}

export interface GitCommitRangeEntry {
  sha: string;
  subject: string;
}

export interface IGitMiner {
  mineRepository(repoRoot: string, files: string[], options: GitMiningOptions): Promise<GitMiningResult>;
  getDiffSince(
    repoRoot: string,
    fromSha: string | null,
  ): Promise<{ currentBranch: string; headSha: string | null; entries: GitDiffEntry[] }>;
  getCommitRange?(
    repoRoot: string,
    fromSha: string | null,
    toSha: string | null,
  ): Promise<GitCommitRangeEntry[]>;
}

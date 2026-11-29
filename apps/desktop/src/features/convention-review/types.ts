import type { ConflictItemDto, ConflictResolution } from '@repo-brain/contracts';

export type ConflictCategoryFilter = 'all' | ConflictItemDto['category'];

export interface ProjectFileEntry {
  path: string;
  roleTag: string;
  isLegacy: boolean;
  hotspotScore: number;
}

export interface ProjectConflictsResponse {
  conflicts: ConflictItemDto[];
  namingRules: Array<{ scope: string; pattern: string; description: string; confidence: number }>;
  files: ProjectFileEntry[];
}

export interface ResolveConflictPayload {
  conflictId: string;
  resolution: ConflictResolution;
  markLegacyPaths?: string[];
}

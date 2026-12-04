export type DirectoryPurposeCategory =
  | 'project-root'
  | 'workspace'
  | 'application'
  | 'library'
  | 'source'
  | 'components'
  | 'features'
  | 'hooks'
  | 'services'
  | 'routes'
  | 'tests'
  | 'data'
  | 'configuration'
  | 'documentation'
  | 'scripts'
  | 'assets'
  | 'unknown';

export type ArchitectureLayer =
  | 'presentation'
  | 'application'
  | 'domain'
  | 'infrastructure'
  | 'data'
  | 'shared'
  | 'tooling'
  | 'unknown';

export interface DirectoryFileItem {
  name: string;
  path: string;
  kind: 'config' | 'schema' | 'doc';
}

export interface DirectoryMapNode {
  path: string;
  parentPath: string | null;
  purposeCategory: DirectoryPurposeCategory;
  purpose: string;
  layer?: ArchitectureLayer;
  layerLabel?: string;
  confidence: number;
  directFileCount: number;
  totalFileCount: number;
  legacyFileCount: number;
  languageCounts: Record<string, number>;
  roleCounts: Record<string, number>;
  evidencePaths: string[];
  featuredFiles?: DirectoryFileItem[];
}

export interface DirectoryDependencyFlow {
  sourceDir: string;
  targetDir: string;
  edgeCount: number;
  edgeTypes: string[];
}

export interface NormalizedDirectoryPattern {
  pattern: string;
  layer: ArchitectureLayer;
  layerLabel: string;
  description: string;
  matchedCount: number;
  examples: string[];
}

export interface DirectoryMap {
  indexedFilesCount: number;
  directoryCount: number;
  directories: DirectoryMapNode[];
  dependencies?: DirectoryDependencyFlow[];
  normalizedPatterns?: NormalizedDirectoryPattern[];
}

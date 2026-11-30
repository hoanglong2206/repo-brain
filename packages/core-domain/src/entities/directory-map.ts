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

export interface DirectoryMapNode {
  path: string;
  parentPath: string | null;
  purposeCategory: DirectoryPurposeCategory;
  purpose: string;
  confidence: number;
  directFileCount: number;
  totalFileCount: number;
  legacyFileCount: number;
  languageCounts: Record<string, number>;
  roleCounts: Record<string, number>;
  evidencePaths: string[];
}

export interface DirectoryMap {
  indexedFilesCount: number;
  directoryCount: number;
  directories: DirectoryMapNode[];
}

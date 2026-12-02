export type TechnologyCategory =
  | 'language'
  | 'framework'
  | 'database'
  | 'orm'
  | 'build-tool'
  | 'package-manager'
  | 'ui-library'
  | 'testing';

export type ProjectArchetype =
  | 'frontend'
  | 'backend'
  | 'fullstack'
  | 'monorepo'
  | 'desktop'
  | 'cli'
  | 'library'
  | 'unknown';

export type ProjectSubRole = 'frontend' | 'backend' | 'desktop' | 'cli' | 'library' | 'database';

export interface ProjectClassification {
  archetype: ProjectArchetype;
  archetypeLabel: string;
  subRoles: ProjectSubRole[];
  confidence: number;
  purposeSummary: string;
  primaryStack: string[];
  evidence: string[];
}

export interface TechnologyFinding {
  category: TechnologyCategory;
  name: string;
  confidence: number;
  evidencePaths: string[];
  fileCount?: number;
  parserSupported?: boolean;
}

export interface TechnologyProfile {
  detectedAt: string;
  sourceFilesCount: number;
  parserSupportedFilesCount: number;
  findings: TechnologyFinding[];
  warnings: string[];
  classification?: ProjectClassification;
}

import type { DbEntity } from './graph.js';
import type { BusinessFlow } from './knowledge.js';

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

export interface ProjectCapabilityItem {
  domain: string;
  label: string;
  summary: string;
  actions: string[];
  apiCount: number;
  uiCount: number;
  backgroundCount: number;
  tables: string[];
  sampleEntrypoints: string[];
}

export interface ProjectBusinessCapabilities {
  headline: string;
  capabilities: ProjectCapabilityItem[];
  externalIntegrations: string[];
  readmeHighlights: string[];
  generatedAt: string;
}

export type BusinessCapabilitiesBuilder = (params: {
  projectRoot: string;
  technologyProfile: TechnologyProfile;
  flows: BusinessFlow[];
  dbEntities: DbEntity[];
}) => Promise<ProjectBusinessCapabilities>;

export interface TechnologyProfile {
  detectedAt: string;
  sourceFilesCount: number;
  parserSupportedFilesCount: number;
  findings: TechnologyFinding[];
  warnings: string[];
  classification?: ProjectClassification;
  readmeHighlights?: string[];
  businessCapabilities?: ProjectBusinessCapabilities;
}

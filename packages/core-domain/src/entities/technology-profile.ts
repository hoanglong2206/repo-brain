export type TechnologyCategory =
  'language' | 'framework' | 'database' | 'build-tool' | 'package-manager';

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
}

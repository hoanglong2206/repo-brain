import { z } from 'zod';

export const DirectoryPurposeCategorySchema = z.enum([
  'project-root',
  'workspace',
  'application',
  'library',
  'source',
  'components',
  'features',
  'hooks',
  'services',
  'routes',
  'tests',
  'data',
  'configuration',
  'documentation',
  'scripts',
  'assets',
  'unknown',
]);

export const ArchitectureLayerSchema = z.enum([
  'presentation',
  'application',
  'domain',
  'infrastructure',
  'data',
  'shared',
  'tooling',
  'unknown',
]);
export type ArchitectureLayer = z.infer<typeof ArchitectureLayerSchema>;

export const DirectoryFileItemDtoSchema = z.object({
  name: z.string(),
  path: z.string(),
  kind: z.enum(['config', 'schema', 'doc']),
});
export type DirectoryFileItemDto = z.infer<typeof DirectoryFileItemDtoSchema>;

export const DirectoryMapNodeDtoSchema = z.object({
  path: z.string(),
  parentPath: z.string().nullable(),
  purposeCategory: DirectoryPurposeCategorySchema,
  purpose: z.string(),
  layer: ArchitectureLayerSchema.default('unknown'),
  layerLabel: z.string().default('Other'),
  confidence: z.number().min(0).max(1),
  directFileCount: z.number().int().nonnegative(),
  totalFileCount: z.number().int().nonnegative(),
  legacyFileCount: z.number().int().nonnegative(),
  languageCounts: z.record(z.string(), z.number().int().nonnegative()),
  roleCounts: z.record(z.string(), z.number().int().nonnegative()),
  evidencePaths: z.array(z.string()),
  featuredFiles: z.array(DirectoryFileItemDtoSchema).default([]),
});
export type DirectoryMapNodeDto = z.infer<typeof DirectoryMapNodeDtoSchema>;

export const DirectoryDependencyFlowDtoSchema = z.object({
  sourceDir: z.string(),
  targetDir: z.string(),
  edgeCount: z.number().int().positive(),
  edgeTypes: z.array(z.string()),
});
export type DirectoryDependencyFlowDto = z.infer<typeof DirectoryDependencyFlowDtoSchema>;

export const NormalizedDirectoryPatternDtoSchema = z.object({
  pattern: z.string(),
  layer: ArchitectureLayerSchema,
  layerLabel: z.string(),
  description: z.string(),
  matchedCount: z.number().int().positive(),
  examples: z.array(z.string()),
});
export type NormalizedDirectoryPatternDto = z.infer<typeof NormalizedDirectoryPatternDtoSchema>;

export const DirectoryMapDtoSchema = z.object({
  projectId: z.string(),
  indexedFilesCount: z.number().int().nonnegative(),
  directoryCount: z.number().int().nonnegative(),
  directories: z.array(DirectoryMapNodeDtoSchema),
  dependencies: z.array(DirectoryDependencyFlowDtoSchema).default([]),
  normalizedPatterns: z.array(NormalizedDirectoryPatternDtoSchema).default([]),
});
export type DirectoryMapDto = z.infer<typeof DirectoryMapDtoSchema>;

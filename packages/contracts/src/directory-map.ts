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

export const DirectoryMapNodeDtoSchema = z.object({
  path: z.string(),
  parentPath: z.string().nullable(),
  purposeCategory: DirectoryPurposeCategorySchema,
  purpose: z.string(),
  confidence: z.number().min(0).max(1),
  directFileCount: z.number().int().nonnegative(),
  totalFileCount: z.number().int().nonnegative(),
  legacyFileCount: z.number().int().nonnegative(),
  languageCounts: z.record(z.string(), z.number().int().nonnegative()),
  roleCounts: z.record(z.string(), z.number().int().nonnegative()),
  evidencePaths: z.array(z.string()),
});
export type DirectoryMapNodeDto = z.infer<typeof DirectoryMapNodeDtoSchema>;

export const DirectoryMapDtoSchema = z.object({
  projectId: z.string(),
  indexedFilesCount: z.number().int().nonnegative(),
  directoryCount: z.number().int().nonnegative(),
  directories: z.array(DirectoryMapNodeDtoSchema),
});
export type DirectoryMapDto = z.infer<typeof DirectoryMapDtoSchema>;

import { z } from 'zod';

export const TechnologyCategorySchema = z.enum([
  'language',
  'framework',
  'database',
  'orm',
  'build-tool',
  'package-manager',
  'ui-library',
  'testing',
]);
export type TechnologyCategory = z.infer<typeof TechnologyCategorySchema>;

export const ProjectArchetypeSchema = z.enum([
  'frontend',
  'backend',
  'fullstack',
  'monorepo',
  'desktop',
  'cli',
  'library',
  'unknown',
]);
export type ProjectArchetype = z.infer<typeof ProjectArchetypeSchema>;

export const ProjectSubRoleSchema = z.enum([
  'frontend',
  'backend',
  'desktop',
  'cli',
  'library',
  'database',
]);
export type ProjectSubRole = z.infer<typeof ProjectSubRoleSchema>;

export const ProjectClassificationDtoSchema = z.object({
  archetype: ProjectArchetypeSchema,
  archetypeLabel: z.string(),
  subRoles: z.array(ProjectSubRoleSchema),
  confidence: z.number().min(0).max(1),
  purposeSummary: z.string(),
  primaryStack: z.array(z.string()),
  evidence: z.array(z.string()),
});
export type ProjectClassificationDto = z.infer<typeof ProjectClassificationDtoSchema>;

export const TechnologyFindingDtoSchema = z.object({
  category: TechnologyCategorySchema,
  name: z.string().min(1),
  confidence: z.number().min(0).max(1),
  evidencePaths: z.array(z.string()),
  fileCount: z.number().int().nonnegative().optional(),
  parserSupported: z.boolean().optional(),
});
export type TechnologyFindingDto = z.infer<typeof TechnologyFindingDtoSchema>;

export const TechnologyProfileDtoSchema = z.object({
  detectedAt: z.string(),
  sourceFilesCount: z.number().int().nonnegative(),
  parserSupportedFilesCount: z.number().int().nonnegative(),
  findings: z.array(TechnologyFindingDtoSchema),
  warnings: z.array(z.string()),
  classification: ProjectClassificationDtoSchema.optional(),
});
export type TechnologyProfileDto = z.infer<typeof TechnologyProfileDtoSchema>;

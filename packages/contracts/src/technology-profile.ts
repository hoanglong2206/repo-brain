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

export const ProjectCapabilityItemDtoSchema = z.object({
  domain: z.string(),
  label: z.string(),
  summary: z.string(),
  actions: z.array(z.string()),
  apiCount: z.number().int().nonnegative(),
  uiCount: z.number().int().nonnegative(),
  backgroundCount: z.number().int().nonnegative(),
  tables: z.array(z.string()),
  sampleEntrypoints: z.array(z.string()),
});
export type ProjectCapabilityItemDto = z.infer<typeof ProjectCapabilityItemDtoSchema>;

export const ProjectBusinessCapabilitiesDtoSchema = z.object({
  headline: z.string(),
  capabilities: z.array(ProjectCapabilityItemDtoSchema),
  externalIntegrations: z.array(z.string()),
  readmeHighlights: z.array(z.string()),
  generatedAt: z.string(),
});
export type ProjectBusinessCapabilitiesDto = z.infer<typeof ProjectBusinessCapabilitiesDtoSchema>;

export const TechnologyProfileDtoSchema = z.object({
  detectedAt: z.string(),
  sourceFilesCount: z.number().int().nonnegative(),
  parserSupportedFilesCount: z.number().int().nonnegative(),
  findings: z.array(TechnologyFindingDtoSchema),
  warnings: z.array(z.string()),
  classification: ProjectClassificationDtoSchema.optional(),
  readmeHighlights: z.array(z.string()).optional(),
  businessCapabilities: ProjectBusinessCapabilitiesDtoSchema.optional(),
});
export type TechnologyProfileDto = z.infer<typeof TechnologyProfileDtoSchema>;

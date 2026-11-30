import { z } from 'zod';

export const TechnologyCategorySchema = z.enum([
  'language',
  'framework',
  'database',
  'build-tool',
  'package-manager',
]);
export type TechnologyCategory = z.infer<typeof TechnologyCategorySchema>;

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
});
export type TechnologyProfileDto = z.infer<typeof TechnologyProfileDtoSchema>;

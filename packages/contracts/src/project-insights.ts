import { z } from 'zod';

export const ProjectInsightCategorySchema = z.enum([
  'analysis-coverage',
  'dependency-health',
  'documentation',
  'structure',
  'verification',
]);
export type ProjectInsightCategory = z.infer<typeof ProjectInsightCategorySchema>;

export const ProjectInsightPrioritySchema = z.enum(['high', 'medium', 'low']);
export type ProjectInsightPriority = z.infer<typeof ProjectInsightPrioritySchema>;

export const ProjectInsightDtoSchema = z.object({
  id: z.string().min(1),
  category: ProjectInsightCategorySchema,
  priority: ProjectInsightPrioritySchema,
  title: z.string().min(1),
  rationale: z.string().min(1),
  actions: z.array(z.string().min(1)).min(1),
  evidencePaths: z.array(z.string()),
  confidence: z.number().min(0).max(1),
});
export type ProjectInsightDto = z.infer<typeof ProjectInsightDtoSchema>;

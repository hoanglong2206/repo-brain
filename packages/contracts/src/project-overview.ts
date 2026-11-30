import { z } from 'zod';
import { ProjectSummaryDtoSchema } from './events.js';

export const ProjectOverviewDtoSchema = ProjectSummaryDtoSchema.extend({
  architectureSummary: z.string().nullable(),
  domainGlossary: z.record(z.string(), z.string()),
});
export type ProjectOverviewDto = z.infer<typeof ProjectOverviewDtoSchema>;

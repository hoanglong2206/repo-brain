import { z } from 'zod';
import { DirectoryMapDtoSchema } from './directory-map.js';
import { ProjectSummaryDtoSchema } from './events.js';

export const ProjectOverviewDtoSchema = ProjectSummaryDtoSchema.extend({
  architectureSummary: z.string().nullable(),
  directoryMap: DirectoryMapDtoSchema,
});
export type ProjectOverviewDto = z.infer<typeof ProjectOverviewDtoSchema>;

import { z } from 'zod';
import { DependencyInventoryDtoSchema } from './dependency-inventory.js';
import { DirectoryMapDtoSchema } from './directory-map.js';
import { ProjectSummaryDtoSchema } from './events.js';
import { ProjectInsightDtoSchema } from './project-insights.js';

export const ProjectOverviewDtoSchema = ProjectSummaryDtoSchema.extend({
  architectureSummary: z.string().nullable(),
  domainGlossary: z.record(z.string(), z.string()),
  directoryMap: DirectoryMapDtoSchema,
  dependencyInventory: DependencyInventoryDtoSchema,
  insights: z.array(ProjectInsightDtoSchema),
});
export type ProjectOverviewDto = z.infer<typeof ProjectOverviewDtoSchema>;

import { z } from 'zod';
import { DirectoryMapDtoSchema } from './directory-map.js';
import { ProjectSummaryDtoSchema } from './events.js';
import { DbEntityDtoSchema } from './graph.js';

export const ProjectConventionsSummaryDtoSchema = z.object({
  fileNaming: z.object({
    style: z.string(),
    description: z.string(),
    confidence: z.number().min(0).max(1),
    examples: z.array(z.string()),
  }),
  classNaming: z.object({
    style: z.string(),
    dominantSuffixes: z.array(z.string()),
    examples: z.array(z.string()),
  }),
  functionNaming: z.object({
    style: z.string(),
    patterns: z.array(z.string()),
    examples: z.array(z.string()),
  }),
  loggingConvention: z.object({
    library: z.string(),
    style: z.string(),
    evidencePaths: z.array(z.string()),
    examples: z.array(z.string()),
  }),
  gitConventions: z.object({
    currentBranch: z.string().nullable(),
    branchPatterns: z.array(z.string()),
    commitFormat: z.string(),
    commitTypes: z.array(z.string()),
    sampleCommits: z.array(z.string()),
  }),
});
export type ProjectConventionsSummaryDto = z.infer<typeof ProjectConventionsSummaryDtoSchema>;

export const ProjectOverviewDtoSchema = ProjectSummaryDtoSchema.extend({
  architectureSummary: z.string().nullable(),
  directoryMap: DirectoryMapDtoSchema,
  dbEntities: z.array(DbEntityDtoSchema).default([]),
  conventions: ProjectConventionsSummaryDtoSchema.optional(),
});
export type ProjectOverviewDto = z.infer<typeof ProjectOverviewDtoSchema>;

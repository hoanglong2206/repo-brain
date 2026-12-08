import { z } from 'zod';
import { ArchitectureHygieneDtoSchema } from './context-pack.js';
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
    observedBranches: z.array(z.string()).default([]),
    environmentBranches: z.array(z.string()).default([]),
    branchStructureSummary: z.string().optional(),
    commitFormat: z.string(),
    commitTypes: z.array(z.string()),
    sampleCommits: z.array(z.string()),
  }),
  migrationNaming: z
    .object({
      detected: z.boolean(),
      style: z.string(),
      examples: z.array(z.string()),
      patterns: z
        .array(
          z.object({
            pattern: z.string(),
            description: z.string(),
            count: z.number().int().nonnegative(),
            examples: z.array(z.string()),
          }),
        )
        .default([]),
    })
    .optional(),
  dbNaming: z
    .object({
      tableStyle: z.string(),
      columnStyle: z.string(),
      examples: z.array(z.string()),
      profiles: z
        .array(
          z.object({
            engineOrSchema: z.string(),
            tableCount: z.number().int().nonnegative(),
            tableStyle: z.string(),
            columnStyle: z.string(),
            examples: z.array(z.string()),
          }),
        )
        .default([]),
    })
    .optional(),
  extraNaming: z
    .object({
      constantStyle: z.string(),
      testStyle: z.string(),
      apiRouteStyle: z.string(),
    })
    .optional(),
});
export type ProjectConventionsSummaryDto = z.infer<typeof ProjectConventionsSummaryDtoSchema>;

export const ProjectOverviewDtoSchema = ProjectSummaryDtoSchema.extend({
  architectureSummary: z.string().nullable(),
  directoryMap: DirectoryMapDtoSchema,
  dbEntities: z.array(DbEntityDtoSchema).default([]),
  conventions: ProjectConventionsSummaryDtoSchema.optional(),
  architectureHygiene: ArchitectureHygieneDtoSchema.nullable().optional(),
});
export type ProjectOverviewDto = z.infer<typeof ProjectOverviewDtoSchema>;

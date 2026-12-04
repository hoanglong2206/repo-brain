import { z } from 'zod';
import { BusinessFlowDtoSchema, ConflictResolutionSchema, SyncStateDtoSchema } from './graph.js';
import { SyncChangeReportDtoSchema } from './scan.js';
import { TechnologyProfileDtoSchema } from './technology-profile.js';

export const HealthResponseDtoSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  version: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  activeProjects: z.number().int().nonnegative(),
  llmMode: z.enum(['deterministic-only', 'ollama-local', 'cloud']),
});
export type HealthResponseDto = z.infer<typeof HealthResponseDtoSchema>;

export const ProjectSummaryDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  rootPath: z.string(),
  filesCount: z.number().int().nonnegative(),
  symbolsCount: z.number().int().nonnegative(),
  edgesCount: z.number().int().nonnegative(),
  flowsCount: z.number().int().nonnegative(),
  pendingConflictsCount: z.number().int().nonnegative(),
  syncState: SyncStateDtoSchema.nullable(),
  technologyProfile: TechnologyProfileDtoSchema.nullable(),
  compiledAt: z.string().nullable(),
  latestSyncReport: SyncChangeReportDtoSchema.nullable().default(null),
});
export type ProjectSummaryDto = z.infer<typeof ProjectSummaryDtoSchema>;

export const ProjectsListResponseDtoSchema = z.object({
  projects: z.array(ProjectSummaryDtoSchema),
});
export type ProjectsListResponseDto = z.infer<typeof ProjectsListResponseDtoSchema>;

export const ResolveConflictRequestSchema = z.object({
  conflictId: z.string().min(1),
  resolution: ConflictResolutionSchema,
  markLegacyPaths: z.array(z.string()).optional(),
});
export type ResolveConflictRequest = z.infer<typeof ResolveConflictRequestSchema>;

export const UpdateFlowRequestSchema = z.object({
  name: z.string().min(1).optional(),
  domain: z.string().min(1).optional(),
  summary: z.string().optional(),
  pathNodes: z.array(z.string()).optional(),
  verified: z.boolean().optional(),
});
export type UpdateFlowRequest = z.infer<typeof UpdateFlowRequestSchema>;

export const FlowsResponseDtoSchema = z.object({
  flows: z.array(BusinessFlowDtoSchema),
});
export type FlowsResponseDto = z.infer<typeof FlowsResponseDtoSchema>;

export const IntegrationStatusDtoSchema = z.object({
  projectId: z.string(),
  initialized: z.boolean(),
  gitRepoDetected: z.boolean(),
  hooksInstalled: z.object({
    postCommit: z.boolean(),
    postMerge: z.boolean(),
    postCheckout: z.boolean(),
  }),
  compiledFilesCount: z.number().int().nonnegative(),
  watcherActive: z.boolean().default(false),
  mcpConfig: z.object({
    streamableHttpUrl: z.string(),
    stdioEntryArgs: z.array(z.string()),
  }),
});
export type IntegrationStatusDto = z.infer<typeof IntegrationStatusDtoSchema>;

export const WatcherToggleRequestSchema = z.object({
  enabled: z.boolean(),
});
export type WatcherToggleRequest = z.infer<typeof WatcherToggleRequestSchema>;

export const WatcherStatusDtoSchema = z.object({
  projectId: z.string(),
  watcherActive: z.boolean(),
});
export type WatcherStatusDto = z.infer<typeof WatcherStatusDtoSchema>;

export const InstallHooksResponseDtoSchema = z.object({
  installedHooks: z.array(z.string()),
  hooksDir: z.string(),
});
export type InstallHooksResponseDto = z.infer<typeof InstallHooksResponseDtoSchema>;

export const ContextPackFileDtoSchema = z.object({
  fileName: z.string(),
  exists: z.boolean(),
  content: z.string(),
});
export type ContextPackFileDto = z.infer<typeof ContextPackFileDtoSchema>;

export const ContextPackPreviewDtoSchema = z.object({
  sharedDir: z.string(),
  compiledAt: z.string().nullable(),
  files: z.array(ContextPackFileDtoSchema),
});
export type ContextPackPreviewDto = z.infer<typeof ContextPackPreviewDtoSchema>;

export const DaemonWsEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('scan:started'),
    projectId: z.string(),
    projectRoot: z.string(),
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal('scan:progress'),
    projectId: z.string(),
    phase: z.enum([
      'walking',
      'technology',
      'ast',
      'db',
      'git',
      'linking',
      'conventions',
      'storage',
      'llm',
      'completed',
    ]),
    percent: z.number().min(0).max(100),
    message: z.string(),
    filesProcessed: z.number().int().nonnegative(),
    totalFiles: z.number().int().nonnegative(),
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal('scan:completed'),
    projectId: z.string(),
    filesCount: z.number().int().nonnegative(),
    symbolsCount: z.number().int().nonnegative(),
    flowsCount: z.number().int().nonnegative(),
    durationMs: z.number().nonnegative(),
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal('scan:failed'),
    projectId: z.string(),
    error: z.string(),
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal('sync:completed'),
    projectId: z.string(),
    changedFilesCount: z.number().int().nonnegative(),
    semanticChangeDetected: z.boolean(),
    changeHeadline: z.string().nullable().optional(),
    timestamp: z.string(),
  }),
  z.object({
    type: z.literal('compile:completed'),
    projectId: z.string(),
    generatedFiles: z.array(z.string()),
    timestamp: z.string(),
  }),
]);
export type DaemonWsEvent = z.infer<typeof DaemonWsEventSchema>;

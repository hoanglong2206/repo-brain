import { z } from 'zod';

export const LlmModeSchema = z.enum(['deterministic-only', 'ollama-local', 'cloud']);
export type LlmMode = z.infer<typeof LlmModeSchema>;

export const LlmProviderSchema = z.enum(['openai', 'anthropic', 'google']);
export type LlmProvider = z.infer<typeof LlmProviderSchema>;

export const ScanConfigSchema = z.object({
  projectRoot: z.string().min(1),
  llmMode: LlmModeSchema.default('deterministic-only'),
  llmProvider: LlmProviderSchema.optional(),
  llmModel: z.string().optional(),
  ollamaBaseUrl: z.string().url().optional(),
  recencyWindowDays: z.number().int().positive().default(90),
  hotspotCommitPrefixes: z.array(z.string()).default(['fix:', 'hotfix:']),
  excludeDirs: z
    .array(z.string())
    .default([
      'node_modules',
      '.git',
      'dist',
      'dist-electron',
      'build',
      '.turbo',
      '.repo-brain',
      'coverage',
      'target',
      'vendor',
      'obj',
      '__pycache__',
      '.venv',
      'venv',
    ]),
});
export type ScanConfig = z.infer<typeof ScanConfigSchema>;

export const TriggerScanRequestSchema = z.object({
  projectRoot: z.string().min(1),
  llmMode: LlmModeSchema.optional(),
  forceFull: z.boolean().default(false),
  autoCompile: z.boolean().default(false),
});
export type TriggerScanRequest = z.infer<typeof TriggerScanRequestSchema>;

export const IncrementalSyncRequestSchema = z.object({
  projectRoot: z.string().min(1),
  triggerSource: z.enum(['git-hook', 'manual', 'daemon-watch']).default('git-hook'),
  branch: z.string().optional(),
  commitSha: z.string().optional(),
});
export type IncrementalSyncRequest = z.infer<typeof IncrementalSyncRequestSchema>;

export const SyncChangeCategorySchema = z.enum([
  'feature',
  'bugfix',
  'schema',
  'refactor',
  'removal',
  'chore',
]);
export type SyncChangeCategoryDto = z.infer<typeof SyncChangeCategorySchema>;

export const SyncCommitSummaryDtoSchema = z.object({
  sha: z.string(),
  subject: z.string(),
  intent: SyncChangeCategorySchema,
});
export type SyncCommitSummaryDto = z.infer<typeof SyncCommitSummaryDtoSchema>;

export const SyncFileChangeDetailDtoSchema = z.object({
  filePath: z.string(),
  status: z.enum(['added', 'modified', 'deleted', 'renamed']),
  previousPath: z.string().optional(),
  addedSymbols: z.array(z.string()),
  modifiedSymbols: z.array(z.string()),
  removedSymbols: z.array(z.string()),
  addedRoutes: z.array(z.string()),
  removedRoutes: z.array(z.string()),
  schemaChanges: z.array(z.string()),
});
export type SyncFileChangeDetailDto = z.infer<typeof SyncFileChangeDetailDtoSchema>;

export const SyncChangeReportDtoSchema = z.object({
  fromSha: z.string().nullable(),
  toSha: z.string().nullable(),
  syncedAt: z.string(),
  headline: z.string(),
  summaryLines: z.array(z.string()),
  dominantIntent: SyncChangeCategorySchema,
  commits: z.array(SyncCommitSummaryDtoSchema),
  fileChanges: z.array(SyncFileChangeDetailDtoSchema),
  affectedFlowIds: z.array(z.string()),
  affectedFlowNames: z.array(z.string()),
});
export type SyncChangeReportDto = z.infer<typeof SyncChangeReportDtoSchema>;

export const SyncResultDtoSchema = z.object({
  projectId: z.string(),
  synced: z.boolean(),
  reason: z.enum(['updated', 'up_to_date', 'no_baseline_full_scan_required']),
  changedFilesCount: z.number().int().nonnegative(),
  semanticChangeDetected: z.boolean(),
  llmInvoked: z.boolean(),
  fromSha: z.string().nullable(),
  toSha: z.string().nullable(),
  durationMs: z.number().nonnegative(),
  changeReport: SyncChangeReportDtoSchema.nullable().optional(),
});
export type SyncResultDto = z.infer<typeof SyncResultDtoSchema>;

export const ValidatePathRequestSchema = z.object({
  projectRoot: z.string(),
});
export type ValidatePathRequest = z.infer<typeof ValidatePathRequestSchema>;

export const ValidatePathResponseDtoSchema = z.object({
  valid: z.boolean(),
  exists: z.boolean(),
  isDirectory: z.boolean(),
  resolvedPath: z.string(),
  projectName: z.string(),
  isGitRepo: z.boolean(),
  currentBranch: z.string().nullable(),
  hasPackageJson: z.boolean(),
  hasPomXml: z.boolean(),
  hasPrismaSchema: z.boolean(),
  alreadyInitialized: z.boolean(),
  reason: z.string().nullable(),
});
export type ValidatePathResponseDto = z.infer<typeof ValidatePathResponseDtoSchema>;

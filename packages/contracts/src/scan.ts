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
});
export type TriggerScanRequest = z.infer<typeof TriggerScanRequestSchema>;

export const IncrementalSyncRequestSchema = z.object({
  projectRoot: z.string().min(1),
  triggerSource: z.enum(['git-hook', 'manual', 'daemon-watch']).default('git-hook'),
  branch: z.string().optional(),
  commitSha: z.string().optional(),
});
export type IncrementalSyncRequest = z.infer<typeof IncrementalSyncRequestSchema>;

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

import { z } from 'zod';
import {
  CodeEdgeDtoSchema,
  DbEntityDtoSchema,
  SymbolNodeDtoSchema,
} from './graph.js';
import {
  ArchitecturalGuardrailSchema,
  ExemplarEntrySchema,
  VerificationProfileEntrySchema,
} from './context-pack.js';

export const GetProjectPlaybookInputSchema = z.object({
  domains: z.array(z.string()).optional(),
});
export type GetProjectPlaybookInput = z.infer<typeof GetProjectPlaybookInputSchema>;

export const GetProjectPlaybookOutputSchema = z.object({
  projectRoot: z.string(),
  playbookMarkdown: z.string(),
  domains: z.array(z.string()),
  compiledAt: z.string().nullable(),
});
export type GetProjectPlaybookOutput = z.infer<typeof GetProjectPlaybookOutputSchema>;

export const QueryImpactSubgraphInputSchema = z.object({
  query: z.string().min(1),
  entryFiles: z.array(z.string()).optional(),
  depth: z.number().int().min(1).max(5).default(2),
  maxTokens: z.number().int().min(200).max(50000).default(6000),
});
export type QueryImpactSubgraphInput = z.infer<typeof QueryImpactSubgraphInputSchema>;

export const ImpactHotspotWarningSchema = z.object({
  filePath: z.string(),
  hotspotScore: z.number(),
  reason: z.string(),
});
export type ImpactHotspotWarning = z.infer<typeof ImpactHotspotWarningSchema>;

export const CoChangeSuggestionSchema = z.object({
  sourceFile: z.string(),
  coupledFile: z.string(),
  confidenceScore: z.number(),
});
export type CoChangeSuggestion = z.infer<typeof CoChangeSuggestionSchema>;

export const MatchedFlowHintSchema = z.object({
  id: z.string(),
  name: z.string(),
  domain: z.string(),
});
export type MatchedFlowHint = z.infer<typeof MatchedFlowHintSchema>;

export const QueryImpactSubgraphOutputSchema = z.object({
  query: z.string(),
  matchedKeywords: z.array(z.string()).optional(),
  matchedFlows: z.array(MatchedFlowHintSchema).optional(),
  seedSymbolIds: z.array(z.string()),
  files: z.array(z.string()),
  symbols: z.array(SymbolNodeDtoSchema),
  edges: z.array(CodeEdgeDtoSchema),
  dbEntities: z.array(DbEntityDtoSchema),
  coChangeSuggestions: z.array(CoChangeSuggestionSchema),
  hotspotWarnings: z.array(ImpactHotspotWarningSchema),
  excludedLegacyFilesCount: z.number().int().nonnegative(),
  estimatedTokens: z.number().int().nonnegative(),
  maxTokens: z.number().int().positive(),
  truncated: z.boolean(),
});
export type QueryImpactSubgraphOutput = z.infer<typeof QueryImpactSubgraphOutputSchema>;

export const GetGoldenExemplarsInputSchema = z.object({
  category: z.string().min(1),
});
export type GetGoldenExemplarsInput = z.infer<typeof GetGoldenExemplarsInputSchema>;

export const GetGoldenExemplarsOutputSchema = z.object({
  category: z.string(),
  exemplars: z.array(ExemplarEntrySchema),
});
export type GetGoldenExemplarsOutput = z.infer<typeof GetGoldenExemplarsOutputSchema>;

export const GetVerificationProfileInputSchema = z.object({
  affectedPaths: z.array(z.string()).min(1),
});
export type GetVerificationProfileInput = z.infer<typeof GetVerificationProfileInputSchema>;

export const GetVerificationProfileOutputSchema = z.object({
  affectedPaths: z.array(z.string()),
  matchedProfiles: z.array(VerificationProfileEntrySchema),
});
export type GetVerificationProfileOutput = z.infer<typeof GetVerificationProfileOutputSchema>;

export const PlanTaskContextInputSchema = z.object({
  task: z.string().min(1),
  entryFiles: z.array(z.string()).optional(),
  maxTokens: z.number().int().min(400).max(50000).default(5000),
});
export type PlanTaskContextInput = z.infer<typeof PlanTaskContextInputSchema>;

export const TaskBundleSignatureSchema = z.object({
  filePath: z.string(),
  kind: z.string(),
  name: z.string(),
  signature: z.string(),
});
export type TaskBundleSignature = z.infer<typeof TaskBundleSignatureSchema>;

export const TaskBundleDbImpactSchema = z.object({
  tableName: z.string(),
  schemaName: z.string(),
  columns: z.array(z.string()),
  referencedByTables: z.array(z.string()),
  referencedInCodeFiles: z.array(z.string()),
  highFanIn: z.boolean(),
});
export type TaskBundleDbImpact = z.infer<typeof TaskBundleDbImpactSchema>;

export const PlanTaskContextOutputSchema = z.object({
  task: z.string(),
  matchedKeywords: z.array(z.string()),
  matchedFlows: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      domain: z.string(),
      pathNodes: z.array(z.string()),
    }),
  ),
  impactFiles: z.array(z.string()),
  keySignatures: z.array(TaskBundleSignatureSchema),
  dbImpactTables: z.array(TaskBundleDbImpactSchema),
  whereToCreate: z.record(z.string(), z.string()),
  whereToCreateByScope: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  codingStandardHints: z
    .object({
      fileNamingStyle: z.string().optional(),
      loggingLibrary: z.string().optional(),
      commitFormat: z.string().optional(),
    })
    .optional(),
  nextMigrationSequence: z.string().nullable(),
  matchedExemplars: z.array(ExemplarEntrySchema),
  verificationProfiles: z.array(VerificationProfileEntrySchema),
  hotspotWarnings: z.array(ImpactHotspotWarningSchema),
  architecturalGuardrails: z.array(ArchitecturalGuardrailSchema).optional(),
  legacyIgnore: z.array(z.string()).optional(),
  estimatedTokens: z.number().int().nonnegative(),
  truncated: z.boolean(),
});
export type PlanTaskContextOutput = z.infer<typeof PlanTaskContextOutputSchema>;

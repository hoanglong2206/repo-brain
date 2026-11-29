import { z } from 'zod';
import {
  CodeEdgeDtoSchema,
  DbEntityDtoSchema,
  SymbolNodeDtoSchema,
  LearnedRuleDtoSchema,
} from './graph.js';
import { ExemplarEntrySchema, VerificationProfileEntrySchema } from './context-pack.js';

export const GetProjectPlaybookInputSchema = z.object({
  domains: z.array(z.string()).optional(),
});
export type GetProjectPlaybookInput = z.infer<typeof GetProjectPlaybookInputSchema>;

export const GetProjectPlaybookOutputSchema = z.object({
  projectRoot: z.string(),
  playbookMarkdown: z.string(),
  learnedRulesMarkdown: z.string(),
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

export const QueryImpactSubgraphOutputSchema = z.object({
  query: z.string(),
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

export const ProposeLearnedRuleInputSchema = z.object({
  prContext: z.string().min(1),
  reviewComment: z.string().min(1),
  suggestedScope: z.string().min(1),
});
export type ProposeLearnedRuleInput = z.infer<typeof ProposeLearnedRuleInputSchema>;

export const ProposeLearnedRuleOutputSchema = z.object({
  rule: LearnedRuleDtoSchema,
  queuedForReview: z.boolean(),
});
export type ProposeLearnedRuleOutput = z.infer<typeof ProposeLearnedRuleOutputSchema>;

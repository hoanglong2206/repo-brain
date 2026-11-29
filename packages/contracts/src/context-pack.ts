import { z } from 'zod';

export const NamingConventionEntrySchema = z.object({
  scope: z.string(),
  pattern: z.string(),
  description: z.string(),
  confidence: z.number().min(0).max(1),
});
export type NamingConventionEntry = z.infer<typeof NamingConventionEntrySchema>;

export const ConventionsPackSchema = z.object({
  version: z.string().default('1.0.0'),
  generatedAt: z.string(),
  activeNamingRules: z.array(NamingConventionEntrySchema),
  legacyIgnore: z.array(z.string()),
  conflictsResolved: z.number().int().nonnegative(),
});
export type ConventionsPack = z.infer<typeof ConventionsPackSchema>;

export const GitRulesPackSchema = z.object({
  version: z.string().default('1.0.0'),
  generatedAt: z.string(),
  branchPatterns: z.array(z.string()),
  commitMessageRegex: z.string(),
  commitTypes: z.array(z.string()),
  prChecklist: z.array(z.string()),
});
export type GitRulesPack = z.infer<typeof GitRulesPackSchema>;

export const ExemplarEntrySchema = z.object({
  category: z.string(),
  title: z.string(),
  filePath: z.string(),
  reason: z.string(),
  symbols: z.array(z.string()),
});
export type ExemplarEntry = z.infer<typeof ExemplarEntrySchema>;

export const ExemplarsPackSchema = z.object({
  version: z.string().default('1.0.0'),
  generatedAt: z.string(),
  exemplars: z.array(ExemplarEntrySchema),
});
export type ExemplarsPack = z.infer<typeof ExemplarsPackSchema>;

export const VerificationProfileEntrySchema = z.object({
  scopeGlob: z.string(),
  moduleName: z.string(),
  commands: z.object({
    lint: z.string().optional(),
    typecheck: z.string().optional(),
    test: z.string().optional(),
    build: z.string().optional(),
  }),
});
export type VerificationProfileEntry = z.infer<typeof VerificationProfileEntrySchema>;

export const VerificationPackSchema = z.object({
  version: z.string().default('1.0.0'),
  generatedAt: z.string(),
  profiles: z.array(VerificationProfileEntrySchema),
});
export type VerificationPack = z.infer<typeof VerificationPackSchema>;

export const CompileContextPackRequestSchema = z.object({
  architectureOverview: z.string().optional(),
  domainGlossary: z.record(z.string(), z.string()).optional(),
  legacyIgnorePaths: z.array(z.string()).optional(),
});
export type CompileContextPackRequest = z.infer<typeof CompileContextPackRequestSchema>;

export const CompileResultDtoSchema = z.object({
  outputDir: z.string(),
  generatedFiles: z.array(z.string()),
  compiledAt: z.string(),
});
export type CompileResultDto = z.infer<typeof CompileResultDtoSchema>;

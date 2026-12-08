import { z } from 'zod';
import { ConflictCategorySchema, ConflictResolutionSchema } from './graph.js';

export const ArchitecturalGuardrailSchema = z.object({
  id: z.string(),
  category: ConflictCategorySchema,
  preferredPattern: z.string(),
  avoidPattern: z.string(),
  rationale: z.string(),
  resolution: ConflictResolutionSchema,
  legacyFilesSample: z.array(z.string()),
});
export type ArchitecturalGuardrailDto = z.infer<typeof ArchitecturalGuardrailSchema>;

export const ArchitectureHygieneDtoSchema = z.object({
  autoResolvedConflictsCount: z.number().int().nonnegative(),
  autoIsolatedLegacyFilesCount: z.number().int().nonnegative(),
  isolatedLegacyFiles: z.array(
    z.object({
      path: z.string(),
      reason: z.string(),
    }),
  ),
  guardrails: z.array(ArchitecturalGuardrailSchema),
  generatedAt: z.string(),
});
export type ArchitectureHygieneDto = z.infer<typeof ArchitectureHygieneDtoSchema>;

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

export const ProjectSpecPackSchema = z.object({
  version: z.string().default('2.0.0'),
  generatedAt: z.string(),
  projectName: z.string(),
  architectureOverview: z.string(),
  projectClassification: z.unknown().nullable().optional(),
  businessCapabilities: z.unknown().nullable().optional(),
  techStack: z.object({
    languages: z.array(z.string()),
    frameworks: z.array(z.string()),
    databases: z.array(z.string()),
    orms: z.array(z.string()),
    uiLibraries: z.array(z.string()),
    buildTools: z.array(z.string()),
    testing: z.array(z.string()),
  }),
  normalizedDirectoryStructure: z.object({
    patterns: z.array(z.unknown()),
    layerSummary: z.record(z.string(), z.array(z.string())),
    whereToCreate: z.record(z.string(), z.string()).default({}),
    whereToCreateByScope: z
      .record(z.string(), z.record(z.string(), z.string()))
      .optional(),
  }),
  codeConventions: z.unknown().nullable(),
  activeNamingRules: z.array(NamingConventionEntrySchema),
  gitRules: z.object({
    branchPatterns: z.array(z.string()),
    commitMessageRegex: z.string(),
    commitFormat: z.string().optional(),
    commitTypes: z.array(z.string()),
    prChecklist: z.array(z.string()),
  }),
  exemplars: z.array(ExemplarEntrySchema),
  verificationProfiles: z.array(VerificationProfileEntrySchema),
  architecturalGuardrails: z.array(ArchitecturalGuardrailSchema).optional(),
  legacyIgnore: z.array(z.string()).optional(),
});
export type ProjectSpecPack = z.infer<typeof ProjectSpecPackSchema>;

export const DbSchemaPackSchema = z.object({
  version: z.string().default('2.0.0'),
  generatedAt: z.string(),
  engines: z.array(z.string()),
  totalTables: z.number().int().nonnegative(),
  totalRelations: z.number().int().nonnegative(),
  nextMigrationSequence: z.string().nullable().default(null),
  schemas: z
    .array(
      z.object({
        schemaName: z.string(),
        tableCount: z.number().int().nonnegative(),
        tableStyle: z.string(),
      }),
    )
    .default([]),
  tables: z.array(
    z.object({
      tableName: z.string(),
      schemaName: z.string(),
      mappedSymbolId: z.string().nullable(),
      columns: z.array(
        z.object({
          name: z.string(),
          type: z.string(),
          nullable: z.boolean(),
          isPrimaryKey: z.boolean(),
        }),
      ),
      relations: z.array(
        z.object({
          field: z.string(),
          targetTable: z.string(),
          kind: z.string(),
        }),
      ),
      referencedBy: z
        .array(
          z.object({
            sourceTable: z.string(),
            field: z.string(),
            kind: z.string(),
          }),
        )
        .default([]),
      referencedInCodeFiles: z.array(z.string()).default([]),
      highFanIn: z.boolean().default(false),
    }),
  ),
});
export type DbSchemaPack = z.infer<typeof DbSchemaPackSchema>;

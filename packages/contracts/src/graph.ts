import { z } from 'zod';

export const EdgeTypeSchema = z.enum([
  'IMPORTS',
  'CALLS',
  'IMPLEMENTS',
  'USES_TABLE',
  'EXPOSES_ROUTE',
]);
export type EdgeType = z.infer<typeof EdgeTypeSchema>;

export const SymbolKindSchema = z.enum([
  'function',
  'class',
  'interface',
  'type',
  'method',
  'variable',
  'route',
  'component',
]);
export type SymbolKind = z.infer<typeof SymbolKindSchema>;

export const FileNodeDtoSchema = z.object({
  path: z.string(),
  lang: z.string(),
  contentHash: z.string(),
  roleTag: z.string(),
  isLegacy: z.boolean(),
  hotspotScore: z.number(),
  updatedAt: z.string(),
});
export type FileNodeDto = z.infer<typeof FileNodeDtoSchema>;

export const SymbolNodeDtoSchema = z.object({
  id: z.string(),
  filePath: z.string(),
  name: z.string(),
  kind: SymbolKindSchema,
  signature: z.string(),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  exported: z.boolean(),
});
export type SymbolNodeDto = z.infer<typeof SymbolNodeDtoSchema>;

export const CodeEdgeDtoSchema = z.object({
  sourceId: z.string(),
  targetId: z.string(),
  edgeType: EdgeTypeSchema,
  weight: z.number(),
});
export type CodeEdgeDto = z.infer<typeof CodeEdgeDtoSchema>;

export const DbColumnDtoSchema = z.object({
  name: z.string(),
  type: z.string(),
  nullable: z.boolean().default(false),
  isPrimaryKey: z.boolean().default(false),
});
export type DbColumnDto = z.infer<typeof DbColumnDtoSchema>;

export const DbRelationDtoSchema = z.object({
  field: z.string(),
  targetTable: z.string(),
  kind: z.enum(['one-to-one', 'one-to-many', 'many-to-one', 'many-to-many']),
});
export type DbRelationDto = z.infer<typeof DbRelationDtoSchema>;

export const DbEntityDtoSchema = z.object({
  tableName: z.string(),
  schemaName: z.string(),
  columns: z.array(DbColumnDtoSchema),
  relations: z.array(DbRelationDtoSchema),
  mappedSymbolId: z.string().nullable(),
});
export type DbEntityDto = z.infer<typeof DbEntityDtoSchema>;

export const CoChangePairDtoSchema = z.object({
  fileA: z.string(),
  fileB: z.string(),
  coCommitCount: z.number().int().nonnegative(),
  confidenceScore: z.number().min(0).max(1),
  lastSeenAt: z.string(),
});
export type CoChangePairDto = z.infer<typeof CoChangePairDtoSchema>;

export const BusinessFlowDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  domain: z.string(),
  entryPointId: z.string().nullable(),
  pathNodes: z.array(z.string()),
  summary: z.string(),
  verified: z.boolean(),
});
export type BusinessFlowDto = z.infer<typeof BusinessFlowDtoSchema>;

export const ConflictResolutionSchema = z.enum([
  'pending',
  'adopt_dominant',
  'mark_legacy_ignore',
  'keep_both',
]);
export type ConflictResolution = z.infer<typeof ConflictResolutionSchema>;

export const ConflictItemDtoSchema = z.object({
  id: z.string(),
  category: z.enum(['naming', 'architecture', 'state-management', 'api-style', 'git-convention']),
  title: z.string(),
  description: z.string(),
  dominantPattern: z.string(),
  legacyPattern: z.string(),
  dominantFiles: z.array(z.string()),
  legacyFiles: z.array(z.string()),
  recencyScoreDominant: z.number(),
  recencyScoreLegacy: z.number(),
  resolution: ConflictResolutionSchema,
});
export type ConflictItemDto = z.infer<typeof ConflictItemDtoSchema>;

export const LearnedRuleStatusSchema = z.enum(['pending', 'approved', 'rejected']);
export type LearnedRuleStatus = z.infer<typeof LearnedRuleStatusSchema>;

export const LearnedRuleDtoSchema = z.object({
  id: z.string(),
  title: z.string(),
  ruleText: z.string(),
  scopeGlob: z.string(),
  status: LearnedRuleStatusSchema,
  sourcePr: z.string(),
  createdAt: z.string(),
});
export type LearnedRuleDto = z.infer<typeof LearnedRuleDtoSchema>;

export const SyncStateDtoSchema = z.object({
  repoId: z.string(),
  currentBranch: z.string(),
  lastIndexedSha: z.string().nullable(),
  lastSyncedAt: z.string(),
});
export type SyncStateDto = z.infer<typeof SyncStateDtoSchema>;

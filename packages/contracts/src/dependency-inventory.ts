import { z } from 'zod';

export const DependencyTypeSchema = z.enum([
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
]);
export type DependencyType = z.infer<typeof DependencyTypeSchema>;

export const DependencySpecKindSchema = z.enum([
  'semver',
  'workspace',
  'local',
  'git',
  'alias',
  'tag',
  'unknown',
]);
export type DependencySpecKind = z.infer<typeof DependencySpecKindSchema>;

export const DependencyInventoryEntryDtoSchema = z.object({
  name: z.string().min(1),
  declaredVersion: z.string().min(1),
  dependencyType: DependencyTypeSchema,
  manifestPath: z.string().min(1),
  workspaceName: z.string().nullable(),
  specKind: DependencySpecKindSchema,
});
export type DependencyInventoryEntryDto = z.infer<typeof DependencyInventoryEntryDtoSchema>;

export const DependencyInventoryDtoSchema = z.object({
  manifestCount: z.number().int().nonnegative(),
  dependencyCount: z.number().int().nonnegative(),
  dependencies: z.array(DependencyInventoryEntryDtoSchema),
  packageManagers: z.array(z.string()),
  lockfiles: z.array(z.string()),
  warnings: z.array(z.string()),
  truncated: z.boolean(),
});
export type DependencyInventoryDto = z.infer<typeof DependencyInventoryDtoSchema>;

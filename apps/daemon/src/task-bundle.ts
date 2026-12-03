import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PlanTaskContextOutputSchema,
  type DbSchemaPack,
  type ExemplarEntry,
  type PlanTaskContextOutput,
  type ProjectSpecPack,
  type VerificationProfileEntry,
} from '@repo-brain/contracts';
import { mergeDbEntities } from '@repo-brain/core-domain';
import type { ManagedProject } from './project-registry.js';

export async function buildTaskContextBundle(
  project: ManagedProject,
  params: { task: string; entryFiles?: string[]; maxTokens?: number },
): Promise<PlanTaskContextOutput> {
  const maxTokens = params.maxTokens ?? 5000;
  const subgraphRes = await project.queryImpactSubgraph.execute({
    query: params.task,
    entryFiles: params.entryFiles,
    depth: 2,
    maxTokens,
  });

  if (!subgraphRes.ok) {
    throw new Error(subgraphRes.error.message);
  }

  const subgraph = subgraphRes.value;
  const matchedKeywords = subgraph.matchedKeywords ?? [];
  const sharedDir = join(project.rootPath, '.repo-brain', 'shared');
  const specPath = join(sharedDir, 'PROJECT_SPEC.json');
  const dbPath = join(sharedDir, 'DB_SCHEMA.json');

  const specPack = existsSync(specPath)
    ? (JSON.parse(readFileSync(specPath, 'utf8')) as Partial<ProjectSpecPack>)
    : null;
  const dbPack = existsSync(dbPath)
    ? (JSON.parse(readFileSync(dbPath, 'utf8')) as Partial<DbSchemaPack>)
    : null;

  const allFlows = await project.repository.getBusinessFlows();
  const impactFileSet = new Set(subgraph.files);
  const matchedFlowIds = new Set((subgraph.matchedFlows ?? []).map((f) => f.id));

  const matchedFlows = allFlows
    .filter((flow) => {
      if (matchedFlowIds.has(flow.id)) return true;
      if (flow.pathNodes.some((n) => impactFileSet.has(n))) return true;
      const hay = `${flow.name} ${flow.domain} ${flow.summary}`.toLowerCase();
      return matchedKeywords.some((kw) => hay.includes(kw));
    })
    .slice(0, 12)
    .map((flow) => ({
      id: flow.id,
      name: flow.name,
      domain: flow.domain,
      pathNodes: flow.pathNodes,
    }));

  const flowFiles = new Set<string>();
  const flowDbNames = new Set<string>();
  for (const flow of matchedFlows) {
    for (const node of flow.pathNodes) {
      if (node.startsWith('db::')) {
        flowDbNames.add(node.slice(4).toLowerCase());
      } else if (!node.startsWith('route::')) {
        flowFiles.add(node);
      }
    }
  }

  const combinedImpactFiles = Array.from(new Set([...subgraph.files, ...flowFiles])).slice(0, 40);

  const keySignatures = subgraph.symbols
    .filter((sym) => sym.exported || sym.kind === 'route')
    .slice(0, 35)
    .map((sym) => ({
      filePath: sym.filePath,
      kind: sym.kind,
      name: sym.name,
      signature: sym.signature,
    }));

  const dbEntities =
    dbPack?.tables ??
    mergeDbEntities(await project.repository.getDbEntities()).map((e) => ({
      ...e,
      referencedBy: [],
      referencedInCodeFiles: [],
      highFanIn: false,
    }));

  const impactedTableNames = new Set<string>([
    ...subgraph.dbEntities.map((d) => d.tableName.toLowerCase()),
    ...flowDbNames,
  ]);
  for (const table of dbEntities) {
    if (
      matchedKeywords.some((kw) => table.tableName.toLowerCase().includes(kw)) ||
      (table.referencedInCodeFiles ?? []).some((f) => impactFileSet.has(f))
    ) {
      impactedTableNames.add(table.tableName.toLowerCase());
    }
  }

  const dbImpactTables = dbEntities
    .filter((t) => impactedTableNames.has(t.tableName.toLowerCase()))
    .slice(0, 15)
    .map((t) => ({
      tableName: t.tableName,
      schemaName: t.schemaName,
      columns: t.columns.slice(0, 20).map((c) => `${c.name}:${c.type}${c.isPrimaryKey ? ' [PK]' : ''}`),
      referencedByTables: Array.from(new Set((t.referencedBy ?? []).map((r) => r.sourceTable))),
      referencedInCodeFiles: t.referencedInCodeFiles ?? [],
      highFanIn: Boolean(t.highFanIn),
    }));

  const exemplars: ExemplarEntry[] = (specPack?.exemplars ?? project.metadata.exemplars).slice(0, 4);
  const allVerification: VerificationProfileEntry[] =
    specPack?.verificationProfiles ??
    (project.metadata.verificationProfiles.length > 0
      ? project.metadata.verificationProfiles
      : await project.workspaceReader.detectVerificationProfiles(project.rootPath));

  const verificationProfiles = allVerification.filter((profile) => {
    if (profile.scopeGlob === '**/*') return true;
    const prefix = profile.scopeGlob.replace(/\/\*\*$/, '').replace(/\*+$/, '');
    return combinedImpactFiles.some((f) => f.replace(/\\/g, '/').startsWith(prefix));
  });

  const payloadWithoutTokens = {
    task: params.task,
    matchedKeywords,
    matchedFlows,
    impactFiles: combinedImpactFiles,
    keySignatures,
    dbImpactTables,
    whereToCreate: specPack?.normalizedDirectoryStructure?.whereToCreate ?? {},
    nextMigrationSequence: dbPack?.nextMigrationSequence ?? null,
    matchedExemplars: exemplars,
    verificationProfiles: verificationProfiles.length > 0 ? verificationProfiles : allVerification,
    hotspotWarnings: subgraph.hotspotWarnings,
    truncated: subgraph.truncated,
  };

  const estimatedTokens = Math.ceil(JSON.stringify(payloadWithoutTokens).length / 4);

  return PlanTaskContextOutputSchema.parse({
    ...payloadWithoutTokens,
    estimatedTokens,
  });
}

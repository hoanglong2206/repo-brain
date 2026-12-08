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
import {
  autoResolveConflicts,
  buildArchitecturalGuardrails,
  mergeDbEntities,
} from '@repo-brain/core-domain';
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

  const [allFlows, allFiles] = await Promise.all([
    project.repository.getBusinessFlows(),
    project.repository.getFiles(),
  ]);
  const legacyFileSet = new Set(allFiles.filter((f) => f.isLegacy).map((f) => f.path));
  const impactFileSet = new Set(subgraph.files.filter((f) => !legacyFileSet.has(f)));
  const matchedFlowIds = new Set((subgraph.matchedFlows ?? []).map((f) => f.id));

  const matchedFlows = allFlows
    .map((flow) => {
      const fileNodesInFlow = flow.pathNodes.filter(
        (n) => !n.startsWith('db::') && !n.startsWith('route::'),
      );
      if (fileNodesInFlow.length > 0 && fileNodesInFlow.every((n) => legacyFileSet.has(n))) {
        return null;
      }
      let score = matchedFlowIds.has(flow.id) ? 6 : 0;
      for (const n of fileNodesInFlow) {
        if (impactFileSet.has(n)) score += 3;
      }
      const lowerDomain = flow.domain.toLowerCase();
      const lowerName = flow.name.toLowerCase();
      const lowerSummary = flow.summary.toLowerCase();
      for (const kw of matchedKeywords) {
        if (lowerDomain.includes(kw)) score += 3;
        if (lowerName.includes(kw)) score += 2;
        if (lowerSummary.includes(kw)) score += 1;
      }
      return score > 0 ? { flow, score } : null;
    })
    .filter((item): item is { flow: (typeof allFlows)[number]; score: number } => item !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map(({ flow }) => ({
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
      } else if (!node.startsWith('route::') && !legacyFileSet.has(node)) {
        flowFiles.add(node);
      }
    }
  }

  const combinedImpactFiles = Array.from(new Set([...impactFileSet, ...flowFiles])).slice(0, 40);

  const keySignatures = subgraph.symbols
    .filter((sym) => !legacyFileSet.has(sym.filePath) && (sym.exported || sym.kind === 'route'))
    .sort((a, b) => {
      const aInFlow = flowFiles.has(a.filePath) ? 0 : 1;
      const bInFlow = flowFiles.has(b.filePath) ? 0 : 1;
      return aInFlow - bInFlow;
    })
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

  const resolvedConflicts = autoResolveConflicts(await project.repository.getConflicts());
  const architecturalGuardrails = (
    specPack?.architecturalGuardrails ?? buildArchitecturalGuardrails(resolvedConflicts)
  ).slice(0, 5);
  const allLegacyFiles = specPack?.legacyIgnore ?? [...legacyFileSet];

  const conventionsRecord =
    specPack?.codeConventions && typeof specPack.codeConventions === 'object'
      ? (specPack.codeConventions as {
          fileNaming?: { style?: string };
          loggingConvention?: { library?: string };
          gitConventions?: { commitFormat?: string };
        })
      : null;
  const codingStandardHints =
    conventionsRecord || specPack?.gitRules?.commitFormat
      ? {
          fileNamingStyle: conventionsRecord?.fileNaming?.style,
          loggingLibrary: conventionsRecord?.loggingConvention?.library,
          commitFormat: specPack?.gitRules?.commitFormat ?? conventionsRecord?.gitConventions?.commitFormat,
        }
      : undefined;

  const payload = {
    task: params.task,
    matchedKeywords,
    matchedFlows,
    impactFiles: combinedImpactFiles,
    keySignatures,
    dbImpactTables,
    whereToCreate: specPack?.normalizedDirectoryStructure?.whereToCreate ?? {},
    whereToCreateByScope: specPack?.normalizedDirectoryStructure?.whereToCreateByScope,
    codingStandardHints,
    nextMigrationSequence: dbPack?.nextMigrationSequence ?? null,
    matchedExemplars: exemplars,
    verificationProfiles: verificationProfiles.length > 0 ? verificationProfiles : allVerification,
    hotspotWarnings: subgraph.hotspotWarnings,
    architecturalGuardrails,
    legacyIgnore: allLegacyFiles.slice(0, 15),
    truncated: subgraph.truncated,
  };

  const estimateTokens = (obj: unknown): number => Math.ceil(JSON.stringify(obj).length / 4);
  const trimSteps: Array<() => void> = [
    () => {
      payload.keySignatures = payload.keySignatures.slice(0, 8);
    },
    () => {
      payload.impactFiles = payload.impactFiles.slice(0, 10);
    },
    () => {
      payload.dbImpactTables = payload.dbImpactTables
        .slice(0, 4)
        .map((t) => ({ ...t, columns: t.columns.slice(0, 8) }));
    },
    () => {
      payload.matchedFlows = payload.matchedFlows.slice(0, 3);
    },
    () => {
      payload.legacyIgnore = payload.legacyIgnore.slice(0, 3);
      payload.hotspotWarnings = payload.hotspotWarnings.slice(0, 3);
      payload.matchedExemplars = payload.matchedExemplars.slice(0, 1);
      payload.whereToCreateByScope = undefined;
    },
    () => {
      payload.keySignatures = payload.keySignatures.slice(0, 2);
      payload.dbImpactTables = payload.dbImpactTables
        .slice(0, 1)
        .map((t) => ({ ...t, columns: t.columns.slice(0, 4) }));
      payload.impactFiles = payload.impactFiles.slice(0, 4);
    },
    () => {
      payload.codingStandardHints = undefined;
      payload.architecturalGuardrails = payload.architecturalGuardrails.slice(0, 1);
      payload.verificationProfiles = payload.verificationProfiles.slice(0, 1);
      payload.matchedFlows = payload.matchedFlows.slice(0, 1);
      payload.matchedExemplars = [];
    },
    () => {
      payload.keySignatures = [];
      payload.dbImpactTables = [];
      payload.impactFiles = payload.impactFiles.slice(0, 2);
    },
  ];
  for (const step of trimSteps) {
    if (estimateTokens(payload) <= maxTokens) break;
    step();
    payload.truncated = true;
  }

  const estimatedTokens = estimateTokens(payload);

  return PlanTaskContextOutputSchema.parse({
    ...payload,
    estimatedTokens,
  });
}

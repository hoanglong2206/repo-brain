import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { DbSchemaPack, ProjectSpecPack } from '@repo-brain/contracts';
import {
  buildArchitecturalGuardrails,
  type CompileOutput,
  type ContextPackArtifact,
  type ContextPackInput,
  type DirectoryMapNode,
  type IContextCompiler,
  type PreviewOutput,
} from '@repo-brain/core-domain';
import {
  buildFeatureClusters,
  type CanonicalChainCluster,
  type FeatureClusterSummary,
} from './flow-clustering.js';

export const FEATURE_SHARD_THRESHOLD = 20;
export const MIN_FLOWS_PER_SHARD = 3;
export const MAX_FEATURE_SHARDS = 20;

const LEGACY_SHARED_FILES = [
  'PLAYBOOK.md',
  'CONVENTIONS.json',
  'GIT_RULES.json',
  'EXEMPLARS.json',
  'VERIFICATION.json',
  'LEARNED_RULES.md',
];

export class SharedContextCompiler implements IContextCompiler {
  private renderArtifacts(input: ContextPackInput, timestamp: string): ContextPackArtifact[] {
    const clusters = buildFeatureClusters(input);
    const shardEnabled = input.businessFlows.length > FEATURE_SHARD_THRESHOLD;
    const shardedFeatures = shardEnabled
      ? clusters
          .filter((c) => c.flowsCount >= MIN_FLOWS_PER_SHARD || c.clusters.length >= 2)
          .sort((a, b) => b.flowsCount - a.flowsCount)
          .slice(0, MAX_FEATURE_SHARDS)
      : [];
    const shardedFeatureKeys = new Set(shardedFeatures.map((f) => f.featureKey));
    const shouldShard = shardedFeatureKeys.size > 0;

    const projectSpec = buildProjectSpecPack(input, timestamp);
    const dbSchema = buildDbSchemaPack(input, timestamp);
    const businessFlowsMd = renderBusinessFlowsMarkdown(
      input,
      clusters,
      projectSpec,
      dbSchema,
      shardedFeatureKeys,
      timestamp,
    );

    const artifacts: ContextPackArtifact[] = [
      { fileName: 'BUSINESS_FLOWS.md', content: businessFlowsMd },
      { fileName: 'PROJECT_SPEC.json', content: JSON.stringify(projectSpec, null, 2) + '\n' },
      { fileName: 'DB_SCHEMA.json', content: JSON.stringify(dbSchema, null, 2) + '\n' },
    ];

    if (shouldShard) {
      for (const feature of shardedFeatures) {
        artifacts.push({
          fileName: feature.shardFileName,
          content: renderFeatureShardMarkdown(input.projectName, feature, timestamp),
        });
      }
    }

    return artifacts;
  }

  async preview(input: ContextPackInput): Promise<PreviewOutput> {
    const sharedDir = join(input.projectRoot, '.repo-brain', 'shared');
    const generatedAt = new Date().toISOString();
    const files = this.renderArtifacts(input, generatedAt);

    return {
      outputDir: sharedDir,
      files,
      generatedAt,
    };
  }

  async compile(input: ContextPackInput): Promise<CompileOutput> {
    const sharedDir = join(input.projectRoot, '.repo-brain', 'shared');
    await mkdir(sharedDir, { recursive: true });

    const compiledAt = new Date().toISOString();
    const artifacts = this.renderArtifacts(input, compiledAt);

    await Promise.all([
      ...LEGACY_SHARED_FILES.map((name) =>
        rm(join(sharedDir, name), { force: true }).catch(() => undefined),
      ),
      rm(join(sharedDir, 'features'), { recursive: true, force: true }).catch(() => undefined),
    ]);

    const generatedFiles: string[] = [];
    for (const { fileName, content } of artifacts) {
      const targetPath = join(sharedDir, fileName);
      await mkdir(dirname(targetPath), { recursive: true });
      await writeFile(targetPath, content, 'utf8');
      generatedFiles.push(fileName);
    }

    return {
      outputDir: sharedDir,
      generatedFiles,
      compiledAt,
    };
  }
}

function buildProjectSpecPack(input: ContextPackInput, compiledAt: string): ProjectSpecPack {
  const findings = input.technologyProfile?.findings ?? [];
  const namesByCategory = (cat: string): string[] =>
    Array.from(new Set(findings.filter((f) => f.category === cat).map((f) => f.name)));

  const directories = input.directoryMap?.directories ?? [];
  const layerSummary: Record<string, string[]> = {};
  for (const dir of directories) {
    if (dir.path === '.' || !dir.layer || dir.layer === 'unknown') continue;
    const list = layerSummary[dir.layer] ?? [];
    if (list.length < 15) {
      list.push(dir.path);
    }
    layerSummary[dir.layer] = list;
  }

  return {
    version: '2.0.0',
    generatedAt: compiledAt,
    projectName: input.projectName,
    architectureOverview: input.architectureOverview,
    projectClassification: input.technologyProfile?.classification ?? null,
    businessCapabilities: input.technologyProfile?.businessCapabilities ?? null,
    techStack: {
      languages: namesByCategory('language'),
      frameworks: namesByCategory('framework'),
      databases: namesByCategory('database'),
      orms: namesByCategory('orm'),
      uiLibraries: namesByCategory('ui-library'),
      buildTools: namesByCategory('build-tool'),
      testing: namesByCategory('testing'),
    },
    normalizedDirectoryStructure: {
      patterns: input.directoryMap?.normalizedPatterns ?? [],
      layerSummary,
      whereToCreate: inferWhereToCreateMap(directories),
      whereToCreateByScope: inferWhereToCreateByScope(directories),
    },
    codeConventions: input.conventions ?? null,
    activeNamingRules: input.namingRules,
    gitRules: {
      branchPatterns:
        input.conventions?.gitConventions.branchPatterns ?? input.gitRules.branchPatterns,
      commitMessageRegex: input.gitRules.commitMessageRegex,
      commitFormat: input.conventions?.gitConventions.commitFormat,
      commitTypes: input.conventions?.gitConventions.commitTypes ?? input.gitRules.commitTypes,
      prChecklist: input.gitRules.prChecklist,
    },
    exemplars: input.exemplars,
    verificationProfiles: input.verificationProfiles,
    architecturalGuardrails:
      input.architectureHygiene?.guardrails ?? buildArchitecturalGuardrails(input.conflicts ?? []),
    legacyIgnore: input.legacyIgnore.slice(0, 30),
  };
}

function inferWhereToCreateMap(directories: DirectoryMapNode[]): Record<string, string> {
  const isAllLegacyDir = (d: DirectoryMapNode): boolean =>
    d.directFileCount > 0 && d.legacyFileCount >= d.directFileCount;

  const pickFirst = (predicate: (dir: DirectoryMapNode) => boolean): string | undefined =>
    directories
      .filter((d) => d.path !== '.' && !isAllLegacyDir(d) && predicate(d))
      .sort((a, b) => a.path.length - b.path.length)[0]?.path;

  const map: Record<string, string> = {};
  const rules: Array<[string, (d: DirectoryMapNode) => boolean]> = [
    ['controller', (d) => d.purposeCategory === 'routes' && d.totalFileCount > 0],
    ['serviceInterface', (d) => /\/service$/i.test(d.path) && d.totalFileCount > 0],
    ['serviceImpl', (d) => /\/service\/impl$/i.test(d.path)],
    ['repository', (d) => /(repository|repositories|dao)$/i.test(d.path)],
    ['entity', (d) => /(entity|entities)$/i.test(d.path)],
    ['dto', (d) => /(dto|request|response)$/i.test(d.path)],
    ['constant', (d) => /(constant|constants|enum)$/i.test(d.path)],
    ['migration', (d) => /(migration|migrations|prisma)$/i.test(d.path)],
    ['uiScreen', (d) => /\/screens$/i.test(d.path)],
    ['uiFeature', (d) => /\/features$/i.test(d.path)],
    ['test', (d) => d.purposeCategory === 'tests' && d.totalFileCount > 0],
  ];

  for (const [slot, matcher] of rules) {
    const found = pickFirst(matcher);
    if (found) map[slot] = found;
  }
  return map;
}

function inferWhereToCreateByScope(
  directories: DirectoryMapNode[],
): Record<string, Record<string, string>> {
  const flat = inferWhereToCreateMap(directories);
  const pickScoped = (
    pathPrefixRe: RegExp,
    matcher: (d: DirectoryMapNode) => boolean,
  ): string | undefined =>
    directories
      .filter((d) => d.path !== '.' && pathPrefixRe.test(d.path) && matcher(d))
      .sort((a, b) => a.path.length - b.path.length)[0]?.path;

  const backend: Record<string, string> = {};
  if (flat.controller) backend.controller = flat.controller;
  if (flat.serviceInterface) backend.serviceInterface = flat.serviceInterface;
  if (flat.serviceImpl) backend.serviceImpl = flat.serviceImpl;
  if (flat.repository) backend.repository = flat.repository;
  if (flat.entity) backend.entity = flat.entity;
  if (flat.migration) backend.migration = flat.migration;

  const frontend: Record<string, string> = {};
  if (flat.uiScreen) frontend.uiScreen = flat.uiScreen;
  if (flat.uiFeature) frontend.uiFeature = flat.uiFeature;
  const uiHooks = pickScoped(/(web|desktop|frontend|client|ui|src)/i, (d) => /\/hooks$/i.test(d.path));
  const uiStores = pickScoped(/(web|desktop|frontend|client|ui|src)/i, (d) => /\/stores$/i.test(d.path));
  if (uiHooks) frontend.hooks = uiHooks;
  if (uiStores) frontend.stores = uiStores;

  const shared: Record<string, string> = {};
  if (flat.dto) shared.dto = flat.dto;
  if (flat.constant) shared.constant = flat.constant;
  if (flat.test) shared.test = flat.test;

  const scoped: Record<string, Record<string, string>> = {};
  if (Object.keys(backend).length > 0) scoped.backend = backend;
  if (Object.keys(frontend).length > 0) scoped.frontend = frontend;
  if (Object.keys(shared).length > 0) scoped.shared = shared;
  return scoped;
}

function buildDbSchemaPack(input: ContextPackInput, compiledAt: string): DbSchemaPack {
  const findings = input.technologyProfile?.findings ?? [];
  const engines = Array.from(
    new Set(
      findings
        .filter((f) => f.category === 'database' || f.category === 'orm')
        .map((f) => f.name),
    ),
  );
  const entities = input.dbEntities ?? [];
  const totalRelations = entities.reduce((acc, item) => acc + item.relations.length, 0);

  const incomingByTable = new Map<
    string,
    Array<{ sourceTable: string; field: string; kind: string }>
  >();
  for (const source of entities) {
    for (const rel of source.relations) {
      const targetKey = rel.targetTable.toLowerCase();
      const list = incomingByTable.get(targetKey) ?? [];
      list.push({ sourceTable: source.tableName, field: rel.field, kind: rel.kind });
      incomingByTable.set(targetKey, list);
    }
  }

  const schemaGroups = new Map<string, string[]>();
  for (const entity of entities) {
    const list = schemaGroups.get(entity.schemaName) ?? [];
    list.push(entity.tableName);
    schemaGroups.set(entity.schemaName, list);
  }
  const schemas = [...schemaGroups.entries()].map(([schemaName, names]) => ({
    schemaName,
    tableCount: names.length,
    tableStyle: detectDominantCaseStyle(names),
  }));

  const codeFilesByTable = new Map<string, Set<string>>();
  for (const edge of input.edges ?? []) {
    if (edge.edgeType !== 'USES_TABLE') continue;
    const srcFile = edge.sourceId.split('::')[0];
    if (!srcFile || srcFile.startsWith('db') || srcFile.startsWith('route')) continue;
    const targetName = (
      edge.targetId.startsWith('db::')
        ? edge.targetId.slice(4)
        : edge.targetId.split('::').pop() ?? edge.targetId
    ).toLowerCase();
    const set = codeFilesByTable.get(targetName) ?? new Set<string>();
    set.add(srcFile);
    codeFilesByTable.set(targetName, set);
  }

  return {
    version: '2.0.0',
    generatedAt: compiledAt,
    engines,
    totalTables: entities.length,
    totalRelations,
    nextMigrationSequence: inferNextMigrationSequence((input.files ?? []).map((f) => f.path)),
    schemas,
    tables: entities.map((entity) => {
      const lowerTable = entity.tableName.toLowerCase();
      const bareLower = lowerTable.includes('.') ? lowerTable.split('.').pop()! : lowerTable;
      const referencedBy =
        incomingByTable.get(lowerTable) ?? incomingByTable.get(bareLower) ?? [];
      const refCodeFiles = Array.from(
        new Set([
          ...(codeFilesByTable.get(lowerTable) ?? []),
          ...(codeFilesByTable.get(bareLower) ?? []),
        ]),
      ).sort();
      return {
        tableName: entity.tableName,
        schemaName: entity.schemaName,
        mappedSymbolId: entity.mappedSymbolId,
        columns: entity.columns,
        relations: entity.relations,
        referencedBy,
        referencedInCodeFiles: refCodeFiles,
        highFanIn: referencedBy.length >= 3 || refCodeFiles.length >= 4,
      };
    }),
  };
}

function inferNextMigrationSequence(filePaths: string[]): string | null {
  let maxNumericPrefix = 0;
  let numericWidth = 2;
  let numericStyle: 'dot' | 'flyway' | null = null;

  for (const p of filePaths) {
    const base = p.split('/').pop() ?? p;
    const dotMatch = /^(\d{2,4})\.(?:ddl|dml|mig|schema)_/i.exec(base);
    if (dotMatch?.[1]) {
      const n = Number.parseInt(dotMatch[1], 10);
      if (n >= maxNumericPrefix) {
        maxNumericPrefix = n;
        numericWidth = dotMatch[1].length;
        numericStyle = 'dot';
      }
      continue;
    }

    const flywayMatch = /^V(\d+)__/i.exec(base);
    if (flywayMatch?.[1]) {
      const n = Number.parseInt(flywayMatch[1], 10);
      if (n >= maxNumericPrefix) {
        maxNumericPrefix = n;
        numericStyle = 'flyway';
      }
    }
  }

  if (!numericStyle) return null;
  const next = maxNumericPrefix + 1;
  return numericStyle === 'flyway' ? `V${next}` : String(next).padStart(numericWidth, '0');
}

function detectDominantCaseStyle(names: string[]): string {
  if (names.length === 0) return 'N/A';
  if (names.every((n) => /^[A-Z0-9_]+$/.test(n))) return 'UPPER_SNAKE_CASE';
  if (names.every((n) => /^[a-z0-9_]+$/.test(n))) return 'snake_case';
  if (names.every((n) => /^[A-Z][A-Za-z0-9]*$/.test(n))) return 'PascalCase';
  return 'Mixed';
}

function formatScopedWhereToCreate(spec: ProjectSpecPack): string[] {
  const lines: string[] = [];
  const scoped = spec.normalizedDirectoryStructure.whereToCreateByScope;
  if (scoped && Object.keys(scoped).length > 0) {
    for (const [scopeName, slots] of Object.entries(scoped)) {
      const pairs = Object.entries(slots)
        .map(([k, v]) => `${k}=\`${v}\``)
        .join(', ');
      if (pairs) lines.push(`  - **${scopeName}:** ${pairs}`);
    }
    return lines;
  }

  const flatPairs = Object.entries(spec.normalizedDirectoryStructure.whereToCreate)
    .map(([k, v]) => `${k}=\`${v}\``)
    .join(', ');
  if (flatPairs) lines.push(`  - **Target Dirs:** ${flatPairs}`);
  return lines;
}

function formatClusterMarkdown(
  cluster: CanonicalChainCluster,
  idx: number,
  maxEndpoints: number,
): string[] {
  const label =
    idx === 0
      ? `Canonical Flow (${cluster.flowCount} entrypoint${cluster.flowCount > 1 ? 's' : ''})`
      : cluster.isExtended
        ? `Extended / Cross-Domain Flow (${cluster.flowCount})`
        : `Variant Flow (${cluster.flowCount})`;

  const lines: string[] = [`- **${label}:** \`${cluster.chainDisplay}\``];
  const listed = cluster.endpoints.slice(0, maxEndpoints);
  for (const ep of listed) {
    lines.push(`  - \`${ep.entryLabel}\` → \`${ep.handlerRef}\``);
  }
  if (cluster.endpoints.length > maxEndpoints) {
    lines.push(
      `  - *(+${cluster.endpoints.length - maxEndpoints} more endpoints sharing this exact canonical flow)*`,
    );
  }
  return lines;
}

function renderFeatureCardLines(
  feature: FeatureClusterSummary,
  isMasterShardedMode: boolean,
): string[] {
  const lines: string[] = [
    `### Feature: \`${feature.featureKey}\` (${feature.flowsCount} flow${feature.flowsCount > 1 ? 's' : ''}${
      isMasterShardedMode ? ` · Detail: \`${feature.shardFileName}\`` : ''
    })`,
  ];

  const primary = feature.clusters[0];
  const exceptions = feature.clusters.slice(1).filter((c) => c.isExtended);

  if (isMasterShardedMode) {
    if (primary) {
      lines.push(...formatClusterMarkdown(primary, 0, 5));
    }
    for (let i = 0; i < exceptions.slice(0, 3).length; i += 1) {
      lines.push(...formatClusterMarkdown(exceptions[i]!, i + 1, 3));
    }
    if (feature.clusters.length > 1 && exceptions.length === 0) {
      lines.push(
        `- *Additional variant chains (${feature.clusters.length - 1}) documented in \`${feature.shardFileName}\`.*`,
      );
    }
  } else {
    for (let i = 0; i < feature.clusters.length; i += 1) {
      lines.push(...formatClusterMarkdown(feature.clusters[i]!, i, 12));
    }
    if (feature.signatures.length > 0) {
      lines.push('- **Key Public Signatures & Guards:**');
      for (const sig of feature.signatures.slice(0, 10)) {
        lines.push(`  - \`${sig.fileName}\` [${sig.kind} ${sig.lineSpan}]: \`${sig.signature}\``);
      }
    }
  }

  if (feature.linkedTests.length > 0) {
    lines.push(`- **Linked Tests:** ${feature.linkedTests.map((t) => `\`${t}\``).join(', ')}`);
  }
  if (feature.hotspots.length > 0) {
    lines.push(
      `- **Hotspot Alert:** ${feature.hotspots.map((h) => `\`${h.filePath}\` (${h.hotspotScore})`).join(', ')}`,
    );
  }
  if (feature.coChanges.length > 0) {
    lines.push(
      `- **Co-change Coupling:** ${feature.coChanges
        .slice(0, 2)
        .map((c) => `\`${c.fileA}\` ↔ \`${c.fileB}\` (${Math.round(c.confidenceScore * 100)}%)`)
        .join(', ')}`,
    );
  }

  return lines;
}

function renderFeatureShardMarkdown(
  projectName: string,
  feature: FeatureClusterSummary,
  compiledAt: string,
): string {
  const lines: string[] = [
    `# ${projectName} — Feature Shard: \`${feature.featureKey}\``,
    '',
    `> Compiled at \`${compiledAt}\` · ${feature.flowsCount} flow(s) · Keywords: ${feature.keywords.join(', ')}`,
    '',
    '## 1. Execution Flow Clusters & Exact Dispatch Map',
  ];

  for (let i = 0; i < feature.clusters.length; i += 1) {
    lines.push(...formatClusterMarkdown(feature.clusters[i]!, i, 50));
  }

  if (feature.signatures.length > 0) {
    lines.push('', '## 2. Key Public Signatures & Guards');
    for (const sig of feature.signatures) {
      lines.push(`- \`${sig.fileName}\` [${sig.kind} ${sig.lineSpan}]: \`${sig.signature}\``);
    }
  }

  if (feature.relatedDbEntities.length > 0) {
    lines.push('', '## 3. Feature Database Entities');
    for (const entity of feature.relatedDbEntities) {
      const cols = entity.columns
        .slice(0, 18)
        .map((c) => `${c.name}:${c.type}${c.isPrimaryKey ? '[PK]' : ''}`)
        .join(', ');
      lines.push(`- \`${entity.schemaName}.${entity.tableName}\`: ${cols}`);
    }
  }

  if (feature.linkedTests.length > 0 || feature.hotspots.length > 0 || feature.coChanges.length > 0) {
    lines.push('', '## 4. Tests, Hotspots & Co-change Alerts');
    if (feature.linkedTests.length > 0) {
      lines.push(`- **Tests:** ${feature.linkedTests.map((t) => `\`${t}\``).join(', ')}`);
    }
    if (feature.hotspots.length > 0) {
      lines.push(
        `- **Hotspots:** ${feature.hotspots.map((h) => `\`${h.filePath}\` (${h.hotspotScore})`).join(', ')}`,
      );
    }
    if (feature.coChanges.length > 0) {
      lines.push(
        `- **Co-changes:** ${feature.coChanges
          .map((c) => `\`${c.fileA}\` ↔ \`${c.fileB}\` (${Math.round(c.confidenceScore * 100)}%)`)
          .join(', ')}`,
      );
    }
  }

  lines.push('');
  return lines.join('\n');
}

function renderBusinessFlowsMarkdown(
  input: ContextPackInput,
  features: FeatureClusterSummary[],
  projectSpec: ProjectSpecPack,
  dbSchema: DbSchemaPack,
  shardedFeatureKeys: Set<string>,
  compiledAt: string,
): string {
  const shouldShard = shardedFeatureKeys.size > 0;
  const classification = input.technologyProfile?.classification;
  const businessCaps = input.technologyProfile?.businessCapabilities;
  const fmt = (items: string[], max = 4): string => {
    const unique = Array.from(new Set(items));
    if (unique.length === 0) return '-';
    const head = unique.slice(0, max).join(', ');
    return unique.length > max ? `${head} (+${unique.length - max})` : head;
  };

  const featureMatrixRows = features.map((feat) => {
    const primaryChain = feat.clusters[0]?.chainDisplay ?? '-';
    const canonicalShort =
      primaryChain.length > 68 ? `${primaryChain.slice(0, 65)}...` : primaryChain;
    const isShardedFeature = shardedFeatureKeys.has(feat.featureKey);
    const shardHint = isShardedFeature ? ` \`${feat.shardFileName}\`` : '';
    const epSample = feat.clusters
      .flatMap((c) => c.endpoints.map((e) => e.entryLabel))
      .slice(0, 3)
      .join(', ');
    const riskText =
      feat.hotspots.length > 0
        ? `Hotspot ${feat.hotspots[0]!.hotspotScore}`
        : feat.linkedTests[0]?.split('/').pop() ?? '-';

    return `| \`${feat.featureKey}\`${shardHint} | ${feat.keywords.slice(0, 4).join(', ')} | ${epSample || '-'} (${feat.flowsCount}) | ${fmt(feat.controllersOrUi, 2)} | ${fmt([...feat.services, ...feat.repos], 3)} | ${fmt(feat.tables, 3)} | ${canonicalShort} · ${riskText} |`;
  });

  const featureMatrixSection =
    featureMatrixRows.length > 0
      ? [
          '| Feature | Keywords / Aliases | Sample Entrypoints | Controller / UI | Service & Repo | DB Tables | Canonical Flow & Risk |',
          '| :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
          ...featureMatrixRows,
        ].join('\n')
      : '*(No feature routing entries indexed yet)*';

  const blueprintLines = buildNormalizedFlowBlueprint(input);

  const detailedFlowsSection =
    features.length > 0
      ? features
          .map((feat) => renderFeatureCardLines(feat, shardedFeatureKeys.has(feat.featureKey)).join('\n'))
          .join('\n\n')
      : '*(No business flows synthesized yet)*';

  const whereLines = formatScopedWhereToCreate(projectSpec);
  const exemplarLine =
    input.exemplars.length > 0
      ? input.exemplars
          .slice(0, 4)
          .map((ex) => `${ex.category}: \`${ex.filePath}\``)
          .join(' | ')
      : '-';
  const verifyLine =
    input.verificationProfiles.length > 0
      ? input.verificationProfiles
          .slice(0, 3)
          .map((vp) => {
            const cmds = Object.values(vp.commands).filter(Boolean).join(' && ');
            return `**${vp.moduleName}:** \`${cmds}\``;
          })
          .join(' | ')
      : '-';

  const inlineDbLines = dbSchema.tables.slice(0, 20).map((t) => {
    const cols = t.columns
      .slice(0, 10)
      .map((c) => `${c.name}:${c.type}${c.isPrimaryKey ? '[PK]' : ''}`)
      .join(', ');
    const fks = t.relations.map((r) => `${r.field}->${r.targetTable}`).join(', ');
    return `- \`${t.schemaName}.${t.tableName}\`: ${cols}${fks ? ` | FK: ${fks}` : ''}`;
  });

  const syncSection = input.latestSyncReport
    ? [
        '',
        '## 6. Recent Sync Changes',
        `- **Latest (${input.latestSyncReport.dominantIntent}):** ${input.latestSyncReport.headline}`,
        ...input.latestSyncReport.summaryLines.slice(0, 5).map((l) => `  - ${l}`),
      ]
    : [];

  return [
    `# ${input.projectName} — App 2 Task Routing & Business Flows`,
    '',
    `> Compiled by \`repo-brain\` at \`${compiledAt}\` (Zero-Token Static Analysis${
      shouldShard ? ` · Sharded mode (${shardedFeatureKeys.size} feature files in \`features/\`)` : ' · Self-contained 1-Read Playbook'
    })`,
    '',
    '## 1. App 2 Single-Read Rules & Task Execution Playbook',
    ...(classification
      ? [
          `- **Project Type:** ${classification.archetypeLabel} — ${classification.purposeSummary}`,
          `- **Primary Stack:** ${classification.primaryStack.join(', ')}`,
        ]
      : [`- **Overview:** ${input.architectureOverview}`]),
    ...(businessCaps
      ? [
          `- **What This Project Does:** ${businessCaps.headline}`,
          ...(businessCaps.capabilities.length > 0
            ? [
                '- **Business Capabilities (domain → actions):**',
                ...businessCaps.capabilities.slice(0, 8).map(
                  (cap) =>
                    `  - **${cap.label}** (${cap.apiCount} API · ${cap.uiCount} UI · ${cap.backgroundCount} job)${
                      cap.actions.length > 0 ? ` — ${cap.actions.slice(0, 4).join('; ')}` : ''
                    }${cap.tables.length > 0 ? ` · tables: ${cap.tables.slice(0, 3).join(', ')}` : ''}`,
                ),
              ]
            : []),
          ...(businessCaps.externalIntegrations.length > 0
            ? [`- **External Integrations:** ${businessCaps.externalIntegrations.join(', ')}`]
            : []),
        ]
      : []),
    `- **Indexed Scope:** ${input.filesCount} files · ${input.symbolsCount} symbols · ${input.businessFlows.length} flows · ${input.dbEntitiesCount} DB tables`,
    ...(dbSchema.nextMigrationSequence
      ? [`- **Next DB Migration Sequence:** \`${dbSchema.nextMigrationSequence}\``]
      : []),
    ...(whereLines.length > 0 ? ['- **Where to Create New Files:**', ...whereLines] : []),
    `- **Golden Exemplars:** ${exemplarLine}`,
    `- **Verify Commands:** ${verifyLine}`,
    ...(input.legacyIgnore.length > 0
      ? [`- **Do Not Touch / Copy (\`legacy_ignore\`):** ${input.legacyIgnore.slice(0, 8).map((p) => `\`${p}\``).join(', ')}`]
      : []),
    ...(projectSpec.architecturalGuardrails && projectSpec.architecturalGuardrails.length > 0
      ? [
          '- **Architectural Guardrails (Auto-Enforced):**',
          ...projectSpec.architecturalGuardrails.slice(0, 6).map(
            (g) => `  - Prefer **${g.preferredPattern}**; avoid copying **${g.avoidPattern}**`,
          ),
        ]
      : []),
    '',
    '**Task Execution Recipes (1-Pass Routing):**',
    '- **Fix UI Bug:** Match screen/keyword in Section 2 → inspect UI -> Hook -> API client chain → trace into BE Controller/Service if response/payload differs → run UI verification.',
    '- **Fix API / Logic Bug:** Match route/domain in Section 2 → open Handler `(Lstart-Lend)` & Canonical Flow → inspect Service/Repo & inline DB columns + Hotspots → run Linked Tests.',
    `- **Add Feature / API / UI:** Pick target dirs from **Where to Create** + copy **Golden Exemplar** → bump migration \`${dbSchema.nextMigrationSequence ?? 'next'}\` if changing schema → update Contracts/BE/UI → verify.`,
    '',
    '## 2. Feature & Resource Routing Matrix',
    featureMatrixSection,
    '',
    '## 3. Normalized Architecture Flow Blueprint',
    blueprintLines.join('\n'),
    '',
    `## 4. End-to-End Business Flow Chains${shouldShard ? ' (Canonical Summary + Shards)' : ''}`,
    detailedFlowsSection,
    ...(inlineDbLines.length > 0
      ? [
          '',
          '## 5. Inline Key Database Summary',
          ...inlineDbLines,
          ...(dbSchema.tables.length > 20
            ? [`- *(+${dbSchema.tables.length - 20} additional tables in \`DB_SCHEMA.json\`)*`]
            : []),
        ]
      : []),
    ...syncSection,
    '',
  ].join('\n');
}

function buildNormalizedFlowBlueprint(input: ContextPackInput): string[] {
  const apiFlows = input.businessFlows.filter((f) => f.name.startsWith('API Flow:'));
  const uiFlows = input.businessFlows.filter((f) => f.name.startsWith('UI Flow:'));
  const bgFlows = input.businessFlows.filter(
    (f) => f.name.startsWith('Background Flow:') || f.name.startsWith('Event Flow:'),
  );
  const lines: string[] = [];

  if (apiFlows.length > 0) {
    lines.push(
      `- **Backend API Flow Pattern (${apiFlows.length} endpoints):** \`route::<METHOD /path> -> Controller -> Service Interface / Impl -> Repository / Persistence -> db::<TABLE>\``,
    );
  }
  if (uiFlows.length > 0) {
    lines.push(
      `- **Frontend / UI Flow Pattern (${uiFlows.length} entrypoints):** \`Screen / Page -> Feature Component -> Hook / Store -> API Service (-> BE Controller)\``,
    );
  }
  if (bgFlows.length > 0) {
    lines.push(
      `- **Background / Event Pattern (${bgFlows.length} listeners/jobs):** \`CRON / EVENT -> Handler -> Domain Service -> Repository / Outbound Client\``,
    );
  }
  for (const pattern of input.directoryMap?.normalizedPatterns ?? []) {
    lines.push(`- **Module Pattern (\`${pattern.pattern}\`):** ${pattern.description}`);
  }
  if (lines.length === 0) {
    lines.push('- Standard modular chain across indexed source directories.');
  }
  return lines;
}

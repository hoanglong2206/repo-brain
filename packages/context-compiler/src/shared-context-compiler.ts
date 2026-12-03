import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DbSchemaPack, ProjectSpecPack } from '@repo-brain/contracts';
import type {
  BusinessFlow,
  CompileOutput,
  ContextPackInput,
  DirectoryMapNode,
  IContextCompiler,
} from '@repo-brain/core-domain';

const LEGACY_SHARED_FILES = [
  'PLAYBOOK.md',
  'CONVENTIONS.json',
  'GIT_RULES.json',
  'EXEMPLARS.json',
  'VERIFICATION.json',
  'LEARNED_RULES.md',
];

export class SharedContextCompiler implements IContextCompiler {
  async compile(input: ContextPackInput): Promise<CompileOutput> {
    const sharedDir = join(input.projectRoot, '.repo-brain', 'shared');
    await mkdir(sharedDir, { recursive: true });

    const compiledAt = new Date().toISOString();

    const businessFlowsMd = renderBusinessFlowsMarkdown(input, compiledAt);
    const projectSpec = buildProjectSpecPack(input, compiledAt);
    const dbSchema = buildDbSchemaPack(input, compiledAt);

    await Promise.all(
      LEGACY_SHARED_FILES.map((name) =>
        rm(join(sharedDir, name), { force: true }).catch(() => undefined),
      ),
    );

    const filesToWrite: Array<[string, string]> = [
      ['BUSINESS_FLOWS.md', businessFlowsMd],
      ['PROJECT_SPEC.json', JSON.stringify(projectSpec, null, 2) + '\n'],
      ['DB_SCHEMA.json', JSON.stringify(dbSchema, null, 2) + '\n'],
    ];

    const generatedFiles: string[] = [];
    for (const [fileName, content] of filesToWrite) {
      const targetPath = join(sharedDir, fileName);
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
  };
}

function inferWhereToCreateMap(directories: DirectoryMapNode[]): Record<string, string> {
  const pickFirst = (predicate: (dir: DirectoryMapNode) => boolean): string | undefined =>
    directories
      .filter((d) => d.path !== '.' && predicate(d))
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

function renderBusinessFlowsMarkdown(input: ContextPackInput, compiledAt: string): string {
  const classification = input.technologyProfile?.classification;
  const flowsByFeature = new Map<string, BusinessFlow[]>();
  for (const flow of input.businessFlows) {
    const featureKey = extractFeatureKey(flow);
    const group = flowsByFeature.get(featureKey) ?? [];
    group.push(flow);
    flowsByFeature.set(featureKey, group);
  }

  const featureMatrixRows = [...flowsByFeature.entries()].map(([feature, group]) => {
    const entryPoints = Array.from(
      new Set(group.map((f) => f.name.replace(/^(API Flow:|UI Flow:)\s*/i, ''))),
    )
      .slice(0, 5)
      .join(', ');

    const controllersOrUi: string[] = [];
    const services: string[] = [];
    const repos: string[] = [];
    const tables: string[] = [];

    for (const flow of group) {
      for (const node of flow.pathNodes) {
        if (node.startsWith('route::')) continue;
        if (node.startsWith('db::')) {
          tables.push(node.slice(4));
          continue;
        }
        const shortName = node.split('/').pop() ?? node;
        if (/(Controller|Route|Screen|Page|App\.tsx)/i.test(shortName)) {
          controllersOrUi.push(shortName);
        } else if (/(Repository|Repo|Dao|Prisma)/i.test(shortName)) {
          repos.push(shortName);
        } else {
          services.push(shortName);
        }
      }
    }

    const fmt = (items: string[], max = 4): string => {
      const unique = Array.from(new Set(items));
      if (unique.length === 0) return '-';
      const head = unique.slice(0, max).join(', ');
      return unique.length > max ? `${head} (+${unique.length - max})` : head;
    };

    return `| \`${feature}\` | ${entryPoints || '-'} | ${fmt(controllersOrUi, 3)} | ${fmt(services, 4)} | ${fmt(repos, 3)} | ${fmt(tables, 4)} |`;
  });

  const featureMatrixSection =
    featureMatrixRows.length > 0
      ? [
          '| Feature / Resource | Entrypoints (API / UI) | Controller / Screen | Service / Logic | Persistence / Repo | DB Tables |',
          '| :--- | :--- | :--- | :--- | :--- | :--- |',
          ...featureMatrixRows,
        ].join('\n')
      : '*(No feature routing entries indexed yet)*';

  const blueprintLines = buildNormalizedFlowBlueprint(input);

  const symbolsByFile = new Map<string, Array<{ kind: string; signature: string; exported: boolean }>>();
  for (const sym of input.symbols ?? []) {
    if (!sym.exported && sym.kind !== 'route') continue;
    const list = symbolsByFile.get(sym.filePath) ?? [];
    list.push({ kind: sym.kind, signature: sym.signature, exported: sym.exported });
    symbolsByFile.set(sym.filePath, list);
  }

  const detailedFlowsSection =
    [...flowsByFeature.entries()].length > 0
      ? [...flowsByFeature.entries()]
          .map(([feature, group]) => {
            const items = group
              .map(
                (flow) =>
                  `- **${flow.name}**\n  - Path: \`${flow.pathNodes.join(' -> ')}\``,
              )
              .join('\n');

            const featureFiles = Array.from(
              new Set(
                group.flatMap((f) =>
                  f.pathNodes.filter((n) => !n.startsWith('route::') && !n.startsWith('db::')),
                ),
              ),
            );
            const sigLines: string[] = [];
            for (const fp of featureFiles) {
              for (const sym of symbolsByFile.get(fp) ?? []) {
                if (sigLines.length >= 10) break;
                const shortFile = fp.split('/').pop() ?? fp;
                sigLines.push(`  - \`${shortFile}\` [${sym.kind}]: \`${sym.signature}\``);
              }
            }

            const sigBlock =
              sigLines.length > 0
                ? `\n- **Key Public Signatures & Guards:**\n${sigLines.join('\n')}`
                : '';

            return `### Feature: \`${feature}\` (${group.length} flows)\n${items}${sigBlock}`;
          })
          .join('\n\n')
      : '*(No business flows synthesized yet)*';

  return [
    `# ${input.projectName} — App 2 Task Routing & Business Flows`,
    '',
    `> Compiled by \`repo-brain\` at \`${compiledAt}\` (Zero-Token Static Analysis)`,
    '',
    '## 1. App 2 Task Planning Workflow',
    '1. Match the incoming user task against the **Feature Routing Matrix** below to locate affected entrypoints, services, and DB tables.',
    '2. Read `PROJECT_SPEC.json` for `whereToCreate` target directories, naming/logging/migration conventions, and Git rules.',
    '3. Read `DB_SCHEMA.json` for exact column types, PKs, outgoing FKs, and incoming `referencedBy` dependents.',
    '',
    ...(classification
      ? [
          `- **Project Type:** ${classification.archetypeLabel}`,
          `- **Purpose:** ${classification.purposeSummary}`,
          `- **Primary Stack:** ${classification.primaryStack.join(', ')}`,
        ]
      : [input.architectureOverview]),
    `- **Indexed Scope:** ${input.filesCount} files · ${input.symbolsCount} symbols · ${input.businessFlows.length} flows · ${input.dbEntitiesCount} DB tables`,
    '',
    '## 2. Feature & Resource Routing Matrix',
    featureMatrixSection,
    '',
    '## 3. Normalized Architecture Flow Blueprint',
    blueprintLines.join('\n'),
    '',
    '## 4. End-to-End Business Flow Chains',
    detailedFlowsSection,
    '',
  ].join('\n');
}

const ROUTE_NOISE_SEGMENTS = new Set([
  'api',
  'v1',
  'v2',
  'v3',
  'corp',
  'mobile',
  'web',
  'admin',
  'public',
  'internal',
  'external',
]);

function extractFeatureKey(flow: BusinessFlow): string {
  const routeMatch = /^(?:API Flow:\s*)?(?:GET|POST|PUT|DELETE|PATCH|REQUEST)\s+([^\s]+)/i.exec(
    flow.name,
  );
  if (routeMatch?.[1]) {
    const segments = routeMatch[1]
      .split('/')
      .map((s) => s.trim())
      .filter((s) => Boolean(s) && !s.startsWith('{') && !s.startsWith(':'));
    const meaningful = segments.find((s) => !ROUTE_NOISE_SEGMENTS.has(s.toLowerCase()));
    if (meaningful) return meaningful.toLowerCase();
  }

  if (flow.name.startsWith('UI Flow:')) {
    const raw = flow.name.replace(/^UI Flow:\s*/i, '').trim();
    return raw.replace(/(Screen|Page|Modal|Dialog)$/i, '').toLowerCase() || flow.domain;
  }

  return flow.domain || 'core';
}

function buildNormalizedFlowBlueprint(input: ContextPackInput): string[] {
  const apiFlows = input.businessFlows.filter((f) => f.name.startsWith('API Flow:'));
  const uiFlows = input.businessFlows.filter((f) => f.name.startsWith('UI Flow:'));
  const lines: string[] = [];

  if (apiFlows.length > 0) {
    lines.push(
      `- **Backend API Flow Pattern (${apiFlows.length} endpoints):** \`route::<METHOD /path> -> Controller -> Service Interface / Impl -> Repository / Persistence -> db::<TABLE>\``,
    );
  }
  if (uiFlows.length > 0) {
    lines.push(
      `- **Frontend / UI Flow Pattern (${uiFlows.length} entrypoints):** \`Screen / Page -> Feature Component -> Hook / Store -> API Service\``,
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

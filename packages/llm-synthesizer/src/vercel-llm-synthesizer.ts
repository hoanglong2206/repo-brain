import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { generateObject } from 'ai';
import { z } from 'zod';
import type {
  BusinessFlow,
  CodeEdge,
  DbEntity,
  EdgeType,
  ExemplarItem,
  FileNode,
  ILlmSynthesizer,
  LlmSynthesisInput,
  LlmSynthesisResult,
  SymbolNode,
} from '@repo-brain/core-domain';

const LlmFlowOutputSchema = z.object({
  architectureSummary: z.string(),
  domainGlossary: z.record(z.string(), z.string()),
  flows: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      domain: z.string(),
      entryPointId: z.string().nullable(),
      pathNodes: z.array(z.string()),
      summary: z.string(),
    }),
  ),
  exemplars: z.array(
    z.object({
      category: z.string(),
      title: z.string(),
      filePath: z.string(),
      reason: z.string(),
      symbols: z.array(z.string()),
    }),
  ),
});

export type LlmStructuredPayload = z.infer<typeof LlmFlowOutputSchema>;

export interface LlmSynthesizerConfig {
  provider?: 'openai' | 'anthropic' | 'google';
  model?: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  cacheDirName?: string;
  /** Optional structured object generator hook for tests without network access. */
  generateStructuredObject?: (params: {
    mode: 'ollama-local' | 'cloud';
    prompt: string;
  }) => Promise<LlmStructuredPayload>;
}

interface CacheEntry {
  hash: string;
  createdAt: string;
  result: Omit<LlmSynthesisResult, 'cacheHit' | 'llmInvoked'>;
}

export class VercelLlmSynthesizer implements ILlmSynthesizer {
  constructor(private readonly config: LlmSynthesizerConfig = {}) {}

  async synthesize(input: LlmSynthesisInput): Promise<LlmSynthesisResult> {
    const signatureDigest = computeSignatureDigest(input);
    const cacheFile = join(input.projectRoot, '.repo-brain', 'local', 'llm-cache.json');
    const cacheMap = readCache(cacheFile);

    const cached = cacheMap[signatureDigest];
    if (cached) {
      return {
        ...cached.result,
        cacheHit: true,
        llmInvoked: false,
      };
    }

    if (input.mode === 'deterministic-only') {
      const deterministic = synthesizeDeterministic(input);
      writeCache(cacheFile, {
        ...cacheMap,
        [signatureDigest]: {
          hash: signatureDigest,
          createdAt: new Date().toISOString(),
          result: deterministic,
        },
      });
      return {
        ...deterministic,
        cacheHit: false,
        llmInvoked: false,
      };
    }

    const compressedPrompt = buildCompressedPrompt(input);
    let object: LlmStructuredPayload;
    if (this.config.generateStructuredObject) {
      object = await this.config.generateStructuredObject({
        mode: input.mode,
        prompt: compressedPrompt,
      });
    } else {
      const model = resolveLanguageModel(input.mode, this.config);
      const generated = await generateObject({
        model,
        schema: LlmFlowOutputSchema,
        prompt: compressedPrompt,
        temperature: 0.1,
      });
      object = generated.object;
    }

    const synthesized: Omit<LlmSynthesisResult, 'cacheHit' | 'llmInvoked'> = {
      architectureSummary: object.architectureSummary,
      domainGlossary: object.domainGlossary,
      flows: object.flows.map((f) => ({ ...f, verified: false })),
      exemplars: object.exemplars,
    };

    writeCache(cacheFile, {
      ...cacheMap,
      [signatureDigest]: {
        hash: signatureDigest,
        createdAt: new Date().toISOString(),
        result: synthesized,
      },
    });

    return {
      ...synthesized,
      cacheHit: false,
      llmInvoked: true,
    };
  }
}

function resolveLanguageModel(mode: 'ollama-local' | 'cloud', config: LlmSynthesizerConfig) {
  if (mode === 'ollama-local') {
    const baseUrl = (
      config.ollamaBaseUrl ??
      process.env.OLLAMA_BASE_URL ??
      'http://127.0.0.1:11434'
    ).replace(/\/+$/, '');
    const ollama = createOpenAI({
      baseURL: `${baseUrl}/v1`,
      apiKey: 'ollama',
    });
    return ollama.chat(config.ollamaModel ?? process.env.OLLAMA_MODEL ?? 'qwen2.5-coder:14b');
  }

  const provider =
    config.provider ??
    (process.env.LLM_PROVIDER as 'openai' | 'anthropic' | 'google' | undefined) ??
    'openai';
  const modelName = config.model ?? process.env.LLM_MODEL;

  if (provider === 'anthropic') {
    const anthropic = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    return anthropic(modelName ?? 'claude-3-5-sonnet-latest');
  }

  if (provider === 'google') {
    const google = createGoogleGenerativeAI({
      apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    });
    return google(modelName ?? 'gemini-2.0-flash');
  }

  const openai = createOpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return openai(modelName ?? 'gpt-4o-mini');
}

export function computeSignatureDigest(input: LlmSynthesisInput): string {
  const payload = JSON.stringify({
    mode: input.mode,
    scopedFilePaths: input.scopedFilePaths ? [...input.scopedFilePaths].sort() : [],
    files: input.files.filter((f) => !f.isLegacy).map((f) => [f.path, f.contentHash, f.isLegacy]),
    symbols: input.symbols
      .filter((s) => s.exported || s.kind === 'route')
      .map((s) => [s.id, s.signature]),
    db: input.dbEntities.map((d) => [d.tableName, d.columns.map((c) => c.name)]),
  });
  return createHash('sha256').update(payload).digest('hex');
}

export function buildCompressedPrompt(input: LlmSynthesisInput): string {
  const activeFiles = input.files.filter((f) => !f.isLegacy);
  const activeFileSet = new Set(activeFiles.map((f) => f.path));
  const symbolLines = input.symbols
    .filter((s) => activeFileSet.has(s.filePath) && (s.exported || s.kind === 'route'))
    .slice(0, 180)
    .map((s) => `${s.filePath} :: [${s.kind}] ${s.signature}`)
    .join('\n');
  const edgeLines = input.edges
    .slice(0, 200)
    .map((e) => `${e.sourceId} --(${e.edgeType})--> ${e.targetId}`)
    .join('\n');
  const dbLines = input.dbEntities
    .map((d) => `${d.tableName}(${d.columns.map((c) => c.name).join(', ')})`)
    .join('\n');

  const scopeHeader =
    input.scopedFilePaths && input.scopedFilePaths.length > 0
      ? `Selective synthesis scope: ${input.scopedFilePaths.join(', ')}`
      : null;

  return [
    'You are a Principal Software Architect analyzing compressed codebase signatures.',
    `Active files: ${activeFiles.length}, DB entities: ${input.dbEntities.length}`,
    ...(scopeHeader ? [scopeHeader] : []),
    '',
    '### Exported Symbols & Routes',
    symbolLines || '(none)',
    '',
    '### Graph Edges',
    edgeLines || '(none)',
    '',
    '### DB Schema',
    dbLines || '(none)',
    '',
    'Synthesize concise architectureSummary, domainGlossary, end-to-end business flows (UI/Route -> Service -> DB), and 1-2 clean Golden Exemplars per category.',
  ].join('\n');
}

export function synthesizeDeterministic(
  input: LlmSynthesisInput,
): Omit<LlmSynthesisResult, 'cacheHit' | 'llmInvoked'> {
  const activeFiles = input.files.filter((f) => !f.isLegacy);
  const activeFileMap = new Map(activeFiles.map((f) => [f.path, f]));
  const filesByRole = new Map<string, FileNode[]>();
  for (const file of activeFiles) {
    const group = filesByRole.get(file.roleTag) ?? [];
    group.push(file);
    filesByRole.set(file.roleTag, group);
  }

  const symbolsByFile = new Map<string, SymbolNode[]>();
  for (const sym of input.symbols) {
    const list = symbolsByFile.get(sym.filePath) ?? [];
    list.push(sym);
    symbolsByFile.set(sym.filePath, list);
  }

  const adjacency = buildFileAdjacency(input.edges, activeFileMap, input.dbEntities);
  const flows: BusinessFlow[] = [];
  const seenFlowIds = new Set<string>();
  const pushFlow = (flow: BusinessFlow): void => {
    if (seenFlowIds.has(flow.id)) return;
    seenFlowIds.add(flow.id);
    flows.push(flow);
  };

  // 1. Trace real call/import/implementation/DB paths starting from ALL Backend API, Cron & Event Entrypoints (excluding legacy_ignore files)
  const routeSymbols = input.symbols.filter(
    (s) => s.kind === 'route' && activeFileMap.has(s.filePath),
  );
  for (const routeSym of routeSymbols) {
    const domain = inferDomainFromPath(routeSym.filePath);
    const traced = traceDirectedFlowChain(routeSym.filePath, adjacency, activeFileMap, 6, 12);
    const bodyNodes =
      traced.length > 1
        ? traced
        : buildFallbackDomainChain(routeSym.filePath, routeSym.name, domain, activeFiles, input.edges);
    const routeNode = `route::${routeSym.name}`;
    const pathNodes = bodyNodes[0] === routeNode ? bodyNodes : [routeNode, ...bodyNodes];

    const flowPrefix = routeSym.name.startsWith('CRON ')
      ? 'Background Flow'
      : routeSym.name.startsWith('EVENT ')
        ? 'Event Flow'
        : 'API Flow';

    pushFlow({
      id: `flow_${slugify(`${routeSym.name}_${routeSym.filePath}`)}`,
      name: `${flowPrefix}: ${routeSym.name}`,
      domain,
      entryPointId: routeSym.id,
      pathNodes,
      summary: `${routeSym.name} -> ${bodyNodes.join(' -> ')}`,
      verified: false,
    });
  }

  // 2. Trace real UI component/screen -> hook -> API client -> BE controller -> service -> DB chains
  const uiEntryFiles = selectUiEntryFiles(activeFiles, symbolsByFile);
  for (const entryFile of uiEntryFiles.slice(0, 60)) {
    const traced = traceDirectedFlowChain(entryFile.path, adjacency, activeFileMap, 7, 14);
    if (traced.length < 2 && routeSymbols.length > 0) continue;

    const domain = inferDomainFromPath(entryFile.path);
    const entrySyms = symbolsByFile.get(entryFile.path) ?? [];
    const preferredEntrySym =
      entrySyms.find((s) => s.kind === 'component' && s.exported && !s.name.endsWith('Props')) ??
      entrySyms.find(
        (s) =>
          s.exported &&
          s.kind !== 'interface' &&
          s.kind !== 'type' &&
          !s.name.endsWith('Props'),
      );
    const entryName = preferredEntrySym?.name ?? fileBaseLabel(entryFile.path);
    pushFlow({
      id: `flow_ui_${slugify(entryFile.path)}`,
      name: `UI Flow: ${entryName}`,
      domain,
      entryPointId: preferredEntrySym?.id ?? entrySyms[0]?.id ?? null,
      pathNodes: traced,
      summary: `UI entrypoint ${traced.join(' -> ')}`,
      verified: false,
    });
  }

  // 3. Fallback when repo has neither HTTP routes nor recognized UI screens
  if (flows.length === 0) {
    const domainGroups = new Map<string, FileNode[]>();
    for (const file of activeFiles) {
      if (file.roleTag === 'test') continue;
      const domain = inferDomainFromPath(file.path);
      const list = domainGroups.get(domain) ?? [];
      list.push(file);
      domainGroups.set(domain, list);
    }

    for (const [domain, files] of [...domainGroups.entries()].slice(0, 8)) {
      const sorted = [...files].sort((a, b) => rolePriority(a.roleTag) - rolePriority(b.roleTag));
      const rootFile = sorted[0];
      if (!rootFile) continue;
      const traced = traceDirectedFlowChain(rootFile.path, adjacency, activeFileMap, 3, 5);
      const nodes = traced.length > 1 ? traced : sorted.slice(0, 5).map((f) => f.path);
      const firstSym = symbolsByFile.get(nodes[0]!)?.[0];
      pushFlow({
        id: `flow_${slugify(domain)}`,
        name: `${capitalize(domain)} Domain Flow`,
        domain,
        entryPointId: firstSym?.id ?? null,
        pathNodes: nodes,
        summary: `Module flow across ${nodes.length} active nodes in domain "${domain}".`,
        verified: false,
      });
    }
  }

  const exemplars: ExemplarItem[] = [];
  const exemplarRoles: Array<{ role: string; category: string; title: string }> = [
    { role: 'controller', category: 'api-endpoint', title: 'Controller / API Route Exemplar' },
    { role: 'service', category: 'domain-service', title: 'Service / Use-Case Exemplar' },
    { role: 'persistence', category: 'persistence-repository', title: 'Persistence / DB Exemplar' },
    { role: 'ui', category: 'ui-component', title: 'UI Feature Component Exemplar' },
    { role: 'test', category: 'unit-test', title: 'Unit / Integration Test Exemplar' },
  ];

  const incomingCountByFile = new Map<string, number>();
  for (const edge of input.edges) {
    if (edge.edgeType !== 'IMPORTS' && edge.edgeType !== 'CALLS' && edge.edgeType !== 'IMPLEMENTS') {
      continue;
    }
    const srcFile = edge.sourceId.split('::')[0];
    const dstFile = edge.targetId.split('::')[0];
    if (dstFile && srcFile && srcFile !== dstFile && !dstFile.startsWith('db') && !dstFile.startsWith('route')) {
      incomingCountByFile.set(dstFile, (incomingCountByFile.get(dstFile) ?? 0) + 1);
    }
  }

  for (const spec of exemplarRoles) {
    const rawCandidates = filesByRole.get(spec.role) ?? [];
    const referencedCandidates =
      spec.role === 'controller' || spec.role === 'test'
        ? rawCandidates
        : rawCandidates.filter((f) => (incomingCountByFile.get(f.path) ?? 0) > 0);
    const pool = referencedCandidates.length > 0 ? referencedCandidates : rawCandidates;
    const candidates = pool.slice().sort((a, b) => a.hotspotScore - b.hotspotScore);
    const chosen = candidates[0];
    if (!chosen) continue;

    const syms = (symbolsByFile.get(chosen.path) ?? [])
      .filter((s) => s.exported)
      .slice(0, 5)
      .map((s) => s.name);

    exemplars.push({
      category: spec.category,
      title: spec.title,
      filePath: chosen.path,
      reason: `Lowest bug-fix hotspot score (${chosen.hotspotScore}) among active ${spec.role} modules.`,
      symbols: syms,
    });
  }

  const domainGlossary: Record<string, string> = {};
  for (const entity of input.dbEntities) {
    domainGlossary[entity.tableName] =
      `Database entity (${entity.schemaName}) with ${entity.columns.length} columns.`;
  }

  const roleSummary = [...filesByRole.entries()]
    .map(([role, list]) => `${role}: ${list.length}`)
    .join(', ');

  return {
    architectureSummary: `Analyzed ${activeFiles.length} active files (${input.symbols.length} symbols, ${input.edges.length} cross-module edges, ${input.dbEntities.length} DB entities). Traced ${flows.length} business flow(s) across layers (${roleSummary || 'general'}).`,
    domainGlossary,
    flows,
    exemplars,
  };
}

interface DirectedTarget {
  nodeId: string;
  edgeType: EdgeType;
}

const EDGE_TYPE_PRIORITY: Record<EdgeType, number> = {
  CALLS: 0,
  USES_TABLE: 1,
  IMPLEMENTS: 2,
  IMPORTS: 3,
  EXPOSES_ROUTE: 4,
};

const NON_FLOW_ROLES = new Set(['constant', 'dto', 'config', 'test']);

function isExcludedFlowFile(file: FileNode | undefined): boolean {
  if (!file) return false;
  if (NON_FLOW_ROLES.has(file.roleTag)) return true;
  const lower = file.path.toLowerCase();
  return (
    lower.includes('/constant/') ||
    lower.includes('/constants/') ||
    lower.includes('/enum/') ||
    lower.includes('/dto/') ||
    lower.includes('/config/') ||
    lower.includes('.test.') ||
    lower.includes('.spec.')
  );
}

function buildFileAdjacency(
  edges: CodeEdge[],
  activeFileMap: Map<string, FileNode>,
  dbEntities: DbEntity[],
): Map<string, DirectedTarget[]> {
  const adjacency = new Map<string, Map<string, EdgeType>>();
  const mappedSymbolToDbNode = new Map<string, string>();
  for (const entity of dbEntities) {
    if (entity.mappedSymbolId) {
      mappedSymbolToDbNode.set(entity.mappedSymbolId, `db::${entity.tableName}`);
    }
    mappedSymbolToDbNode.set(`db::${entity.tableName}`.toLowerCase(), `db::${entity.tableName}`);
  }

  const addLink = (fromFile: string, toNode: string, edgeType: EdgeType): void => {
    let targets = adjacency.get(fromFile);
    if (!targets) {
      targets = new Map();
      adjacency.set(fromFile, targets);
    }
    const prevType = targets.get(toNode);
    if (!prevType || EDGE_TYPE_PRIORITY[edgeType] < EDGE_TYPE_PRIORITY[prevType]) {
      targets.set(toNode, edgeType);
    }
  };

  for (const edge of edges) {
    const sourceFile = extractFilePath(edge.sourceId);
    if (!sourceFile || !activeFileMap.has(sourceFile)) continue;

    if (edge.targetId.startsWith('db::')) {
      addLink(sourceFile, edge.targetId, edge.edgeType);
      continue;
    }

    const mappedDb = mappedSymbolToDbNode.get(edge.targetId);
    if (edge.edgeType === 'USES_TABLE' || mappedDb) {
      const dbTarget =
        mappedDb ??
        (edge.targetId.includes('::')
          ? `db::${edge.targetId.split('::').pop()}`
          : `db::${edge.targetId}`);
      addLink(sourceFile, dbTarget, 'USES_TABLE');
      continue;
    }

    const targetFile = extractFilePath(edge.targetId);
    if (!targetFile || targetFile === sourceFile || !activeFileMap.has(targetFile)) continue;
    if (isExcludedFlowFile(activeFileMap.get(targetFile))) continue;

    addLink(sourceFile, targetFile, edge.edgeType);

    // Reverse IMPLEMENTS link so an interface node seamlessly flows into its ServiceImpl/Adapter
    if (edge.edgeType === 'IMPLEMENTS') {
      addLink(targetFile, sourceFile, 'IMPLEMENTS');
    }
  }

  const sortedMap = new Map<string, DirectedTarget[]>();
  for (const [sourceFile, targetMap] of adjacency) {
    const items = [...targetMap.entries()]
      .map(([nodeId, edgeType]) => ({ nodeId, edgeType }))
      .sort((a, b) => EDGE_TYPE_PRIORITY[a.edgeType] - EDGE_TYPE_PRIORITY[b.edgeType]);
    sortedMap.set(sourceFile, items);
  }
  return sortedMap;
}

function traceDirectedFlowChain(
  startFile: string,
  adjacency: Map<string, DirectedTarget[]>,
  activeFileMap: Map<string, FileNode>,
  maxDepth: number,
  maxNodes: number,
): string[] {
  const ordered: Array<{ node: string; depth: number }> = [{ node: startFile, depth: 0 }];
  const visited = new Set<string>([startFile]);
  const dbNodes: string[] = [];
  const queue: Array<{ node: string; depth: number }> = [{ node: startFile, depth: 0 }];

  while (queue.length > 0 && ordered.length + dbNodes.length < maxNodes) {
    const current = queue.shift();
    if (!current || current.depth >= maxDepth) continue;

    const neighbors = adjacency.get(current.node) ?? [];
    for (const neighbor of neighbors) {
      if (visited.has(neighbor.nodeId)) continue;
      visited.add(neighbor.nodeId);

      if (neighbor.nodeId.startsWith('db::')) {
        if (!dbNodes.includes(neighbor.nodeId)) dbNodes.push(neighbor.nodeId);
        continue;
      }

      if (ordered.length + dbNodes.length >= maxNodes) break;
      const nextDepth = current.depth + 1;
      ordered.push({ node: neighbor.nodeId, depth: nextDepth });
      queue.push({ node: neighbor.nodeId, depth: nextDepth });
    }
  }

  // Preserve causal hop depth first, breaking ties within equal depth by architectural role
  const fileOrder = ordered
    .slice()
    .sort((a, b) => {
      if (a.depth !== b.depth) return a.depth - b.depth;
      const roleA = activeFileMap.get(a.node)?.roleTag ?? 'module';
      const roleB = activeFileMap.get(b.node)?.roleTag ?? 'module';
      return rolePriority(roleA) - rolePriority(roleB);
    })
    .map((entry) => entry.node);

  return [...fileOrder, ...dbNodes].slice(0, maxNodes);
}

function buildFallbackDomainChain(
  routeFile: string,
  routeName: string,
  domain: string,
  activeFiles: FileNode[],
  edges: CodeEdge[],
): string[] {
  const baseSlug = fileBaseLabel(routeFile)
    .replace(/(Controller|Route|Routes|Handler)$/i, '')
    .toLowerCase();
  const routeSegment = (routeName.split(/\s+/)[1] ?? '')
    .split('/')
    .filter((s) => s && !s.startsWith(':') && !s.startsWith('{') && !/^v\d+$|^api$/i.test(s))
    .pop()
    ?.replace(/-/g, '')
    .toLowerCase();

  const matchesSlug = (filePath: string): boolean => {
    const compact = filePath.toLowerCase().replace(/[-_]/g, '');
    return (
      (baseSlug.length >= 3 && compact.includes(baseSlug)) ||
      (Boolean(routeSegment) && routeSegment!.length >= 3 && compact.includes(routeSegment!)) ||
      filePath.includes(domain)
    );
  };

  const relatedServices = activeFiles
    .filter((f) => f.roleTag === 'service' && matchesSlug(f.path))
    .slice(0, 2)
    .map((f) => f.path);
  const relatedPersistence = activeFiles
    .filter((f) => f.roleTag === 'persistence' && matchesSlug(f.path))
    .slice(0, 2)
    .map((f) => f.path);

  const dbTargets = edges
    .filter(
      (e) =>
        e.edgeType === 'USES_TABLE' &&
        e.targetId.startsWith('db::') &&
        relatedPersistence.some((p) => e.sourceId.startsWith(`${p}::`)),
    )
    .slice(0, 2)
    .map((e) => e.targetId);

  return Array.from(new Set([routeFile, ...relatedServices, ...relatedPersistence, ...dbTargets]));
}

function selectUiEntryFiles(
  activeFiles: FileNode[],
  symbolsByFile: Map<string, SymbolNode[]>,
): FileNode[] {
  const isEntryCandidate = (file: FileNode): boolean => {
    if (file.roleTag === 'test') return false;
    const lower = file.path.toLowerCase();
    if (
      lower.includes('/screens/') ||
      lower.includes('/pages/') ||
      lower.endsWith('/app.tsx') ||
      lower === 'src/app.tsx'
    ) {
      return true;
    }
    if (file.roleTag === 'ui') {
      const syms = symbolsByFile.get(file.path) ?? [];
      return syms.some((s) => s.kind === 'component' && s.exported);
    }
    return false;
  };

  return activeFiles
    .filter(isEntryCandidate)
    .sort((a, b) => {
      const score = (p: string) =>
        /screens|pages|app\.tsx/i.test(p) ? 0 : /features/i.test(p) ? 1 : 2;
      return score(a.path) - score(b.path) || a.path.localeCompare(b.path);
    });
}

function extractFilePath(nodeId: string): string | null {
  if (nodeId.startsWith('db::') || nodeId.startsWith('route::')) return null;
  const sepIndex = nodeId.indexOf('::');
  return (sepIndex >= 0 ? nodeId.slice(0, sepIndex) : nodeId).replace(/\\/g, '/');
}

function fileBaseLabel(filePath: string): string {
  const clean = filePath.split('/').pop() ?? filePath;
  return clean.replace(/\.[^.]+$/, '');
}

function readCache(cacheFile: string): Record<string, CacheEntry> {
  try {
    const raw = readFileSync(cacheFile, 'utf8');
    return JSON.parse(raw) as Record<string, CacheEntry>;
  } catch {
    return {};
  }
}

function writeCache(cacheFile: string, cache: Record<string, CacheEntry>): void {
  try {
    mkdirSync(join(cacheFile, '..'), { recursive: true });
    writeFileSync(cacheFile, JSON.stringify(cache, null, 2), 'utf8');
  } catch {
    // Non-fatal if cache cannot be written on read-only paths
  }
}

function inferDomainFromPath(filePath: string): string {
  const parts = filePath.split('/').filter(Boolean);
  const srcIndex = parts.indexOf('src');
  if (srcIndex >= 0 && parts[srcIndex + 1]) {
    return parts[srcIndex + 1]!;
  }
  return parts[1] ?? parts[0] ?? 'core';
}

function rolePriority(role: string): number {
  const order = ['ui', 'controller', 'service', 'persistence', 'db-schema', 'module', 'test'];
  const idx = order.indexOf(role);
  return idx >= 0 ? idx : order.length;
}

function slugify(value: string): string {
  const cleaned =
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'default';
  if (cleaned.length <= 48) return cleaned;
  const shortHash = createHash('sha1').update(value).digest('hex').slice(0, 8);
  return `${cleaned.slice(0, 39)}_${shortHash}`;
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

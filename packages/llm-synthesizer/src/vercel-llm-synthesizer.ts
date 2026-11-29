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

  const flows: BusinessFlow[] = [];
  const routeSymbols = input.symbols.filter((s) => s.kind === 'route');

  if (routeSymbols.length > 0) {
    for (const routeSym of routeSymbols.slice(0, 12)) {
      const domain = inferDomainFromPath(routeSym.filePath);
      const relatedServices = activeFiles
        .filter((f) => f.roleTag === 'service' && (f.path.includes(domain) || flows.length < 4))
        .slice(0, 2)
        .map((f) => f.path);
      const relatedPersistence = activeFiles
        .filter((f) => f.roleTag === 'persistence')
        .slice(0, 2)
        .map((f) => f.path);

      const pathNodes = Array.from(
        new Set([routeSym.filePath, ...relatedServices, ...relatedPersistence]),
      );

      flows.push({
        id: `flow_${slugify(routeSym.name)}`,
        name: `API Flow: ${routeSym.name}`,
        domain,
        entryPointId: routeSym.id,
        pathNodes,
        summary: `Entry route ${routeSym.name} in ${routeSym.filePath} routed across ${pathNodes.length} module(s).`,
        verified: false,
      });
    }
  } else {
    // Fallback deterministic flow grouped by top-level directories/domains
    const domainGroups = new Map<string, FileNode[]>();
    for (const file of activeFiles) {
      const domain = inferDomainFromPath(file.path);
      const list = domainGroups.get(domain) ?? [];
      list.push(file);
      domainGroups.set(domain, list);
    }

    for (const [domain, files] of [...domainGroups.entries()].slice(0, 8)) {
      const sorted = [...files].sort((a, b) => rolePriority(a.roleTag) - rolePriority(b.roleTag));
      const nodes = sorted.slice(0, 5).map((f) => f.path);
      if (nodes.length === 0) continue;
      const firstSym = symbolsByFile.get(nodes[0]!)?.[0];
      flows.push({
        id: `flow_${slugify(domain)}`,
        name: `${capitalize(domain)} Domain Flow`,
        domain,
        entryPointId: firstSym?.id ?? null,
        pathNodes: nodes,
        summary: `Deterministic module chain across ${nodes.length} active files in domain "${domain}".`,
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

  for (const spec of exemplarRoles) {
    const candidates = (filesByRole.get(spec.role) ?? [])
      .slice()
      .sort((a, b) => a.hotspotScore - b.hotspotScore);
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
    architectureSummary: `Analyzed ${activeFiles.length} active files (${input.symbols.length} symbols, ${input.edges.length} edges, ${input.dbEntities.length} DB entities). Layer distribution: ${roleSummary || 'general'}.`,
    domainGlossary,
    flows,
    exemplars,
  };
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
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'default'
  );
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

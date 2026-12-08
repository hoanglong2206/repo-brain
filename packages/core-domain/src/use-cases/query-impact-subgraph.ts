import type { CodeEdge, DbEntity, FileNode, SymbolNode } from '../entities/graph.js';
import type { CoChangeSuggestion, ImpactHotspotWarning } from '../entities/knowledge.js';
import { domainError, err, ok, type Result } from '../entities/result.js';
import type { IGraphRepository } from '../ports/graph-repository.js';

export const DEFAULT_MAX_TOKENS = 6000;
export const DEFAULT_BFS_DEPTH = 2;
export const CO_CHANGE_MIN_CONFIDENCE = 0.6;
export const HOTSPOT_WARNING_THRESHOLD = 0.4;

const ROLE_PRIORITY_WEIGHTS: Record<string, number> = {
  controller: 18,
  service: 16,
  persistence: 15,
  'db-schema': 15,
  ui: 10,
  module: 8,
  test: 2,
};

const QUERY_STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'in',
  'into',
  'is',
  'it',
  'of',
  'on',
  'or',
  'that',
  'the',
  'this',
  'to',
  'with',
  'when',
  'where',
  'add',
  'bug',
  'change',
  'check',
  'create',
  'delete',
  'edit',
  'feature',
  'fix',
  'implement',
  'modify',
  'refactor',
  'remove',
  'task',
  'update',
  'va',
  'cho',
  'cua',
  'trong',
  'khi',
  'tu',
  'den',
  'voi',
  'them',
  'sua',
  'xoa',
  'cap',
  'nhat',
  'tinh',
  'nang',
  'kiem',
  'tra',
  'luong',
  'man',
]);

/**
 * Extract normalized semantic keywords from a Task description or Query string,
 * splitting camelCase/PascalCase/snake_case/kebab-case/path tokens and filtering stopwords.
 */
export function extractQueryKeywords(query: string): string[] {
  const expanded = query
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase();

  const rawTokens = expanded.match(/[a-z0-9]{2,}/g) ?? [];
  const seen = new Set<string>();
  const keywords: string[] = [];

  for (const token of rawTokens) {
    if (QUERY_STOPWORDS.has(token)) continue;
    if (!seen.has(token)) {
      seen.add(token);
      keywords.push(token);
    }
  }

  // Fallback to raw alphanumeric tokens if all words were filtered as stopwords
  if (keywords.length === 0) {
    for (const token of query.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []) {
      if (!seen.has(token)) {
        seen.add(token);
        keywords.push(token);
      }
    }
  }

  return keywords.slice(0, 12);
}

function tokenizeIdentifier(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .match(/[a-z0-9]{2,}/g) ?? [];
}

function countKeywordHits(text: string, keywords: string[]): number {
  if (keywords.length === 0) return 0;
  const tokens = new Set(tokenizeIdentifier(text));
  const lower = text.toLowerCase();
  let hits = 0;
  for (const kw of keywords) {
    if (tokens.has(kw) || (kw.length >= 3 && lower.includes(kw))) {
      hits += 1;
    }
  }
  return hits;
}

export interface RankImpactSymbolsInput {
  symbols: SymbolNode[];
  query: string;
  keywords?: string[];
  entryFiles: string[];
  ftsOrderedIds: string[];
  symbolDistances?: Record<string, number>;
  edges: CodeEdge[];
  fileMetaMap: Map<string, FileNode>;
  coChangeSuggestions: CoChangeSuggestion[];
}

/** Rank symbols using hybrid FTS5 BM25 order, task keyword matches, hop distance, co-change weight, and architectural role. */
export function rankImpactSymbols(params: RankImpactSymbolsInput): SymbolNode[] {
  const entryFileSet = new Set(params.entryFiles);
  const ftsRankIndex = new Map(params.ftsOrderedIds.map((id, idx) => [id, idx]));
  const ftsCount = Math.max(1, params.ftsOrderedIds.length);

  const seedSet = new Set<string>(params.ftsOrderedIds);
  for (const sym of params.symbols) {
    if (entryFileSet.has(sym.filePath)) {
      seedSet.add(sym.id);
    }
  }

  // Fallback 1-hop neighborhood detection when an adapter does not populate symbolDistances
  const oneHopNeighbors = new Set<string>();
  for (const edge of params.edges) {
    if (seedSet.has(edge.sourceId)) oneHopNeighbors.add(edge.targetId);
    if (seedSet.has(edge.targetId)) oneHopNeighbors.add(edge.sourceId);
  }

  const maxCoChangeByFile = new Map<string, number>();
  for (const suggestion of params.coChangeSuggestions) {
    for (const filePath of [suggestion.sourceFile, suggestion.coupledFile]) {
      const prev = maxCoChangeByFile.get(filePath) ?? 0;
      if (suggestion.confidenceScore > prev) {
        maxCoChangeByFile.set(filePath, suggestion.confidenceScore);
      }
    }
  }

  const normalizedQuery = params.query.trim().toLowerCase();
  const queryTokens = params.keywords ?? extractQueryKeywords(params.query);

  const scoreSymbol = (sym: SymbolNode): number => {
    let score = 0;

    // 1. Entry file & FTS5 BM25 ordering score
    if (entryFileSet.has(sym.filePath)) {
      score += 30;
    }
    const ftsIdx = ftsRankIndex.get(sym.id);
    if (ftsIdx !== undefined) {
      score += 35 * ((ftsCount - ftsIdx) / ftsCount);
    }

    const symNameLower = sym.name.toLowerCase();
    if (symNameLower === normalizedQuery) {
      score += 12;
    } else {
      const nameHits = countKeywordHits(sym.name, queryTokens);
      const pathHits = countKeywordHits(sym.filePath, queryTokens);
      score += Math.min(18, nameHits * 6 + pathHits * 3);
    }

    // 2. Hop distance decay (closer hops keep highest priority under tight Token Guard)
    const explicitDist = params.symbolDistances?.[sym.id];
    const hopDist =
      explicitDist !== undefined
        ? explicitDist
        : seedSet.has(sym.id)
          ? 0
          : oneHopNeighbors.has(sym.id)
            ? 1
            : 2;
    score += Math.max(4, 30 - hopDist * 10);

    // 3. Co-change coupling boost
    const coChangeConf = maxCoChangeByFile.get(sym.filePath) ?? 0;
    score += Math.round(coChangeConf * 15);

    // 4. Architectural layer priority + exported symbol preference
    const roleTag = params.fileMetaMap.get(sym.filePath)?.roleTag ?? 'module';
    score += ROLE_PRIORITY_WEIGHTS[roleTag] ?? 8;
    if (sym.exported) {
      score += 4;
    }

    return score;
  };

  const scoreById = new Map<string, number>(
    params.symbols.map((sym) => [sym.id, scoreSymbol(sym)]),
  );

  return [...params.symbols].sort((a, b) => {
    const diff = (scoreById.get(b.id) ?? 0) - (scoreById.get(a.id) ?? 0);
    if (diff !== 0) {
      return diff;
    }
    return a.filePath.localeCompare(b.filePath) || a.startLine - b.startLine;
  });
}

export interface QueryImpactSubgraphInput {
  query: string;
  entryFiles?: string[];
  depth?: number;
  maxTokens?: number;
}

export interface MatchedFlowHint {
  id: string;
  name: string;
  domain: string;
}

export interface QueryImpactSubgraphOutput {
  query: string;
  matchedKeywords: string[];
  matchedFlows: MatchedFlowHint[];
  seedSymbolIds: string[];
  files: string[];
  symbols: SymbolNode[];
  edges: CodeEdge[];
  dbEntities: DbEntity[];
  coChangeSuggestions: CoChangeSuggestion[];
  hotspotWarnings: ImpactHotspotWarning[];
  excludedLegacyFilesCount: number;
  estimatedTokens: number;
  maxTokens: number;
  truncated: boolean;
}

export class QueryImpactSubgraphUseCase {
  constructor(private readonly graphRepository: IGraphRepository) {}

  async execute(input: QueryImpactSubgraphInput): Promise<Result<QueryImpactSubgraphOutput>> {
    const query = input.query.trim();
    if (!query) {
      return err(domainError('INVALID_INPUT', 'query must not be empty.'));
    }

    const depth = Math.max(1, Math.min(5, input.depth ?? DEFAULT_BFS_DEPTH));
    const maxTokens = Math.max(200, input.maxTokens ?? DEFAULT_MAX_TOKENS);
    const entryFiles = input.entryFiles ?? [];
    const matchedKeywords = extractQueryKeywords(query);

    try {
      const [allFiles, allSymbols, allDbEntities, allFlows] = await Promise.all([
        this.graphRepository.getFiles(),
        this.graphRepository.getAllSymbols(),
        this.graphRepository.getDbEntities(),
        this.graphRepository.getBusinessFlows(),
      ]);
      const fileMetaMap = new Map(allFiles.map((f) => [f.path, f]));

      // Filter legacy_ignore files upfront for entry files
      let excludedLegacyFilesCount = 0;
      const activeEntryFiles: string[] = [];
      for (const entryPath of entryFiles) {
        const meta = fileMetaMap.get(entryPath);
        if (meta?.isLegacy) {
          excludedLegacyFilesCount += 1;
        } else {
          activeEntryFiles.push(entryPath);
        }
      }

      // 1. SQLite FTS5 search using both raw query and extracted keywords
      const ftsSearchQuery =
        matchedKeywords.length > 0 ? `${query} ${matchedKeywords.join(' ')}` : query;
      const ftsMatches = await this.graphRepository.searchSymbolsFts(ftsSearchQuery, 25);
      const activeFtsMatches = ftsMatches.filter((sym) => {
        const meta = fileMetaMap.get(sym.filePath);
        if (meta?.isLegacy) {
          excludedLegacyFilesCount += 1;
          return false;
        }
        return true;
      });

      // 2. Task-aware split-identifier matching (handles camelCase, paths, routes, DB entities, and flows)
      const keywordMatchedSymbols =
        matchedKeywords.length > 0
          ? allSymbols
              .map((sym) => {
                if (fileMetaMap.get(sym.filePath)?.isLegacy) return null;
                const hits =
                  countKeywordHits(sym.name, matchedKeywords) * 2 +
                  countKeywordHits(sym.filePath, matchedKeywords) +
                  countKeywordHits(sym.signature, matchedKeywords);
                return hits > 0 ? { sym, hits } : null;
              })
              .filter((item): item is { sym: SymbolNode; hits: number } => item !== null)
              .sort((a, b) => b.hits - a.hits)
              .slice(0, 15)
              .map((item) => item.sym)
          : [];

      const matchedDbEntities =
        matchedKeywords.length > 0
          ? allDbEntities.filter(
              (entity) =>
                countKeywordHits(
                  `${entity.tableName} ${entity.columns.map((c) => c.name).join(' ')}`,
                  matchedKeywords,
                ) > 0,
            )
          : [];

      const matchedFlows: MatchedFlowHint[] = [];
      const flowSeedFiles: string[] = [];
      const flowSeedSymbolIds: string[] = [];
      if (matchedKeywords.length > 0) {
        for (const flow of allFlows) {
          const fileNodesInFlow = flow.pathNodes.filter(
            (n) => !n.startsWith('db::') && !n.startsWith('route::'),
          );
          const allFlowFilesLegacy =
            fileNodesInFlow.length > 0 &&
            fileNodesInFlow.every((n) => fileMetaMap.get(n.split('::')[0] ?? n)?.isLegacy);
          if (allFlowFilesLegacy) {
            excludedLegacyFilesCount += 1;
            continue;
          }

          const hits = countKeywordHits(
            `${flow.name} ${flow.domain} ${flow.summary} ${flow.pathNodes.join(' ')}`,
            matchedKeywords,
          );
          if (hits > 0) {
            matchedFlows.push({ id: flow.id, name: flow.name, domain: flow.domain });
            if (flow.entryPointId) {
              flowSeedSymbolIds.push(flow.entryPointId);
            }
            for (const nodePath of flow.pathNodes) {
              if (!nodePath.startsWith('db::') && !nodePath.startsWith('route::')) {
                const fileOnly = nodePath.split('::')[0] ?? nodePath;
                if (!fileMetaMap.get(fileOnly)?.isLegacy) {
                  flowSeedFiles.push(fileOnly);
                }
              }
            }
          }
        }
      }

      const dbSeedSymbolIds = matchedDbEntities
        .map((d) => d.mappedSymbolId ?? `db::${d.tableName}`)
        .filter(Boolean);

      const entryFileCandidates = Array.from(new Set([...activeEntryFiles, ...flowSeedFiles]));
      const entrySymbols =
        entryFileCandidates.length > 0
          ? await this.graphRepository.getSymbolsByFiles(entryFileCandidates)
          : [];

      const orderedFtsAndKeywordIds = Array.from(
        new Set([
          ...activeFtsMatches.map((s) => s.id),
          ...keywordMatchedSymbols.map((s) => s.id),
        ]),
      );

      const seedSymbolIds = Array.from(
        new Set([
          ...entrySymbols.map((s) => s.id),
          ...orderedFtsAndKeywordIds,
          ...flowSeedSymbolIds,
          ...dbSeedSymbolIds,
        ]),
      );

      const traversal = await this.graphRepository.traverseSubgraphBfs(seedSymbolIds, depth, {
        excludeLegacy: true,
      });
      excludedLegacyFilesCount += traversal.excludedLegacyFilesCount;

      const visitedFileSet = new Set<string>([...entryFileCandidates, ...traversal.visitedFiles]);
      const strongCoChanges = await this.graphRepository.getStrongCoChanges(
        [...visitedFileSet],
        CO_CHANGE_MIN_CONFIDENCE,
      );

      const coChangeSuggestions: CoChangeSuggestion[] = [];
      for (const pair of strongCoChanges) {
        const sourceFile = visitedFileSet.has(pair.fileA) ? pair.fileA : pair.fileB;
        const coupledFile = sourceFile === pair.fileA ? pair.fileB : pair.fileA;
        const coupledMeta = fileMetaMap.get(coupledFile);
        if (coupledMeta?.isLegacy) {
          excludedLegacyFilesCount += 1;
          continue;
        }
        visitedFileSet.add(coupledFile);
        coChangeSuggestions.push({
          sourceFile,
          coupledFile,
          confidenceScore: pair.confidenceScore,
        });
      }

      const extraCoChangeSymbols =
        coChangeSuggestions.length > 0
          ? await this.graphRepository.getSymbolsByFiles(
              coChangeSuggestions.map((c) => c.coupledFile),
            )
          : [];

      const symbolById = new Map<string, SymbolNode>();
      for (const sym of [
        ...entrySymbols,
        ...activeFtsMatches,
        ...keywordMatchedSymbols,
        ...traversal.symbols,
        ...extraCoChangeSymbols,
      ]) {
        if (!fileMetaMap.get(sym.filePath)?.isLegacy) {
          symbolById.set(sym.id, sym);
        }
      }

      const hotspotWarnings: ImpactHotspotWarning[] = [];
      for (const filePath of visitedFileSet) {
        const meta = fileMetaMap.get(filePath);
        if (meta && meta.hotspotScore >= HOTSPOT_WARNING_THRESHOLD) {
          hotspotWarnings.push({
            filePath,
            hotspotScore: meta.hotspotScore,
            reason: `High bug-fix churn detected (hotspotScore=${meta.hotspotScore.toFixed(2)})`,
          });
        }
      }

      const matchedDbNameSet = new Set(matchedDbEntities.map((d) => d.tableName));
      const relevantDbEntities = allDbEntities.filter(
        (entity) =>
          matchedDbNameSet.has(entity.tableName) ||
          !entity.mappedSymbolId ||
          symbolById.has(entity.mappedSymbolId),
      );

      // Hybrid ranking: combine FTS5 BM25 rank, task keywords, BFS hop distance, co-change confidence, and roleTag
      const sortedCoChanges = [...coChangeSuggestions].sort(
        (a, b) => b.confidenceScore - a.confidenceScore,
      );
      const rankedSymbols = rankImpactSymbols({
        symbols: [...symbolById.values()],
        query,
        keywords: matchedKeywords,
        entryFiles: entryFileCandidates,
        ftsOrderedIds: orderedFtsAndKeywordIds,
        symbolDistances: traversal.symbolDistances,
        edges: traversal.edges,
        fileMetaMap,
        coChangeSuggestions: sortedCoChanges,
      });

      // Token Budget Guard
      const guarded = applyTokenBudgetGuard({
        maxTokens,
        symbols: rankedSymbols,
        edges: traversal.edges,
        dbEntities: relevantDbEntities,
        coChangeSuggestions: sortedCoChanges,
        hotspotWarnings,
      });

      const retainedFiles = Array.from(
        new Set([
          ...activeEntryFiles,
          ...guarded.symbols.map((s) => s.filePath),
          ...guarded.coChangeSuggestions.map((c) => c.coupledFile),
        ]),
      ).filter((filePath) => !fileMetaMap.get(filePath)?.isLegacy);

      return ok({
        query,
        matchedKeywords,
        matchedFlows: matchedFlows.slice(0, 8),
        seedSymbolIds,
        files: retainedFiles,
        symbols: guarded.symbols,
        edges: guarded.edges,
        dbEntities: guarded.dbEntities,
        coChangeSuggestions: guarded.coChangeSuggestions,
        hotspotWarnings,
        excludedLegacyFilesCount,
        estimatedTokens: guarded.estimatedTokens,
        maxTokens,
        truncated: guarded.truncated,
      });
    } catch (cause) {
      return err(
        domainError(
          'REPOSITORY_ERROR',
          cause instanceof Error ? cause.message : 'Failed to query impact subgraph.',
          cause,
        ),
      );
    }
  }
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function applyTokenBudgetGuard(params: {
  maxTokens: number;
  symbols: SymbolNode[];
  edges: CodeEdge[];
  dbEntities: DbEntity[];
  coChangeSuggestions: CoChangeSuggestion[];
  hotspotWarnings: ImpactHotspotWarning[];
}): {
  symbols: SymbolNode[];
  edges: CodeEdge[];
  dbEntities: DbEntity[];
  coChangeSuggestions: CoChangeSuggestion[];
  estimatedTokens: number;
  truncated: boolean;
} {
  let usedTokens = estimateTokens(JSON.stringify(params.hotspotWarnings));
  let truncated = false;

  const hasGraphContext =
    params.edges.length > 0 ||
    params.dbEntities.length > 0 ||
    params.coChangeSuggestions.length > 0;
  // Reserve ~28% of the token budget for graph edges, DB entities, and co-change hints
  // so long symbol lists do not starve structural context under tight maxTokens limits.
  const symbolBudgetCap = hasGraphContext ? Math.floor(params.maxTokens * 0.72) : params.maxTokens;

  const retainedSymbols: SymbolNode[] = [];
  for (const sym of params.symbols) {
    const cost = estimateTokens(`${sym.filePath}:${sym.name}:${sym.signature}`);
    const effectiveLimit = retainedSymbols.length === 0 ? params.maxTokens : symbolBudgetCap;
    if (usedTokens + cost > effectiveLimit) {
      truncated = true;
      break;
    }
    usedTokens += cost;
    retainedSymbols.push(sym);
  }

  const retainedIds = new Set(retainedSymbols.map((s) => s.id));
  const prioritizedEdges = [...params.edges]
    .filter((edge) => retainedIds.has(edge.sourceId) || retainedIds.has(edge.targetId))
    .sort((a, b) => {
      const aBoth = retainedIds.has(a.sourceId) && retainedIds.has(a.targetId) ? 1 : 0;
      const bBoth = retainedIds.has(b.sourceId) && retainedIds.has(b.targetId) ? 1 : 0;
      if (aBoth !== bBoth) return bBoth - aBoth;
      return b.weight - a.weight;
    });

  const retainedEdges: CodeEdge[] = [];
  for (const edge of prioritizedEdges) {
    const cost = estimateTokens(`${edge.sourceId}->${edge.targetId}:${edge.edgeType}`);
    if (usedTokens + cost > params.maxTokens) {
      truncated = true;
      break;
    }
    usedTokens += cost;
    retainedEdges.push(edge);
  }

  const retainedDbEntities: DbEntity[] = [];
  for (const db of params.dbEntities) {
    const cost = estimateTokens(JSON.stringify(db));
    if (usedTokens + cost > params.maxTokens) {
      truncated = true;
      break;
    }
    usedTokens += cost;
    retainedDbEntities.push(db);
  }

  const retainedCoChanges: CoChangeSuggestion[] = [];
  for (const suggestion of params.coChangeSuggestions) {
    const cost = estimateTokens(`${suggestion.sourceFile}<->${suggestion.coupledFile}`);
    if (usedTokens + cost > params.maxTokens) {
      truncated = true;
      break;
    }
    usedTokens += cost;
    retainedCoChanges.push(suggestion);
  }

  return {
    symbols: retainedSymbols,
    edges: retainedEdges,
    dbEntities: retainedDbEntities,
    coChangeSuggestions: retainedCoChanges,
    estimatedTokens: usedTokens,
    truncated,
  };
}

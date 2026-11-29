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

export interface RankImpactSymbolsInput {
  symbols: SymbolNode[];
  query: string;
  entryFiles: string[];
  ftsOrderedIds: string[];
  symbolDistances?: Record<string, number>;
  edges: CodeEdge[];
  fileMetaMap: Map<string, FileNode>;
  coChangeSuggestions: CoChangeSuggestion[];
}

/** Rank symbols using hybrid FTS5 BM25 order, hop distance, co-change weight, and architectural role. */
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
  const queryTokens = normalizedQuery.match(/[a-z0-9_]+/g) ?? [];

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
      score += 10;
    } else if (
      queryTokens.some((token) => symNameLower === token || symNameLower.includes(token))
    ) {
      score += 6;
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

export interface QueryImpactSubgraphOutput {
  query: string;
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

    try {
      const allFiles = await this.graphRepository.getFiles();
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

      const ftsMatches = await this.graphRepository.searchSymbolsFts(query, 25);
      const activeFtsMatches = ftsMatches.filter((sym) => {
        const meta = fileMetaMap.get(sym.filePath);
        if (meta?.isLegacy) {
          excludedLegacyFilesCount += 1;
          return false;
        }
        return true;
      });

      const entrySymbols =
        activeEntryFiles.length > 0
          ? await this.graphRepository.getSymbolsByFiles(activeEntryFiles)
          : [];

      const seedSymbolIds = Array.from(
        new Set([...entrySymbols.map((s) => s.id), ...activeFtsMatches.map((s) => s.id)]),
      );

      const traversal = await this.graphRepository.traverseSubgraphBfs(seedSymbolIds, depth, {
        excludeLegacy: true,
      });
      excludedLegacyFilesCount += traversal.excludedLegacyFilesCount;

      const visitedFileSet = new Set<string>([...activeEntryFiles, ...traversal.visitedFiles]);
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

      const allDbEntities = await this.graphRepository.getDbEntities();
      const relevantDbEntities = allDbEntities.filter(
        (entity) => !entity.mappedSymbolId || symbolById.has(entity.mappedSymbolId),
      );

      // Hybrid ranking: combine FTS5 BM25 rank, BFS hop distance, co-change confidence, and roleTag
      const sortedCoChanges = [...coChangeSuggestions].sort(
        (a, b) => b.confidenceScore - a.confidenceScore,
      );
      const rankedSymbols = rankImpactSymbols({
        symbols: [...symbolById.values()],
        query,
        entryFiles: activeEntryFiles,
        ftsOrderedIds: activeFtsMatches.map((s) => s.id),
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

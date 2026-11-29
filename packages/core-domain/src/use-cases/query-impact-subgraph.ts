import type { CodeEdge, DbEntity, SymbolNode } from '../entities/graph.js';
import type { CoChangeSuggestion, ImpactHotspotWarning } from '../entities/knowledge.js';
import { domainError, err, ok, type Result } from '../entities/result.js';
import type { IGraphRepository } from '../ports/graph-repository.js';

export const DEFAULT_MAX_TOKENS = 6000;
export const DEFAULT_BFS_DEPTH = 2;
export const CO_CHANGE_MIN_CONFIDENCE = 0.6;
export const HOTSPOT_WARNING_THRESHOLD = 0.4;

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
      for (const sym of [...entrySymbols, ...activeFtsMatches, ...traversal.symbols, ...extraCoChangeSymbols]) {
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

      // Rank symbols by priority: entry & FTS seeds first, then BFS / co-change symbols
      const seedSet = new Set(seedSymbolIds);
      const rankedSymbols = [...symbolById.values()].sort((a, b) => {
        const aSeed = seedSet.has(a.id) ? 0 : 1;
        const bSeed = seedSet.has(b.id) ? 0 : 1;
        if (aSeed !== bSeed) return aSeed - bSeed;
        return a.filePath.localeCompare(b.filePath);
      });

      // Token Budget Guard
      const guarded = applyTokenBudgetGuard({
        maxTokens,
        symbols: rankedSymbols,
        edges: traversal.edges,
        dbEntities: relevantDbEntities,
        coChangeSuggestions,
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

  const retainedSymbols: SymbolNode[] = [];
  for (const sym of params.symbols) {
    const cost = estimateTokens(`${sym.filePath}:${sym.name}:${sym.signature}`);
    if (usedTokens + cost > params.maxTokens) {
      truncated = true;
      break;
    }
    usedTokens += cost;
    retainedSymbols.push(sym);
  }

  const retainedIds = new Set(retainedSymbols.map((s) => s.id));
  const retainedEdges: CodeEdge[] = [];
  for (const edge of params.edges) {
    if (!retainedIds.has(edge.sourceId) && !retainedIds.has(edge.targetId)) continue;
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

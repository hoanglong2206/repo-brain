import type {
  CodeEdge,
  DbEntity,
  FileNode,
  SymbolNode,
  SyncChangeReport,
  SyncState,
} from '../entities/graph.js';
import { domainError, err, ok, type Result } from '../entities/result.js';
import type { BusinessCapabilitiesBuilder } from '../entities/technology-profile.js';
import type { IDbExtractor } from '../ports/db-extractor.js';
import type { GitDiffEntry, IGitMiner } from '../ports/git-miner.js';
import type { IGraphRepository } from '../ports/graph-repository.js';
import type { ILanguageExtractor } from '../ports/language-extractor.js';
import type { ILlmSynthesizer, LlmMode } from '../ports/llm-synthesizer.js';
import type { IProjectProfiler } from '../ports/project-profiler.js';
import type { IWorkspaceReader } from '../ports/workspace-reader.js';
import { autoResolveConflicts, classifyAutoLegacyFile } from './architecture-hygiene.js';
import { type FileLinkMetadata, linkCrossFileGraph } from './graph-linker.js';
import {
  DEFAULT_EXCLUDE_DIRS,
  computeSemanticFingerprint,
  extractSingleFile,
  mergeDbEntities,
} from './scan-helpers.js';
import { buildSyncChangeReport } from './sync-change-analyzer.js';

function normalizePosixPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

function stripSymbolOrModuleSuffix(nodeId: string): string | null {
  if (nodeId.startsWith('db::') || nodeId.startsWith('route::')) {
    return null;
  }
  const idx = nodeId.indexOf('::');
  const raw = idx >= 0 ? nodeId.slice(0, idx) : nodeId;
  return raw ? normalizePosixPath(raw) : null;
}

/** Resolve a coarse module/domain key from a file path for selective re-synthesis. */
export function resolveModuleDomainKey(filePath: string): string {
  const norm = normalizePosixPath(filePath);
  const parts = norm.split('/').filter(Boolean);
  if ((parts[0] === 'apps' || parts[0] === 'packages') && parts[1]) {
    if (parts[2] === 'src' && parts[3] && !parts[3].includes('.')) {
      return `${parts[0]}/${parts[1]}/${parts[3]}`;
    }
    return `${parts[0]}/${parts[1]}`;
  }
  if (parts[0] === 'src' && parts[1] && !parts[1].includes('.')) {
    return `src/${parts[1]}`;
  }
  if (parts.length > 1) {
    return parts[0]!;
  }
  return '.';
}

/** Narrow full repository graph down to affected domains + 1-hop graph neighbors. */
export function selectIncrementalSynthesisScope(params: {
  affectedPaths: string[];
  files: FileNode[];
  symbols: SymbolNode[];
  edges: CodeEdge[];
  dbEntities: DbEntity[];
}): {
  files: FileNode[];
  symbols: SymbolNode[];
  edges: CodeEdge[];
  dbEntities: DbEntity[];
  scopedFilePaths: string[];
} {
  const affectedNormalized = Array.from(new Set(params.affectedPaths.map(normalizePosixPath)));
  const scopedFileSet = new Set<string>(affectedNormalized);

  const affectedDomains = new Set<string>();
  for (const filePath of affectedNormalized) {
    const domainKey = resolveModuleDomainKey(filePath);
    if (domainKey !== '.') {
      affectedDomains.add(domainKey);
    }
  }

  for (const file of params.files) {
    const norm = normalizePosixPath(file.path);
    const domainKey = resolveModuleDomainKey(norm);
    if (affectedDomains.has(domainKey)) {
      scopedFileSet.add(norm);
    }
  }

  for (const edge of params.edges) {
    const srcFile = stripSymbolOrModuleSuffix(edge.sourceId);
    const tgtFile = stripSymbolOrModuleSuffix(edge.targetId);
    if (srcFile && scopedFileSet.has(srcFile) && tgtFile) {
      scopedFileSet.add(tgtFile);
    } else if (tgtFile && scopedFileSet.has(tgtFile) && srcFile) {
      scopedFileSet.add(srcFile);
    }
  }

  const scopedFiles = params.files.filter((f) => scopedFileSet.has(normalizePosixPath(f.path)));
  const effectiveFiles = scopedFiles.length > 0 ? scopedFiles : params.files;
  const effectiveFileSet = new Set(effectiveFiles.map((f) => normalizePosixPath(f.path)));

  const scopedSymbols = params.symbols.filter((s) =>
    effectiveFileSet.has(normalizePosixPath(s.filePath)),
  );
  const scopedSymbolIds = new Set(scopedSymbols.map((s) => s.id));

  const scopedEdges = params.edges.filter((edge) => {
    const srcFile = stripSymbolOrModuleSuffix(edge.sourceId);
    const tgtFile = stripSymbolOrModuleSuffix(edge.targetId);
    return (
      scopedSymbolIds.has(edge.sourceId) ||
      scopedSymbolIds.has(edge.targetId) ||
      (srcFile !== null && effectiveFileSet.has(srcFile)) ||
      (tgtFile !== null && effectiveFileSet.has(tgtFile))
    );
  });

  const referencedDbTargets = new Set(
    scopedEdges.filter((e) => e.edgeType === 'USES_TABLE').map((e) => e.targetId),
  );
  const scopedDbEntities = params.dbEntities.filter(
    (entity) =>
      (entity.mappedSymbolId !== null && scopedSymbolIds.has(entity.mappedSymbolId)) ||
      referencedDbTargets.has(`db::${entity.tableName}`) ||
      (entity.mappedSymbolId !== null && referencedDbTargets.has(entity.mappedSymbolId)),
  );

  return {
    files: effectiveFiles,
    symbols: scopedSymbols,
    edges: scopedEdges,
    dbEntities: scopedDbEntities,
    scopedFilePaths: affectedNormalized,
  };
}

export interface RunIncrementalSyncInput {
  repoId: string;
  projectRoot: string;
  llmMode: LlmMode;
  overrideChangedPaths?: string[];
}

export interface RunIncrementalSyncOutput {
  repoId: string;
  synced: boolean;
  reason: 'updated' | 'up_to_date' | 'no_baseline_full_scan_required';
  changedFilesCount: number;
  semanticChangeDetected: boolean;
  llmInvoked: boolean;
  fromSha: string | null;
  toSha: string | null;
  durationMs: number;
  changeReport?: SyncChangeReport | null;
}

export class RunIncrementalSyncUseCase {
  constructor(
    private readonly workspaceReader: IWorkspaceReader,
    private readonly graphRepository: IGraphRepository,
    private readonly languageExtractors: ILanguageExtractor[],
    private readonly dbExtractors: IDbExtractor[],
    private readonly gitMiner: IGitMiner,
    private readonly llmSynthesizer: ILlmSynthesizer,
    private readonly projectProfiler: IProjectProfiler,
    private readonly buildBusinessCapabilities?: BusinessCapabilitiesBuilder,
  ) {}

  async execute(input: RunIncrementalSyncInput): Promise<Result<RunIncrementalSyncOutput>> {
    const startMs = Date.now();

    if (!input.projectRoot.trim()) {
      return err(domainError('INVALID_INPUT', 'projectRoot must not be empty.'));
    }

    const syncState = await this.graphRepository.getSyncState(input.repoId);
    const hasOverridePaths = Boolean(input.overrideChangedPaths?.length);
    if (!syncState || (!syncState.lastIndexedSha && !hasOverridePaths)) {
      return ok({
        repoId: input.repoId,
        synced: false,
        reason: 'no_baseline_full_scan_required',
        changedFilesCount: 0,
        semanticChangeDetected: false,
        llmInvoked: false,
        fromSha: null,
        toSha: null,
        durationMs: Date.now() - startMs,
      });
    }

    try {
      const diff = hasOverridePaths
        ? {
            currentBranch: syncState.currentBranch,
            headSha: syncState.lastIndexedSha,
            entries: (await Promise.all(
              Array.from(new Set(input.overrideChangedPaths!.map(normalizePosixPath))).map(
                async (filePath): Promise<GitDiffEntry> => {
                  const exists = await this.workspaceReader.exists(
                    `${input.projectRoot.replace(/[\\/]+$/, '')}/${filePath}`,
                  );
                  return {
                    status: exists ? 'modified' : 'deleted',
                    filePath,
                  };
                },
              ),
            )) as GitDiffEntry[],
          }
        : await this.gitMiner.getDiffSince(input.projectRoot, syncState.lastIndexedSha);

      if (diff.entries.length === 0 && diff.headSha === syncState.lastIndexedSha) {
        return ok({
          repoId: input.repoId,
          synced: false,
          reason: 'up_to_date',
          changedFilesCount: 0,
          semanticChangeDetected: false,
          llmInvoked: false,
          fromSha: syncState.lastIndexedSha,
          toSha: diff.headSha,
          durationMs: Date.now() - startMs,
        });
      }

      const affectedPaths = new Set<string>();
      const deletedPaths: string[] = [];
      const upsertPaths: string[] = [];

      for (const entry of diff.entries) {
        affectedPaths.add(entry.filePath);
        if (entry.previousPath) {
          affectedPaths.add(entry.previousPath);
          deletedPaths.push(entry.previousPath);
        }
        if (entry.status === 'deleted') {
          deletedPaths.push(entry.filePath);
        } else {
          upsertPaths.push(entry.filePath);
        }
      }

      const affectedList = [...affectedPaths];
      const beforeSymbols = await this.graphRepository.getSymbolsByFiles(affectedList);
      const allBeforeEdges = await this.graphRepository.getAllEdges();
      const beforeSymbolIds = new Set(beforeSymbols.map((s) => s.id));
      const beforeEdges = allBeforeEdges.filter((e) => beforeSymbolIds.has(e.sourceId));

      // Identify 1-hop incoming callers referencing changed/deleted files so renamed exports re-link cleanly
      const incomingNeighborFiles = new Set<string>();
      for (const edge of allBeforeEdges) {
        const tgtFile = stripSymbolOrModuleSuffix(edge.targetId);
        const srcFile = stripSymbolOrModuleSuffix(edge.sourceId);
        if (tgtFile && affectedPaths.has(tgtFile) && srcFile && !affectedPaths.has(srcFile)) {
          incomingNeighborFiles.add(srcFile);
        }
      }

      const beforeDbEntities = await this.graphRepository.getDbEntities();
      const beforeFingerprint = computeSemanticFingerprint(
        beforeSymbols,
        beforeEdges,
        beforeDbEntities,
      );

      if (deletedPaths.length > 0) {
        await this.graphRepository.deleteFiles(deletedPaths);
        await this.graphRepository.deleteBusinessFlowsByEntryFiles?.(deletedPaths);
      }

      const [existingFiles, pathAliases] = await Promise.all([
        this.graphRepository.getFiles(),
        this.workspaceReader.readPathAliases
          ? this.workspaceReader.readPathAliases(input.projectRoot)
          : Promise.resolve({}),
      ]);
      const existingFilesMap = new Map(existingFiles.map((f) => [f.path, f]));
      const nowIso = new Date().toISOString();

      const updatedBundles: Array<{
        relPath: string;
        rawEdges: CodeEdge[];
        meta: FileLinkMetadata;
      }> = [];

      for (const relPath of upsertPaths) {
        const exists = await this.workspaceReader.exists(
          `${input.projectRoot.replace(/[\\/]+$/, '')}/${relPath}`,
        );
        if (!exists) {
          await this.graphRepository.deleteFiles([relPath]);
          continue;
        }

        const content = await this.workspaceReader.readFile(input.projectRoot, relPath);
        const contentHash = this.workspaceReader.hashContent(content);
        const existingMeta = existingFilesMap.get(relPath);

        const bundle = await extractSingleFile({
          relativePath: relPath,
          content,
          contentHash,
          hotspotScore: existingMeta?.hotspotScore ?? 0,
          isLegacy: existingMeta?.isLegacy ?? false,
          nowIso,
          languageExtractors: this.languageExtractors,
          dbExtractors: this.dbExtractors,
        });

        const pathLegacyReason = classifyAutoLegacyFile(bundle.fileNode, {
          incomingFilesCount: 1,
          hasRouteSymbol: bundle.symbols.some((s) => s.kind === 'route'),
          recencyScore: 1,
          patternTags: bundle.patternTags,
        });
        if (pathLegacyReason && !bundle.fileNode.isLegacy) {
          bundle.fileNode = { ...bundle.fileNode, isLegacy: true };
        }

        await this.graphRepository.upsertFiles([bundle.fileNode]);
        await this.graphRepository.replaceFileSymbols(relPath, bundle.symbols);
        if (bundle.dbEntities.length > 0) {
          const existingDb = await this.graphRepository.getDbEntities();
          await this.graphRepository.upsertDbEntities(
            mergeDbEntities([...existingDb, ...bundle.dbEntities]),
          );
        }

        updatedBundles.push({
          relPath,
          rawEdges: bundle.edges,
          meta: {
            imports: bundle.imports,
            importBindings: bundle.importBindings,
            reExports: bundle.reExports,
            tableHints: bundle.tableHints,
            symbolTableHints: bundle.symbolTableHints,
          },
        });
      }

      for (const neighborRelPath of incomingNeighborFiles) {
        const neighborExists = await this.workspaceReader.exists(
          `${input.projectRoot.replace(/[\\/]+$/, '')}/${neighborRelPath}`,
        );
        if (!neighborExists) continue;

        const neighborContent = await this.workspaceReader.readFile(
          input.projectRoot,
          neighborRelPath,
        );
        const neighborBundle = await extractSingleFile({
          relativePath: neighborRelPath,
          content: neighborContent,
          contentHash: this.workspaceReader.hashContent(neighborContent),
          hotspotScore: existingFilesMap.get(neighborRelPath)?.hotspotScore ?? 0,
          isLegacy: existingFilesMap.get(neighborRelPath)?.isLegacy ?? false,
          nowIso,
          languageExtractors: this.languageExtractors,
          dbExtractors: this.dbExtractors,
        });
        updatedBundles.push({
          relPath: neighborRelPath,
          rawEdges: neighborBundle.edges,
          meta: {
            imports: neighborBundle.imports,
            importBindings: neighborBundle.importBindings,
            reExports: neighborBundle.reExports,
            tableHints: neighborBundle.tableHints,
            symbolTableHints: neighborBundle.symbolTableHints,
          },
        });
      }

      if (updatedBundles.length > 0) {
        const [allFiles, allSymbols, latestDbEntities] = await Promise.all([
          this.graphRepository.getFiles(),
          this.graphRepository.getAllSymbols(),
          this.graphRepository.getDbEntities(),
        ]);
        const linkMetaMap = new Map<string, FileLinkMetadata>();
        for (const item of updatedBundles) {
          linkMetaMap.set(item.relPath.replace(/\\/g, '/'), item.meta);
        }

        for (const item of updatedBundles) {
          const normPath = item.relPath.replace(/\\/g, '/');
          const linked = linkCrossFileGraph({
            files: allFiles,
            symbols: allSymbols,
            rawEdges: item.rawEdges,
            dbEntities: latestDbEntities,
            fileMetaMap: linkMetaMap,
            pathAliases,
          });
          const fileOnlyEdges = linked.filter((e) => e.sourceId.startsWith(`${normPath}::`));
          await this.graphRepository.replaceFileOutgoingEdges(item.relPath, fileOnlyEdges);
        }
      }

      const existingConflicts = await this.graphRepository.getConflicts();
      if (existingConflicts.some((c) => c.resolution === 'pending')) {
        await this.graphRepository.upsertConflicts(autoResolveConflicts(existingConflicts));
      }

      const afterSymbols = await this.graphRepository.getSymbolsByFiles(affectedList);
      const afterEdges = (await this.graphRepository.getAllEdges()).filter((e) =>
        afterSymbols.some((s) => s.id === e.sourceId),
      );
      const afterDbEntities = await this.graphRepository.getDbEntities();
      const afterFingerprint = computeSemanticFingerprint(
        afterSymbols,
        afterEdges,
        afterDbEntities,
      );

      // Semantic Trigger: only invoke LLM when exported API signatures, routes, or DB schema changed
      const semanticChangeDetected = beforeFingerprint !== afterFingerprint;
      let llmInvoked = false;

      if (semanticChangeDetected) {
        const [allFiles, allSymbols, allEdges] = await Promise.all([
          this.graphRepository.getFiles(),
          this.graphRepository.getAllSymbols(),
          this.graphRepository.getAllEdges(),
        ]);
        const selectiveScope = selectIncrementalSynthesisScope({
          affectedPaths: affectedList,
          files: allFiles,
          symbols: allSymbols,
          edges: allEdges,
          dbEntities: afterDbEntities,
        });
        const synthesis = await this.llmSynthesizer.synthesize({
          projectRoot: input.projectRoot,
          mode: input.llmMode,
          files: selectiveScope.files,
          symbols: selectiveScope.symbols,
          edges: selectiveScope.edges,
          dbEntities: selectiveScope.dbEntities,
          scopedFilePaths: selectiveScope.scopedFilePaths,
        });
        llmInvoked = synthesis.llmInvoked;
        await this.graphRepository.deleteBusinessFlowsByEntryFiles?.(affectedList);
        if (synthesis.flows.length > 0) {
          await this.graphRepository.upsertBusinessFlows(synthesis.flows);
        }
      }

      const syncedAt = new Date().toISOString();
      const updatedState: SyncState = {
        repoId: input.repoId,
        currentBranch: diff.currentBranch,
        lastIndexedSha: diff.headSha,
        lastSyncedAt: syncedAt,
      };
      const technologyProfile = await this.projectProfiler.analyzeProject(
        input.projectRoot,
        DEFAULT_EXCLUDE_DIRS,
      );
      if (this.buildBusinessCapabilities) {
        try {
          const [flowsNow, dbNow] = await Promise.all([
            this.graphRepository.getBusinessFlows(),
            this.graphRepository.getDbEntities(),
          ]);
          technologyProfile.businessCapabilities = await this.buildBusinessCapabilities({
            projectRoot: input.projectRoot,
            technologyProfile,
            flows: flowsNow,
            dbEntities: dbNow,
          });
        } catch {
          // best-effort summary
        }
      }
      await this.graphRepository.saveTechnologyProfile(technologyProfile);
      await this.graphRepository.saveSyncState(updatedState);

      const [commits, allFlows] = await Promise.all([
        !hasOverridePaths && this.gitMiner.getCommitRange
          ? this.gitMiner.getCommitRange(input.projectRoot, syncState.lastIndexedSha, diff.headSha)
          : Promise.resolve([]),
        this.graphRepository.getBusinessFlows(),
      ]);

      const changeReport = buildSyncChangeReport({
        fromSha: syncState.lastIndexedSha,
        toSha: diff.headSha,
        syncedAt,
        diffEntries: diff.entries,
        commits,
        beforeSymbols,
        afterSymbols,
        beforeDbEntities,
        afterDbEntities,
        businessFlows: allFlows,
      });

      await this.graphRepository.saveSyncReport?.(input.repoId, changeReport);

      return ok({
        repoId: input.repoId,
        synced: true,
        reason: 'updated',
        changedFilesCount: diff.entries.length,
        semanticChangeDetected,
        llmInvoked,
        fromSha: syncState.lastIndexedSha,
        toSha: diff.headSha,
        durationMs: Date.now() - startMs,
        changeReport,
      });
    } catch (cause) {
      return err(
        domainError(
          'SYNC_FAILED',
          cause instanceof Error ? cause.message : 'Incremental sync failed.',
          cause,
        ),
      );
    }
  }
}

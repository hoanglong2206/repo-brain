import type { CodeEdge, SyncState } from '../entities/graph.js';
import { domainError, err, ok, type Result } from '../entities/result.js';
import type { IDbExtractor } from '../ports/db-extractor.js';
import type { IGitMiner } from '../ports/git-miner.js';
import type { IGraphRepository } from '../ports/graph-repository.js';
import type { ILanguageExtractor } from '../ports/language-extractor.js';
import type { ILlmSynthesizer, LlmMode } from '../ports/llm-synthesizer.js';
import type { IWorkspaceReader } from '../ports/workspace-reader.js';
import { type FileLinkMetadata, linkCrossFileGraph } from './graph-linker.js';
import { computeSemanticFingerprint, extractSingleFile } from './scan-helpers.js';

export interface RunIncrementalSyncInput {
  repoId: string;
  projectRoot: string;
  llmMode: LlmMode;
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
}

export class RunIncrementalSyncUseCase {
  constructor(
    private readonly workspaceReader: IWorkspaceReader,
    private readonly graphRepository: IGraphRepository,
    private readonly languageExtractors: ILanguageExtractor[],
    private readonly dbExtractors: IDbExtractor[],
    private readonly gitMiner: IGitMiner,
    private readonly llmSynthesizer: ILlmSynthesizer,
  ) {}

  async execute(input: RunIncrementalSyncInput): Promise<Result<RunIncrementalSyncOutput>> {
    const startMs = Date.now();

    if (!input.projectRoot.trim()) {
      return err(domainError('INVALID_INPUT', 'projectRoot must not be empty.'));
    }

    const syncState = await this.graphRepository.getSyncState(input.repoId);
    if (!syncState || !syncState.lastIndexedSha) {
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
      const diff = await this.gitMiner.getDiffSince(input.projectRoot, syncState.lastIndexedSha);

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
      const beforeEdges = (await this.graphRepository.getAllEdges()).filter((e) =>
        beforeSymbols.some((s) => s.id === e.sourceId),
      );
      const beforeDbEntities = await this.graphRepository.getDbEntities();
      const beforeFingerprint = computeSemanticFingerprint(
        beforeSymbols,
        beforeEdges,
        beforeDbEntities,
      );

      if (deletedPaths.length > 0) {
        await this.graphRepository.deleteFiles(deletedPaths);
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

        await this.graphRepository.upsertFiles([bundle.fileNode]);
        await this.graphRepository.replaceFileSymbols(relPath, bundle.symbols);
        if (bundle.dbEntities.length > 0) {
          await this.graphRepository.upsertDbEntities(bundle.dbEntities);
        }

        updatedBundles.push({
          relPath,
          rawEdges: bundle.edges,
          meta: {
            imports: bundle.imports,
            importBindings: bundle.importBindings,
            tableHints: bundle.tableHints,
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
        const allFiles = await this.graphRepository.getFiles();
        const allSymbols = await this.graphRepository.getAllSymbols();
        const allEdges = await this.graphRepository.getAllEdges();
        const synthesis = await this.llmSynthesizer.synthesize({
          projectRoot: input.projectRoot,
          mode: input.llmMode,
          files: allFiles,
          symbols: allSymbols,
          edges: allEdges,
          dbEntities: afterDbEntities,
        });
        llmInvoked = synthesis.llmInvoked;
        if (synthesis.flows.length > 0) {
          await this.graphRepository.upsertBusinessFlows(synthesis.flows);
        }
      }

      const updatedState: SyncState = {
        repoId: input.repoId,
        currentBranch: diff.currentBranch,
        lastIndexedSha: diff.headSha,
        lastSyncedAt: new Date().toISOString(),
      };
      await this.graphRepository.saveSyncState(updatedState);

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

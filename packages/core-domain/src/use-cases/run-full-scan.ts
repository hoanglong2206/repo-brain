import type {
  CodeEdge,
  ConflictItem,
  DbEntity,
  FileNode,
  SymbolNode,
  SyncState,
} from '../entities/graph.js';
import type {
  BusinessCapabilitiesBuilder,
  TechnologyProfile,
} from '../entities/technology-profile.js';
import type { DirectoryMap } from '../entities/directory-map.js';
import type {
  BusinessFlow,
  ExemplarItem,
  GitRulesSummary,
  NamingConventionRule,
  ProjectConventionsSummary,
  VerificationProfileItem,
} from '../entities/knowledge.js';
import { domainError, err, ok, type Result } from '../entities/result.js';
import type { IDbExtractor } from '../ports/db-extractor.js';
import type { IGitMiner } from '../ports/git-miner.js';
import type { IGraphRepository } from '../ports/graph-repository.js';
import type { ILanguageExtractor } from '../ports/language-extractor.js';
import type { ILlmSynthesizer, LlmMode } from '../ports/llm-synthesizer.js';
import type { IProjectProfiler } from '../ports/project-profiler.js';
import type { AstCacheSnapshot, IWorkspaceReader } from '../ports/workspace-reader.js';
import { autoResolveConflicts, detectAutoLegacyFiles } from './architecture-hygiene.js';
import { detectMultiCategoryConflicts } from './conflict-detector.js';
import { type FileLinkMetadata, linkCrossFileGraph } from './graph-linker.js';
import {
  AST_CACHE_VERSION,
  DEFAULT_EXCLUDE_DIRS,
  type FileExtractionBundle,
  extractSingleFile,
  mergeDbEntities,
} from './scan-helpers.js';

export type ScanPhase =
  | 'walking'
  | 'technology'
  | 'ast'
  | 'db'
  | 'git'
  | 'linking'
  | 'conventions'
  | 'storage'
  | 'llm'
  | 'completed';

export interface ScanProgressEvent {
  phase: ScanPhase;
  percent: number;
  message: string;
  filesProcessed: number;
  totalFiles: number;
}

export interface RunFullScanInput {
  repoId: string;
  projectRoot: string;
  llmMode: LlmMode;
  recencyWindowDays?: number;
  hotspotCommitPrefixes?: string[];
  excludeDirs?: string[];
  onProgress?: (event: ScanProgressEvent) => void;
  buildDirectoryMap?: (
    files: FileNode[],
    edges: CodeEdge[],
    featuredPaths: string[],
  ) => DirectoryMap;
  inspectConventions?: (params: {
    projectRoot: string;
    files: FileNode[];
    symbols: SymbolNode[];
    dbEntities: DbEntity[];
    gitRules: GitRulesSummary;
    currentBranch: string | null;
  }) => Promise<ProjectConventionsSummary>;
}

export interface RunFullScanOutput {
  repoId: string;
  projectRoot: string;
  filesCount: number;
  symbolsCount: number;
  edgesCount: number;
  dbEntitiesCount: number;
  flowsCount: number;
  conflicts: ConflictItem[];
  namingRules: NamingConventionRule[];
  gitRules: GitRulesSummary;
  exemplars: ExemplarItem[];
  verificationProfiles: VerificationProfileItem[];
  architectureSummary: string;
  domainGlossary: Record<string, string>;
  technologyProfile: TechnologyProfile;
  flows: BusinessFlow[];
  syncState: SyncState;
  llmInvoked: boolean;
  cacheHit: boolean;
  astCacheHits?: number;
  directoryMap?: DirectoryMap | null;
  conventions?: ProjectConventionsSummary | null;
  durationMs: number;
}

export class RunFullScanUseCase {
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

  async execute(input: RunFullScanInput): Promise<Result<RunFullScanOutput>> {
    const startMs = Date.now();

    if (!input.projectRoot.trim()) {
      return err(domainError('INVALID_INPUT', 'projectRoot must not be empty.'));
    }

    const exists = await this.workspaceReader.exists(input.projectRoot);
    if (!exists) {
      return err(domainError('NOT_FOUND', `Project root does not exist: ${input.projectRoot}`));
    }

    const emit = (
      phase: ScanPhase,
      percent: number,
      message: string,
      filesProcessed: number,
      totalFiles: number,
    ): void => {
      input.onProgress?.({ phase, percent, message, filesProcessed, totalFiles });
    };

    try {
      emit('walking', 5, 'Scanning workspace files & manifests...', 0, 0);
      const excludeDirs = input.excludeDirs ?? DEFAULT_EXCLUDE_DIRS;
      const [entries, featuredPaths, priorAstCache] = await Promise.all([
        this.workspaceReader.listFiles(input.projectRoot, excludeDirs),
        this.workspaceReader.listFeaturedFiles
          ? this.workspaceReader.listFeaturedFiles(input.projectRoot, excludeDirs)
          : Promise.resolve([]),
        this.workspaceReader.readAstCache
          ? this.workspaceReader.readAstCache(input.projectRoot).catch(() => null)
          : Promise.resolve(null),
      ]);
      const relativePaths = entries.map((e) => e.relativePath);
      const totalFiles = entries.length;

      emit('technology', 10, 'Detecting languages and project technologies...', 0, totalFiles);
      const technologyProfile = await this.projectProfiler.analyzeProject(
        input.projectRoot,
        excludeDirs,
        relativePaths,
      );

      emit('git', 15, 'Mining Git history (Recency, Co-change, Hotspots)...', 0, totalFiles);
      const gitResult = await this.gitMiner.mineRepository(input.projectRoot, relativePaths, {
        recencyWindowDays: input.recencyWindowDays ?? 90,
        hotspotCommitPrefixes: input.hotspotCommitPrefixes ?? ['fix:', 'hotfix:'],
      });

      const [existingFiles, existingConflicts, pathAliases] = await Promise.all([
        this.graphRepository.getFiles(),
        this.graphRepository.getConflicts(),
        this.workspaceReader.readPathAliases
          ? this.workspaceReader.readPathAliases(input.projectRoot)
          : Promise.resolve({}),
      ]);
      const legacyMap = new Map(existingFiles.map((f) => [f.path, f.isLegacy]));
      const validCachedEntries =
        priorAstCache && priorAstCache.version === AST_CACHE_VERSION
          ? (priorAstCache.entries as Record<
              string,
              { contentHash: string; bundle: FileExtractionBundle }
            >)
          : {};

      const nowIso = new Date().toISOString();
      const fileNodes: FileNode[] = [];
      const allSymbols: SymbolNode[] = [];
      const rawEdges: CodeEdge[] = [];
      const allDbEntities: DbEntity[] = [];
      const fileMetaMap = new Map<string, FileLinkMetadata>();
      const filePatternTags = new Map<string, string[]>();
      const nextAstEntries: Record<
        string,
        { contentHash: string; bundle: FileExtractionBundle }
      > = {};
      let astCacheHits = 0;

      const READ_EXTRACT_CONCURRENCY = 24;
      for (let startIdx = 0; startIdx < entries.length; startIdx += READ_EXTRACT_CONCURRENCY) {
        const batch = entries.slice(startIdx, startIdx + READ_EXTRACT_CONCURRENCY);
        const bundles = await Promise.all(
          batch.map(async (entry) => {
            const content = await this.workspaceReader.readFile(input.projectRoot, entry.relativePath);
            const contentHash = this.workspaceReader.hashContent(content);
            const hotspotScore = gitResult.fileHotspotScores[entry.relativePath] ?? 0;
            const isLegacy = legacyMap.get(entry.relativePath) ?? false;
            const cacheKey = entry.relativePath.replace(/\\/g, '/');
            const cached = validCachedEntries[cacheKey];

            if (cached && cached.contentHash === contentHash && cached.bundle) {
              astCacheHits += 1;
              const reused: FileExtractionBundle = {
                ...cached.bundle,
                fileNode: {
                  ...cached.bundle.fileNode,
                  hotspotScore,
                  isLegacy,
                  updatedAt: nowIso,
                },
              };
              nextAstEntries[cacheKey] = { contentHash, bundle: reused };
              return reused;
            }

            const fresh = await extractSingleFile({
              relativePath: entry.relativePath,
              content,
              contentHash,
              hotspotScore,
              isLegacy,
              nowIso,
              languageExtractors: this.languageExtractors,
              dbExtractors: this.dbExtractors,
            });
            nextAstEntries[cacheKey] = { contentHash, bundle: fresh };
            return fresh;
          }),
        );

        for (const bundle of bundles) {
          fileNodes.push(bundle.fileNode);
          allSymbols.push(...bundle.symbols);
          rawEdges.push(...bundle.edges);
          allDbEntities.push(...bundle.dbEntities);
          fileMetaMap.set(bundle.fileNode.path, {
            imports: bundle.imports,
            importBindings: bundle.importBindings,
            reExports: bundle.reExports,
            tableHints: bundle.tableHints,
            symbolTableHints: bundle.symbolTableHints,
            apiCallHints: bundle.apiCallHints,
          });
          if (bundle.patternTags.length > 0) {
            filePatternTags.set(bundle.fileNode.path, bundle.patternTags);
          }
        }

        const processed = Math.min(entries.length, startIdx + batch.length);
        const pct = totalFiles > 0 ? 20 + Math.round((processed / totalFiles) * 38) : 58;
        emit(
          'ast',
          pct,
          `Extracted AST (${processed}/${totalFiles}${astCacheHits > 0 ? `, ${astCacheHits} cached` : ''})`,
          processed,
          totalFiles,
        );
      }

      if (this.workspaceReader.writeAstCache) {
        const snapshot: AstCacheSnapshot<FileExtractionBundle> = {
          version: AST_CACHE_VERSION,
          entries: nextAstEntries,
        };
        await this.workspaceReader.writeAstCache(input.projectRoot, snapshot).catch(() => undefined);
      }

      emit('db', 62, `Merging ${allDbEntities.length} DB entity declarations...`, totalFiles, totalFiles);
      const mergedDbEntities = mergeDbEntities(allDbEntities);

      emit('linking', 68, 'Linking cross-file calls, interfaces & FE-to-BE routes...', totalFiles, totalFiles);
      const linkedEdges = linkCrossFileGraph({
        files: fileNodes,
        symbols: allSymbols,
        rawEdges,
        dbEntities: mergedDbEntities,
        fileMetaMap,
        pathAliases,
      });

      const rawConflicts = detectMultiCategoryConflicts({
        filePatternTags,
        fileRecencyScores: gitResult.fileRecencyScores,
        gitConflicts: gitResult.conflicts,
        existingConflicts,
      });
      const mergedConflicts = autoResolveConflicts(rawConflicts, existingConflicts);

      const autoLegacyResult = detectAutoLegacyFiles({
        files: fileNodes,
        symbols: allSymbols,
        edges: linkedEdges,
        fileRecencyScores: gitResult.fileRecencyScores,
        filePatternTags,
      });
      const cleanedFileNodes = autoLegacyResult.files;

      let directoryMap: DirectoryMap | null = null;
      let conventions: ProjectConventionsSummary | null = null;
      if (input.buildDirectoryMap || input.inspectConventions) {
        emit('conventions', 74, 'Mapping directory layers & inspecting code conventions...', totalFiles, totalFiles);
        if (input.buildDirectoryMap) {
          directoryMap = input.buildDirectoryMap(cleanedFileNodes, linkedEdges, featuredPaths);
        }
        if (input.inspectConventions) {
          conventions = await input.inspectConventions({
            projectRoot: input.projectRoot,
            files: cleanedFileNodes,
            symbols: allSymbols,
            dbEntities: mergedDbEntities,
            gitRules: gitResult.gitRules,
            currentBranch: gitResult.currentBranch,
          });
        }
      }

      const existingRules = await this.graphRepository.getLearnedRules();

      emit('llm', 82, `Synthesizing business flows (${input.llmMode})...`, totalFiles, totalFiles);
      const synthesis = await this.llmSynthesizer.synthesize({
        projectRoot: input.projectRoot,
        mode: input.llmMode,
        files: cleanedFileNodes,
        symbols: allSymbols,
        edges: linkedEdges,
        dbEntities: mergedDbEntities,
      });

      if (this.buildBusinessCapabilities) {
        try {
          technologyProfile.businessCapabilities = await this.buildBusinessCapabilities({
            projectRoot: input.projectRoot,
            technologyProfile,
            flows: synthesis.flows,
            dbEntities: mergedDbEntities,
          });
        } catch {
          // business capability summary is best-effort and must never fail a scan
        }
      }

      const syncState: SyncState = {
        repoId: input.repoId,
        currentBranch: gitResult.currentBranch,
        lastIndexedSha: gitResult.headSha,
        lastSyncedAt: new Date().toISOString(),
      };

      emit('storage', 92, 'Persisting Knowledge Graph & FTS5 index atomically...', totalFiles, totalFiles);
      if (this.graphRepository.replaceFullScanSnapshot) {
        await this.graphRepository.replaceFullScanSnapshot({
          files: cleanedFileNodes,
          symbols: allSymbols,
          edges: linkedEdges,
          dbEntities: mergedDbEntities,
          coChanges: gitResult.coChanges,
          conflicts: mergedConflicts,
          learnedRules: existingRules,
          flows: synthesis.flows,
          technologyProfile,
          syncState,
        });
      } else {
        await this.graphRepository.clearAll();
        await this.graphRepository.upsertFiles(cleanedFileNodes);
        await this.graphRepository.upsertSymbols(allSymbols);
        await this.graphRepository.upsertEdges(linkedEdges);
        await this.graphRepository.upsertDbEntities(mergedDbEntities);
        await this.graphRepository.upsertCoChanges(gitResult.coChanges);
        await this.graphRepository.upsertConflicts(mergedConflicts);
        for (const rule of existingRules) {
          await this.graphRepository.insertLearnedRule(rule);
        }
        await this.graphRepository.upsertBusinessFlows(synthesis.flows);
        await this.graphRepository.saveTechnologyProfile(technologyProfile);
        await this.graphRepository.saveSyncState(syncState);
      }

      const verificationProfiles = await this.workspaceReader.detectVerificationProfiles(
        input.projectRoot,
      );

      emit('completed', 100, 'Full scan completed.', totalFiles, totalFiles);

      return ok({
        repoId: input.repoId,
        projectRoot: input.projectRoot,
        filesCount: cleanedFileNodes.length,
        symbolsCount: allSymbols.length,
        edgesCount: linkedEdges.length,
        dbEntitiesCount: mergedDbEntities.length,
        flowsCount: synthesis.flows.length,
        conflicts: mergedConflicts,
        namingRules: gitResult.namingRules,
        gitRules: gitResult.gitRules,
        exemplars: synthesis.exemplars,
        verificationProfiles,
        architectureSummary: synthesis.architectureSummary,
        domainGlossary: synthesis.domainGlossary,
        technologyProfile,
        flows: synthesis.flows,
        syncState,
        llmInvoked: synthesis.llmInvoked,
        cacheHit: synthesis.cacheHit,
        astCacheHits,
        directoryMap,
        conventions,
        durationMs: Date.now() - startMs,
      });
    } catch (cause) {
      return err(
        domainError(
          'EXTRACTION_ERROR',
          cause instanceof Error ? cause.message : 'Full scan failed unexpectedly.',
          cause,
        ),
      );
    }
  }
}

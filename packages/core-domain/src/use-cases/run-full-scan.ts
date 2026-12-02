import type {
  CodeEdge,
  ConflictItem,
  DbEntity,
  FileNode,
  SymbolNode,
  SyncState,
} from '../entities/graph.js';
import type { TechnologyProfile } from '../entities/technology-profile.js';
import type {
  BusinessFlow,
  ExemplarItem,
  GitRulesSummary,
  NamingConventionRule,
  VerificationProfileItem,
} from '../entities/knowledge.js';
import { domainError, err, ok, type Result } from '../entities/result.js';
import type { IDbExtractor } from '../ports/db-extractor.js';
import type { IGitMiner } from '../ports/git-miner.js';
import type { IGraphRepository } from '../ports/graph-repository.js';
import type { ILanguageExtractor } from '../ports/language-extractor.js';
import type { ILlmSynthesizer, LlmMode } from '../ports/llm-synthesizer.js';
import type { IProjectProfiler } from '../ports/project-profiler.js';
import type { IWorkspaceReader } from '../ports/workspace-reader.js';
import { detectMultiCategoryConflicts } from './conflict-detector.js';
import { type FileLinkMetadata, linkCrossFileGraph } from './graph-linker.js';
import { DEFAULT_EXCLUDE_DIRS, extractSingleFile, mergeDbEntities } from './scan-helpers.js';

export type ScanPhase =
  'walking' | 'technology' | 'ast' | 'db' | 'git' | 'storage' | 'llm' | 'completed';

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
      emit('walking', 5, 'Scanning workspace files...', 0, 0);
      const excludeDirs = input.excludeDirs ?? DEFAULT_EXCLUDE_DIRS;
      const entries = await this.workspaceReader.listFiles(input.projectRoot, excludeDirs);
      const relativePaths = entries.map((e) => e.relativePath);
      const totalFiles = entries.length;

      emit('technology', 10, 'Detecting languages and project technologies...', 0, totalFiles);
      const technologyProfile = await this.projectProfiler.analyzeProject(
        input.projectRoot,
        excludeDirs,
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

      const nowIso = new Date().toISOString();
      const fileNodes: FileNode[] = [];
      const allSymbols: SymbolNode[] = [];
      const rawEdges: CodeEdge[] = [];
      const allDbEntities: DbEntity[] = [];
      const fileMetaMap = new Map<string, FileLinkMetadata>();
      const filePatternTags = new Map<string, string[]>();

      for (let idx = 0; idx < entries.length; idx++) {
        const entry = entries[idx];
        if (!entry) continue;

        const content = await this.workspaceReader.readFile(input.projectRoot, entry.relativePath);
        const contentHash = this.workspaceReader.hashContent(content);
        const hotspotScore = gitResult.fileHotspotScores[entry.relativePath] ?? 0;
        const isLegacy = legacyMap.get(entry.relativePath) ?? false;

        const bundle = await extractSingleFile({
          relativePath: entry.relativePath,
          content,
          contentHash,
          hotspotScore,
          isLegacy,
          nowIso,
          languageExtractors: this.languageExtractors,
          dbExtractors: this.dbExtractors,
        });

        fileNodes.push(bundle.fileNode);
        allSymbols.push(...bundle.symbols);
        rawEdges.push(...bundle.edges);
        allDbEntities.push(...bundle.dbEntities);
        fileMetaMap.set(bundle.fileNode.path, {
          imports: bundle.imports,
          importBindings: bundle.importBindings,
          tableHints: bundle.tableHints,
        });
        if (bundle.patternTags.length > 0) {
          filePatternTags.set(bundle.fileNode.path, bundle.patternTags);
        }

        if (idx % 20 === 0 || idx === entries.length - 1) {
          const pct = totalFiles > 0 ? 20 + Math.round(((idx + 1) / totalFiles) * 45) : 65;
          emit(
            'ast',
            pct,
            `Extracted AST & DB metadata (${idx + 1}/${totalFiles})`,
            idx + 1,
            totalFiles,
          );
        }
      }

      const mergedDbEntities = mergeDbEntities(allDbEntities);

      const linkedEdges = linkCrossFileGraph({
        files: fileNodes,
        symbols: allSymbols,
        rawEdges,
        dbEntities: mergedDbEntities,
        fileMetaMap,
        pathAliases,
      });

      const mergedConflicts = detectMultiCategoryConflicts({
        filePatternTags,
        fileRecencyScores: gitResult.fileRecencyScores,
        gitConflicts: gitResult.conflicts,
        existingConflicts,
      });

      emit('storage', 70, 'Persisting Knowledge Graph & FTS5 index...', totalFiles, totalFiles);
      const existingRules = await this.graphRepository.getLearnedRules();
      await this.graphRepository.clearAll();
      await this.graphRepository.upsertFiles(fileNodes);
      await this.graphRepository.upsertSymbols(allSymbols);
      await this.graphRepository.upsertEdges(linkedEdges);
      await this.graphRepository.upsertDbEntities(mergedDbEntities);
      await this.graphRepository.upsertCoChanges(gitResult.coChanges);
      await this.graphRepository.upsertConflicts(mergedConflicts);
      for (const rule of existingRules) {
        await this.graphRepository.insertLearnedRule(rule);
      }

      emit('llm', 82, `Synthesizing business flows (${input.llmMode})...`, totalFiles, totalFiles);
      const synthesis = await this.llmSynthesizer.synthesize({
        projectRoot: input.projectRoot,
        mode: input.llmMode,
        files: fileNodes,
        symbols: allSymbols,
        edges: linkedEdges,
        dbEntities: mergedDbEntities,
      });

      await this.graphRepository.upsertBusinessFlows(synthesis.flows);
      await this.graphRepository.saveTechnologyProfile(technologyProfile);

      const syncState: SyncState = {
        repoId: input.repoId,
        currentBranch: gitResult.currentBranch,
        lastIndexedSha: gitResult.headSha,
        lastSyncedAt: new Date().toISOString(),
      };
      await this.graphRepository.saveSyncState(syncState);

      const verificationProfiles = await this.workspaceReader.detectVerificationProfiles(
        input.projectRoot,
      );

      emit('completed', 100, 'Full scan completed.', totalFiles, totalFiles);

      return ok({
        repoId: input.repoId,
        projectRoot: input.projectRoot,
        filesCount: fileNodes.length,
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

import { describe, expect, it } from 'vitest';
import type {
  CodeEdge,
  CoChangePair,
  ConflictItem,
  DbEntity,
  FileNode,
  SymbolNode,
  SyncState,
} from '../../entities/graph.js';
import type { BusinessFlow, LearnedRule } from '../../entities/knowledge.js';
import type { TechnologyProfile } from '../../entities/technology-profile.js';
import type { IDbExtractor } from '../../ports/db-extractor.js';
import type { IGitMiner } from '../../ports/git-miner.js';
import type { IGraphRepository, SubgraphTraversalResult } from '../../ports/graph-repository.js';
import type { ILanguageExtractor } from '../../ports/language-extractor.js';
import type { ILlmSynthesizer } from '../../ports/llm-synthesizer.js';
import type { IProjectProfiler } from '../../ports/project-profiler.js';
import type { AstCacheSnapshot, IWorkspaceReader } from '../../ports/workspace-reader.js';
import { RunFullScanUseCase, type ScanPhase } from '../run-full-scan.js';

class CacheAwareWorkspaceReader implements IWorkspaceReader {
  private cache: AstCacheSnapshot | null = null;
  constructor(private readonly files: Record<string, string>) {}

  async exists(): Promise<boolean> {
    return true;
  }

  async listFiles(): Promise<Array<{ relativePath: string; absolutePath: string }>> {
    return Object.keys(this.files).map((relativePath) => ({
      relativePath,
      absolutePath: `/repo/${relativePath}`,
    }));
  }

  async listFeaturedFiles(): Promise<string[]> {
    return ['package.json'];
  }

  async readAstCache(): Promise<AstCacheSnapshot | null> {
    return this.cache;
  }

  async writeAstCache(_rootDir: string, snapshot: AstCacheSnapshot): Promise<void> {
    this.cache = snapshot;
  }

  async readFile(_rootDir: string, relativePath: string): Promise<string> {
    return this.files[relativePath] ?? '';
  }

  hashContent(content: string): string {
    return `hash:${content.length}:${content}`;
  }

  async detectVerificationProfiles() {
    return [];
  }
}

class MemoryScanRepository implements IGraphRepository {
  files: FileNode[] = [];
  symbols: SymbolNode[] = [];
  edges: CodeEdge[] = [];

  async upsertFiles(files: FileNode[]) {
    this.files = files;
  }
  async deleteFiles() {}
  async getFiles() {
    return this.files;
  }
  async markFilesLegacy() {}
  async replaceFileSymbols() {}
  async upsertSymbols(symbols: SymbolNode[]) {
    this.symbols = symbols;
  }
  async getSymbolsByFiles() {
    return [];
  }
  async getAllSymbols() {
    return this.symbols;
  }
  async searchSymbolsFts() {
    return [];
  }
  async replaceFileOutgoingEdges() {}
  async upsertEdges(edges: CodeEdge[]) {
    this.edges = edges;
  }
  async getAllEdges() {
    return this.edges;
  }
  async traverseSubgraphBfs(): Promise<SubgraphTraversalResult> {
    return { symbols: [], edges: [], visitedFiles: [], excludedLegacyFilesCount: 0 };
  }
  async upsertDbEntities() {}
  async getDbEntities(): Promise<DbEntity[]> {
    return [];
  }
  async upsertCoChanges(_pairs: CoChangePair[]) {}
  async getStrongCoChanges() {
    return [];
  }
  async upsertBusinessFlows() {}
  async getBusinessFlows(): Promise<BusinessFlow[]> {
    return [];
  }
  async updateBusinessFlow() {
    return null;
  }
  async upsertConflicts(_conflicts: ConflictItem[]) {}
  async getConflicts(): Promise<ConflictItem[]> {
    return [];
  }
  async resolveConflict() {
    return null;
  }
  async insertLearnedRule(rule: LearnedRule) {
    return rule;
  }
  async getLearnedRules() {
    return [];
  }
  async updateLearnedRuleStatus() {
    return null;
  }
  async getSyncState(): Promise<SyncState | null> {
    return null;
  }
  async saveSyncState() {}
  async getTechnologyProfile(): Promise<TechnologyProfile | null> {
    return null;
  }
  async saveTechnologyProfile() {}
  async clearAll() {}
  async getStats() {
    return {
      filesCount: this.files.length,
      symbolsCount: this.symbols.length,
      edgesCount: this.edges.length,
      dbEntitiesCount: 0,
      flowsCount: 0,
      pendingConflictsCount: 0,
      pendingRulesCount: 0,
    };
  }
}

describe('RunFullScanUseCase (phases + AST content-hash cache)', () => {
  it('emits linking & conventions phases and hits AST cache on unchanged rescan', async () => {
    let extractorCalls = 0;
    const countingExtractor: ILanguageExtractor = {
      id: 'ts',
      supportsFile: (p) => p.endsWith('.ts'),
      extract: async (filePath) => {
        extractorCalls += 1;
        return {
          language: 'typescript',
          roleTag: 'service',
          symbols: [
            {
              id: `${filePath}::run`,
              filePath,
              name: 'run',
              kind: 'function',
              signature: 'function run()',
              startLine: 1,
              endLine: 3,
              exported: true,
            },
          ],
          edges: [],
          imports: [],
        };
      },
    };

    const dbExtractor: IDbExtractor = { supportsFile: () => false, extract: async () => [] };
    const gitMiner: IGitMiner = {
      mineRepository: async () => ({
        currentBranch: 'main',
        headSha: 'abc123',
        coChanges: [],
        fileHotspotScores: {},
        fileRecencyScores: {},
        namingRules: [],
        gitRules: {
          branchPatterns: ['feat/<name>'],
          commitMessageRegex: '^feat:',
          commitTypes: ['feat'],
          prChecklist: [],
        },
        conflicts: [],
      }),
      getDiffSince: async () => ({ currentBranch: 'main', headSha: 'abc123', entries: [] }),
    };
    const llmSynthesizer: ILlmSynthesizer = {
      synthesize: async () => ({
        architectureSummary: 'Summary',
        domainGlossary: {},
        flows: [],
        exemplars: [],
        llmInvoked: false,
        cacheHit: false,
      }),
    };
    const profiler: IProjectProfiler = {
      analyzeProject: async () => ({
        detectedAt: new Date().toISOString(),
        sourceFilesCount: 1,
        parserSupportedFilesCount: 1,
        findings: [],
        warnings: [],
      }),
    };

    const workspace = new CacheAwareWorkspaceReader({ 'src/service.ts': 'export function run() {}' });
    const repo = new MemoryScanRepository();
    const useCase = new RunFullScanUseCase(
      workspace,
      repo,
      [countingExtractor],
      [dbExtractor],
      gitMiner,
      llmSynthesizer,
      profiler,
    );

    const seenPhases: ScanPhase[] = [];
    const first = await useCase.execute({
      repoId: 'r1',
      projectRoot: '/repo',
      llmMode: 'deterministic-only',
      onProgress: (e) => seenPhases.push(e.phase),
      buildDirectoryMap: (files) => ({
        indexedFilesCount: files.length,
        directoryCount: 1,
        directories: [],
      }),
    });

    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(extractorCalls).toBe(1);
    expect(first.value.astCacheHits).toBe(0);
    expect(seenPhases).toContain('linking');
    expect(seenPhases).toContain('conventions');
    expect(first.value.directoryMap?.indexedFilesCount).toBe(1);

    const second = await useCase.execute({
      repoId: 'r1',
      projectRoot: '/repo',
      llmMode: 'deterministic-only',
    });

    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(extractorCalls).toBe(1);
    expect(second.value.astCacheHits).toBe(1);
  });
});

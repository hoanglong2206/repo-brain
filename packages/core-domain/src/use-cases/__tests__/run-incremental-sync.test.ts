import { describe, expect, it } from 'vitest';
import type {
  BusinessFlow,
  CodeEdge,
  CoChangePair,
  ConflictItem,
  DbEntity,
  FileNode,
  LearnedRule,
  RepoStats,
  SymbolNode,
  SyncState,
  TechnologyProfile,
} from '../../entities/index.js';
import type {
  AstExtractionResult,
  GitDiffEntry,
  IGitMiner,
  IGraphRepository,
  ILanguageExtractor,
  ILlmSynthesizer,
  IProjectProfiler,
  IWorkspaceReader,
  LlmSynthesisInput,
  LlmSynthesisResult,
  SubgraphTraversalResult,
} from '../../ports/index.js';
import { RunIncrementalSyncUseCase } from '../run-incremental-sync.js';

class StubWorkspaceReader implements IWorkspaceReader {
  files = new Map<string, string>();
  async exists(targetPath: string): Promise<boolean> {
    const clean = targetPath.replace(/^\/repo\//, '');
    return this.files.has(clean);
  }
  async listFiles(): Promise<never[]> {
    return [];
  }
  async readFile(_rootDir: string, relativePath: string): Promise<string> {
    return this.files.get(relativePath) ?? '';
  }
  hashContent(content: string): string {
    return `len_${content.length}`;
  }
  async detectVerificationProfiles(): Promise<never[]> {
    return [];
  }
}

class InMemorySyncRepository implements IGraphRepository {
  files: FileNode[] = [];
  symbols: SymbolNode[] = [];
  edges: CodeEdge[] = [];
  dbEntities: DbEntity[] = [];
  flows: BusinessFlow[] = [];
  syncState: SyncState | null = null;
  technologyProfile: TechnologyProfile | null = null;

  async upsertFiles(files: FileNode[]): Promise<void> {
    for (const file of files) {
      this.files = [...this.files.filter((f) => f.path !== file.path), file];
    }
  }
  async deleteFiles(paths: string[]): Promise<void> {
    const set = new Set(paths);
    this.files = this.files.filter((f) => !set.has(f.path));
    this.symbols = this.symbols.filter((s) => !set.has(s.filePath));
  }
  async getFiles(): Promise<FileNode[]> {
    return this.files;
  }
  async markFilesLegacy(): Promise<void> {}
  async replaceFileSymbols(filePath: string, symbols: SymbolNode[]): Promise<void> {
    this.symbols = [...this.symbols.filter((s) => s.filePath !== filePath), ...symbols];
  }
  async upsertSymbols(): Promise<void> {}
  async getSymbolsByFiles(filePaths: string[]): Promise<SymbolNode[]> {
    const set = new Set(filePaths);
    return this.symbols.filter((s) => set.has(s.filePath));
  }
  async getAllSymbols(): Promise<SymbolNode[]> {
    return this.symbols;
  }
  async searchSymbolsFts(): Promise<SymbolNode[]> {
    return [];
  }
  async replaceFileOutgoingEdges(sourceFilePath: string, edges: CodeEdge[]): Promise<void> {
    this.edges = [
      ...this.edges.filter((e) => !e.sourceId.startsWith(`${sourceFilePath}::`)),
      ...edges,
    ];
  }
  async upsertEdges(): Promise<void> {}
  async getAllEdges(): Promise<CodeEdge[]> {
    return this.edges;
  }
  async traverseSubgraphBfs(): Promise<SubgraphTraversalResult> {
    return { symbols: [], edges: [], visitedFiles: [], excludedLegacyFilesCount: 0 };
  }
  async upsertDbEntities(entities: DbEntity[]): Promise<void> {
    this.dbEntities.push(...entities);
  }
  async getDbEntities(): Promise<DbEntity[]> {
    return this.dbEntities;
  }
  async upsertCoChanges(): Promise<void> {}
  async getStrongCoChanges(): Promise<CoChangePair[]> {
    return [];
  }
  async upsertBusinessFlows(flows: BusinessFlow[]): Promise<void> {
    for (const flow of flows) {
      this.flows = [...this.flows.filter((f) => f.id !== flow.id), flow];
    }
  }
  async getBusinessFlows(): Promise<BusinessFlow[]> {
    return this.flows;
  }
  async deleteBusinessFlowsByEntryFiles(filePaths: string[]): Promise<void> {
    this.flows = this.flows.filter(
      (flow) => !flow.entryPointId || !filePaths.some((fp) => flow.entryPointId!.startsWith(`${fp}::`)),
    );
  }
  async updateBusinessFlow(): Promise<BusinessFlow | null> {
    return null;
  }
  async upsertConflicts(): Promise<void> {}
  async getConflicts(): Promise<ConflictItem[]> {
    return [];
  }
  async resolveConflict(): Promise<ConflictItem | null> {
    return null;
  }
  async insertLearnedRule(rule: LearnedRule): Promise<LearnedRule> {
    return rule;
  }
  async getLearnedRules(): Promise<LearnedRule[]> {
    return [];
  }
  async updateLearnedRuleStatus(): Promise<LearnedRule | null> {
    return null;
  }
  async getSyncState(repoId: string): Promise<SyncState | null> {
    return this.syncState?.repoId === repoId ? this.syncState : null;
  }
  async saveSyncState(state: SyncState): Promise<void> {
    this.syncState = state;
  }
  async getTechnologyProfile(): Promise<TechnologyProfile | null> {
    return this.technologyProfile;
  }
  async saveTechnologyProfile(profile: TechnologyProfile): Promise<void> {
    this.technologyProfile = profile;
  }
  async clearAll(): Promise<void> {}
  async getStats(): Promise<RepoStats> {
    return {
      filesCount: this.files.length,
      symbolsCount: this.symbols.length,
      edgesCount: this.edges.length,
      dbEntitiesCount: this.dbEntities.length,
      flowsCount: this.flows.length,
      pendingConflictsCount: 0,
      pendingRulesCount: 0,
    };
  }
}

class StubExtractor implements ILanguageExtractor {
  readonly id = 'stub-ts';
  supportsFile(filePath: string): boolean {
    return filePath.endsWith('.ts');
  }
  async extract(filePath: string, content: string): Promise<AstExtractionResult> {
    const match = /export function ([a-zA-Z0-9_]+\([^)]*\))/.exec(content);
    const sig = match?.[1] ?? 'noop()';
    const name = sig.split('(')[0] ?? 'noop';
    return {
      language: 'typescript',
      roleTag: filePath.includes('order') ? 'service' : 'module',
      symbols: [
        {
          id: `${filePath}::${name}`,
          filePath,
          name,
          kind: 'function',
          signature: `export function ${sig}`,
          startLine: 1,
          endLine: 5,
          exported: true,
        },
      ],
      edges: [],
      imports: [],
    };
  }
}

describe('RunIncrementalSyncUseCase', () => {
  const setup = (diffEntries: GitDiffEntry[]) => {
    const workspaceReader = new StubWorkspaceReader();
    const repo = new InMemorySyncRepository();
    const calls: LlmSynthesisInput[] = [];
    const llm: ILlmSynthesizer = {
      async synthesize(input): Promise<LlmSynthesisResult> {
        calls.push(input);
        return {
          architectureSummary: 'Updated order flow',
          domainGlossary: {},
          flows: [
            {
              id: 'flow_orders',
              name: 'Order Flow',
              domain: 'orders',
              entryPointId: null,
              pathNodes: input.files.map((f) => f.path),
              summary: 'Selective order flow',
              verified: false,
            },
          ],
          exemplars: [],
          cacheHit: false,
          llmInvoked: true,
        };
      },
    };
    const gitMiner: IGitMiner = {
      async mineRepository() {
        throw new Error('not needed');
      },
      async getDiffSince() {
        return { currentBranch: 'main', headSha: 'sha_2', entries: diffEntries };
      },
    };
    const projectProfiler: IProjectProfiler = {
      async analyzeProject() {
        return {
          detectedAt: '2026-11-30T00:00:00.000Z',
          sourceFilesCount: 1,
          parserSupportedFilesCount: 1,
          findings: [
            {
              category: 'language',
              name: 'TypeScript',
              confidence: 0.99,
              evidencePaths: ['src/orders/order-service.ts'],
              fileCount: 1,
              parserSupported: true,
            },
          ],
          warnings: [],
        };
      },
    };

    repo.syncState = {
      repoId: 'r1',
      currentBranch: 'main',
      lastIndexedSha: 'sha_1',
      lastSyncedAt: '2026-01-01T00:00:00Z',
    };
    repo.files = [
      {
        path: 'src/orders/order-service.ts',
        lang: 'typescript',
        contentHash: 'old',
        roleTag: 'service',
        isLegacy: false,
        hotspotScore: 0.1,
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        path: 'src/orders/order-types.ts',
        lang: 'typescript',
        contentHash: 't1',
        roleTag: 'module',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        path: 'src/billing/invoice-service.ts',
        lang: 'typescript',
        contentHash: 'b1',
        roleTag: 'service',
        isLegacy: false,
        hotspotScore: 0.2,
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];
    repo.symbols = [
      {
        id: 'src/orders/order-service.ts::createOrder',
        filePath: 'src/orders/order-service.ts',
        name: 'createOrder',
        kind: 'function',
        signature: 'export function createOrder(id: string)',
        startLine: 1,
        endLine: 5,
        exported: true,
      },
      {
        id: 'src/orders/order-types.ts::OrderInput',
        filePath: 'src/orders/order-types.ts',
        name: 'OrderInput',
        kind: 'interface',
        signature: 'interface OrderInput',
        startLine: 1,
        endLine: 3,
        exported: true,
      },
      {
        id: 'src/billing/invoice-service.ts::createInvoice',
        filePath: 'src/billing/invoice-service.ts',
        name: 'createInvoice',
        kind: 'function',
        signature: 'export function createInvoice()',
        startLine: 1,
        endLine: 5,
        exported: true,
      },
    ];
    repo.flows = [
      {
        id: 'flow_billing',
        name: 'Billing Flow',
        domain: 'billing',
        entryPointId: null,
        pathNodes: ['src/billing/invoice-service.ts'],
        summary: 'Existing billing flow',
        verified: true,
      },
    ];

    const useCase = new RunIncrementalSyncUseCase(
      workspaceReader,
      repo,
      [new StubExtractor()],
      [],
      gitMiner,
      llm,
      projectProfiler,
    );

    return { workspaceReader, repo, calls, useCase };
  };

  it('skips LLM synthesis when only private body or comments changed', async () => {
    const { workspaceReader, repo, calls, useCase } = setup([
      { status: 'modified', filePath: 'src/orders/order-service.ts' },
    ]);
    workspaceReader.files.set(
      'src/orders/order-service.ts',
      '// internal refactor comment\nexport function createOrder(id: string) { return id; }',
    );

    const res = await useCase.execute({
      repoId: 'r1',
      projectRoot: '/repo',
      llmMode: 'ollama-local',
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.semanticChangeDetected).toBe(false);
      expect(res.value.llmInvoked).toBe(false);
    }
    expect(calls).toHaveLength(0);
    expect(repo.technologyProfile?.findings[0]?.name).toBe('TypeScript');
  });

  it('selectively sends only changed domain and 1-hop neighbors when semantic signature changes', async () => {
    const { workspaceReader, repo, calls, useCase } = setup([
      { status: 'modified', filePath: 'src/orders/order-service.ts' },
    ]);
    workspaceReader.files.set(
      'src/orders/order-service.ts',
      'export function createOrder(id: string, currency: string) { return id + currency; }',
    );

    const res = await useCase.execute({
      repoId: 'r1',
      projectRoot: '/repo',
      llmMode: 'ollama-local',
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.semanticChangeDetected).toBe(true);
      expect(res.value.llmInvoked).toBe(true);
    }
    expect(calls).toHaveLength(1);
    const synthInput = calls[0]!;
    expect(synthInput.scopedFilePaths).toEqual(['src/orders/order-service.ts']);
    expect(synthInput.files.map((f) => f.path)).toEqual([
      'src/orders/order-types.ts',
      'src/orders/order-service.ts',
    ]);
    expect(synthInput.files.map((f) => f.path)).not.toContain('src/billing/invoice-service.ts');
    // Pre-existing flows from unaffected domains remain intact in the repository
    expect(repo.flows.map((f) => f.id)).toEqual(
      expect.arrayContaining(['flow_billing', 'flow_orders']),
    );
  });

  it('prunes business flows belonging to deleted files during incremental sync', async () => {
    const { workspaceReader, repo, useCase } = setup([
      { status: 'deleted', filePath: 'src/orders/order-service.ts' },
    ]);
    workspaceReader.files.delete('src/orders/order-service.ts');
    repo.flows.push({
      id: 'flow_stale_order',
      name: 'Stale Order Flow',
      domain: 'orders',
      entryPointId: 'src/orders/order-service.ts::createOrder',
      pathNodes: ['src/orders/order-service.ts'],
      summary: 'Old order flow',
      verified: false,
    });

    const res = await useCase.execute({
      repoId: 'r1',
      projectRoot: '/repo',
      llmMode: 'deterministic-only',
    });

    expect(res.ok).toBe(true);
    expect(repo.flows.map((f) => f.id)).not.toContain('flow_stale_order');
    expect(repo.flows.map((f) => f.id)).toContain('flow_billing');
  });
});

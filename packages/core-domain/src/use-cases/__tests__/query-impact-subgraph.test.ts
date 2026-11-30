import { describe, expect, it } from 'vitest';
import type {
  BusinessFlow,
  CodeEdge,
  CoChangePair,
  ConflictItem,
  ConflictResolution,
  DbEntity,
  FileNode,
  LearnedRule,
  LearnedRuleStatus,
  RepoStats,
  SymbolNode,
  SyncState,
  TechnologyProfile,
} from '../../entities/index.js';
import type { IGraphRepository, SubgraphTraversalResult } from '../../ports/index.js';
import { QueryImpactSubgraphUseCase } from '../query-impact-subgraph.js';

class InMemoryGraphRepository implements IGraphRepository {
  files: FileNode[] = [];
  symbols: SymbolNode[] = [];
  edges: CodeEdge[] = [];
  dbEntities: DbEntity[] = [];
  coChanges: CoChangePair[] = [];

  async upsertFiles(files: FileNode[]): Promise<void> {
    this.files.push(...files);
  }
  async deleteFiles(): Promise<void> {}
  async getFiles(options?: { excludeLegacy?: boolean }): Promise<FileNode[]> {
    return options?.excludeLegacy ? this.files.filter((f) => !f.isLegacy) : this.files;
  }
  async markFilesLegacy(): Promise<void> {}
  async replaceFileSymbols(): Promise<void> {}
  async upsertSymbols(symbols: SymbolNode[]): Promise<void> {
    this.symbols.push(...symbols);
  }
  async getSymbolsByFiles(filePaths: string[]): Promise<SymbolNode[]> {
    return this.symbols.filter((s) => filePaths.includes(s.filePath));
  }
  async getAllSymbols(): Promise<SymbolNode[]> {
    return this.symbols;
  }
  async searchSymbolsFts(query: string): Promise<SymbolNode[]> {
    const q = query.toLowerCase();
    return this.symbols.filter(
      (s) => s.name.toLowerCase().includes(q) || s.signature.toLowerCase().includes(q),
    );
  }
  async replaceFileOutgoingEdges(): Promise<void> {}
  async upsertEdges(edges: CodeEdge[]): Promise<void> {
    this.edges.push(...edges);
  }
  async getAllEdges(): Promise<CodeEdge[]> {
    return this.edges;
  }
  async traverseSubgraphBfs(
    seedSymbolIds: string[],
    _depth: number,
    options?: { excludeLegacy?: boolean },
  ): Promise<SubgraphTraversalResult> {
    const legacyPaths = new Set(this.files.filter((f) => f.isLegacy).map((f) => f.path));
    const excludeLegacy = options?.excludeLegacy ?? true;
    let excludedLegacyFilesCount = 0;

    const visitedSymbols: SymbolNode[] = [];
    for (const sym of this.symbols) {
      if (excludeLegacy && legacyPaths.has(sym.filePath)) {
        excludedLegacyFilesCount += 1;
        continue;
      }
      if (
        seedSymbolIds.includes(sym.id) ||
        this.edges.some(
          (e) =>
            (seedSymbolIds.includes(e.sourceId) && e.targetId === sym.id) ||
            (seedSymbolIds.includes(e.targetId) && e.sourceId === sym.id),
        )
      ) {
        visitedSymbols.push(sym);
      }
    }

    return {
      symbols: visitedSymbols,
      edges: this.edges.filter((e) => {
        const target = this.symbols.find((s) => s.id === e.targetId);
        return !(excludeLegacy && target && legacyPaths.has(target.filePath));
      }),
      visitedFiles: Array.from(new Set(visitedSymbols.map((s) => s.filePath))),
      excludedLegacyFilesCount,
    };
  }
  async upsertDbEntities(entities: DbEntity[]): Promise<void> {
    this.dbEntities.push(...entities);
  }
  async getDbEntities(): Promise<DbEntity[]> {
    return this.dbEntities;
  }
  async upsertCoChanges(pairs: CoChangePair[]): Promise<void> {
    this.coChanges.push(...pairs);
  }
  async getStrongCoChanges(filePaths: string[], minConfidence: number): Promise<CoChangePair[]> {
    return this.coChanges.filter(
      (c) =>
        c.confidenceScore > minConfidence &&
        (filePaths.includes(c.fileA) || filePaths.includes(c.fileB)),
    );
  }
  async upsertBusinessFlows(): Promise<void> {}
  async getBusinessFlows(): Promise<BusinessFlow[]> {
    return [];
  }
  async updateBusinessFlow(): Promise<BusinessFlow | null> {
    return null;
  }
  async upsertConflicts(): Promise<void> {}
  async getConflicts(): Promise<ConflictItem[]> {
    return [];
  }
  async resolveConflict(_id: string, _res: ConflictResolution): Promise<ConflictItem | null> {
    return null;
  }
  async insertLearnedRule(rule: LearnedRule): Promise<LearnedRule> {
    return rule;
  }
  async getLearnedRules(): Promise<LearnedRule[]> {
    return [];
  }
  async updateLearnedRuleStatus(
    _id: string,
    _status: LearnedRuleStatus,
  ): Promise<LearnedRule | null> {
    return null;
  }
  async getSyncState(): Promise<SyncState | null> {
    return null;
  }
  async saveSyncState(): Promise<void> {}
  async getTechnologyProfile(): Promise<TechnologyProfile | null> {
    return null;
  }
  async saveTechnologyProfile(): Promise<void> {}
  async clearAll(): Promise<void> {}
  async getStats(): Promise<RepoStats> {
    return {
      filesCount: this.files.length,
      symbolsCount: this.symbols.length,
      edgesCount: this.edges.length,
      dbEntitiesCount: this.dbEntities.length,
      flowsCount: 0,
      pendingConflictsCount: 0,
      pendingRulesCount: 0,
    };
  }
}

describe('QueryImpactSubgraphUseCase', () => {
  it('excludes legacy_ignore files, surfaces hotspot warnings, and enforces Token Budget Guard', async () => {
    const repo = new InMemoryGraphRepository();
    const now = new Date().toISOString();

    repo.files = [
      {
        path: 'src/billing/invoice-service.ts',
        lang: 'typescript',
        contentHash: 'a',
        roleTag: 'service',
        isLegacy: false,
        hotspotScore: 0.72,
        updatedAt: now,
      },
      {
        path: 'src/legacy/old-invoice.ts',
        lang: 'typescript',
        contentHash: 'b',
        roleTag: 'service',
        isLegacy: true,
        hotspotScore: 0.9,
        updatedAt: now,
      },
      ...Array.from({ length: 20 }, (_, i) => ({
        path: `src/billing/helper-${i}.ts`,
        lang: 'typescript',
        contentHash: `h${i}`,
        roleTag: 'module',
        isLegacy: false,
        hotspotScore: 0.05,
        updatedAt: now,
      })),
    ];

    repo.symbols = [
      {
        id: 'src/billing/invoice-service.ts::createInvoice',
        filePath: 'src/billing/invoice-service.ts',
        name: 'createInvoice',
        kind: 'function',
        signature: 'function createInvoice(orderId: string, amount: number): Promise<Invoice>',
        startLine: 1,
        endLine: 30,
        exported: true,
      },
      {
        id: 'src/legacy/old-invoice.ts::createInvoiceLegacy',
        filePath: 'src/legacy/old-invoice.ts',
        name: 'createInvoiceLegacy',
        kind: 'function',
        signature: 'function createInvoiceLegacy(legacyPayload: any): void',
        startLine: 1,
        endLine: 50,
        exported: true,
      },
      ...Array.from({ length: 20 }, (_, i) => ({
        id: `src/billing/helper-${i}.ts::computeStep${i}`,
        filePath: `src/billing/helper-${i}.ts`,
        name: `computeStep${i}`,
        kind: 'function' as const,
        signature: `function computeStep${i}(payload: VeryLongTypedContextObjectWithManyFields_${i}): Promise<ResultRecord_${i}>`,
        startLine: 1,
        endLine: 20,
        exported: true,
      })),
    ];

    repo.edges = Array.from({ length: 20 }, (_, i) => ({
      sourceId: 'src/billing/invoice-service.ts::createInvoice',
      targetId: `src/billing/helper-${i}.ts::computeStep${i}`,
      edgeType: 'CALLS' as const,
      weight: 1,
    }));

    repo.coChanges = [
      {
        fileA: 'src/billing/invoice-service.ts',
        fileB: 'src/legacy/old-invoice.ts',
        coCommitCount: 5,
        confidenceScore: 0.95,
        lastSeenAt: now,
      },
    ];

    const useCase = new QueryImpactSubgraphUseCase(repo);
    const result = await useCase.execute({
      query: 'createInvoice',
      entryFiles: ['src/billing/invoice-service.ts', 'src/legacy/old-invoice.ts'],
      depth: 2,
      maxTokens: 250,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // legacy_ignore files must never appear in returned files or symbols
    expect(result.value.files).not.toContain('src/legacy/old-invoice.ts');
    expect(result.value.symbols.map((s) => s.name)).not.toContain('createInvoiceLegacy');
    expect(result.value.excludedLegacyFilesCount).toBeGreaterThan(0);

    // Hotspot warning must be emitted for invoice-service.ts (0.72 >= 0.4)
    expect(result.value.hotspotWarnings).toHaveLength(1);
    expect(result.value.hotspotWarnings[0]?.filePath).toBe('src/billing/invoice-service.ts');

    // Token Budget Guard must truncate within maxTokens
    expect(result.value.truncated).toBe(true);
    expect(result.value.estimatedTokens).toBeLessThanOrEqual(250);
    expect(result.value.symbols.length).toBeLessThan(repo.symbols.length);
    // Entry/seed symbol must be preserved first
    expect(result.value.symbols[0]?.name).toBe('createInvoice');
  });

  it('applies Hybrid Ranking (roleTag, hop distance, co-change, FTS5 BM25) over alphabetical path order when truncating', async () => {
    const repo = new InMemoryGraphRepository();
    const now = new Date().toISOString();

    repo.files = [
      {
        path: 'src/orders/a-peripheral.test.ts',
        lang: 'typescript',
        contentHash: 't1',
        roleTag: 'test',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: now,
      },
      {
        path: 'src/orders/z-order-controller.ts',
        lang: 'typescript',
        contentHash: 'c1',
        roleTag: 'controller',
        isLegacy: false,
        hotspotScore: 0.1,
        updatedAt: now,
      },
      {
        path: 'src/orders/z-order-service.ts',
        lang: 'typescript',
        contentHash: 's1',
        roleTag: 'service',
        isLegacy: false,
        hotspotScore: 0.1,
        updatedAt: now,
      },
    ];

    repo.symbols = [
      {
        id: 'src/orders/z-order-service.ts::createOrder',
        filePath: 'src/orders/z-order-service.ts',
        name: 'createOrder',
        kind: 'function',
        signature: 'export function createOrder(userId: string): Promise<Order>',
        startLine: 1,
        endLine: 20,
        exported: true,
      },
      {
        id: 'src/orders/a-peripheral.test.ts::testOrderHelper',
        filePath: 'src/orders/a-peripheral.test.ts',
        name: 'testOrderHelper',
        kind: 'function',
        signature: `function testOrderHelper(${'mockField: string, '.repeat(36)}flag: boolean): void`,
        startLine: 1,
        endLine: 25,
        exported: false,
      },
      {
        id: 'src/orders/z-order-controller.ts::postOrderRoute',
        filePath: 'src/orders/z-order-controller.ts',
        name: 'postOrderRoute',
        kind: 'route',
        signature: 'export function postOrderRoute(req: OrderRequest): Promise<OrderResponse>',
        startLine: 1,
        endLine: 15,
        exported: true,
      },
    ];

    repo.edges = [
      {
        sourceId: 'src/orders/z-order-controller.ts::postOrderRoute',
        targetId: 'src/orders/z-order-service.ts::createOrder',
        edgeType: 'CALLS',
        weight: 1,
      },
      {
        sourceId: 'src/orders/z-order-service.ts::createOrder',
        targetId: 'src/orders/a-peripheral.test.ts::testOrderHelper',
        edgeType: 'CALLS',
        weight: 1,
      },
    ];

    const useCase = new QueryImpactSubgraphUseCase(repo);
    const result = await useCase.execute({
      query: 'createOrder',
      entryFiles: ['src/orders/z-order-service.ts'],
      depth: 2,
      maxTokens: 200,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Seed + 1-hop controller must outrank unexported test helper despite `a-...` alphabetical prefix
    const returnedNames = result.value.symbols.map((s) => s.name);
    expect(result.value.truncated).toBe(true);
    expect(returnedNames).toContain('createOrder');
    expect(returnedNames).toContain('postOrderRoute');
    expect(returnedNames).not.toContain('testOrderHelper');
    // Structural edges connecting retained nodes must remain preserved even after symbol truncation
    expect(
      result.value.edges.some(
        (e) =>
          e.sourceId === 'src/orders/z-order-controller.ts::postOrderRoute' &&
          e.targetId === 'src/orders/z-order-service.ts::createOrder',
      ),
    ).toBe(true);
  });

  it('extracts keywords from natural-language task descriptions to trace camelCase symbols and DB entities', async () => {
    const repo = new InMemoryGraphRepository();
    const now = new Date().toISOString();

    repo.files = [
      {
        path: 'src/consent/CorpConsentWorkflowController.ts',
        lang: 'typescript',
        contentHash: 'c1',
        roleTag: 'controller',
        isLegacy: false,
        hotspotScore: 0.1,
        updatedAt: now,
      },
      {
        path: 'src/consent/consent-workflow-service.ts',
        lang: 'typescript',
        contentHash: 's1',
        roleTag: 'service',
        isLegacy: false,
        hotspotScore: 0.2,
        updatedAt: now,
      },
    ];

    repo.symbols = [
      {
        id: 'src/consent/CorpConsentWorkflowController.ts::submitWorkflow',
        filePath: 'src/consent/CorpConsentWorkflowController.ts',
        name: 'CorpConsentWorkflowController.submitWorkflow',
        kind: 'method',
        signature: 'submitWorkflow(req: Request): Promise<void>',
        startLine: 10,
        endLine: 30,
        exported: true,
      },
      {
        id: 'src/consent/consent-workflow-service.ts::approveConsent',
        filePath: 'src/consent/consent-workflow-service.ts',
        name: 'approveConsent',
        kind: 'function',
        signature: 'export function approveConsent(id: string): Promise<boolean>',
        startLine: 1,
        endLine: 20,
        exported: true,
      },
    ];

    repo.edges = [
      {
        sourceId: 'src/consent/CorpConsentWorkflowController.ts::submitWorkflow',
        targetId: 'src/consent/consent-workflow-service.ts::approveConsent',
        edgeType: 'CALLS',
        weight: 1,
      },
    ];

    repo.dbEntities = [
      {
        tableName: 'consent_workflows',
        schemaName: 'public',
        columns: [{ name: 'id', type: 'uuid', nullable: false, isPrimaryKey: true }],
        relations: [],
        mappedSymbolId: 'src/consent/consent-workflow-service.ts::approveConsent',
      },
    ];

    const useCase = new QueryImpactSubgraphUseCase(repo);
    const result = await useCase.execute({
      query: 'Fix validation bug in consent workflow when submitting approval',
      depth: 2,
      maxTokens: 6000,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.matchedKeywords).toEqual(
      expect.arrayContaining(['validation', 'consent', 'workflow']),
    );
    expect(result.value.matchedKeywords).not.toContain('fix');
    expect(result.value.symbols.map((s) => s.name)).toEqual(
      expect.arrayContaining(['CorpConsentWorkflowController.submitWorkflow', 'approveConsent']),
    );
    expect(result.value.dbEntities.map((d) => d.tableName)).toContain('consent_workflows');
  });
});

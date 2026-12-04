import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SqliteGraphRepository } from '../sqlite-graph-repository.js';

describe('SqliteGraphRepository', () => {
  let repo: SqliteGraphRepository;

  beforeEach(() => {
    repo = new SqliteGraphRepository(':memory:');
  });

  afterEach(() => {
    repo.close();
  });

  it('indexes symbols with FTS5, performs 2-hop BFS traversal, excludes legacy files, and returns strong co-changes', async () => {
    const now = new Date().toISOString();

    await repo.upsertFiles([
      {
        path: 'src/controllers/order-controller.ts',
        lang: 'typescript',
        contentHash: 'h1',
        roleTag: 'controller',
        isLegacy: false,
        hotspotScore: 0.1,
        updatedAt: now,
      },
      {
        path: 'src/services/order-service.ts',
        lang: 'typescript',
        contentHash: 'h2',
        roleTag: 'service',
        isLegacy: false,
        hotspotScore: 0.5,
        updatedAt: now,
      },
      {
        path: 'src/repos/order-repo.ts',
        lang: 'typescript',
        contentHash: 'h3',
        roleTag: 'persistence',
        isLegacy: false,
        hotspotScore: 0.2,
        updatedAt: now,
      },
      {
        path: 'src/legacy/old-order-helper.ts',
        lang: 'typescript',
        contentHash: 'h4',
        roleTag: 'module',
        isLegacy: true,
        hotspotScore: 0.9,
        updatedAt: now,
      },
      {
        path: 'src/tests/order-service.test.ts',
        lang: 'typescript',
        contentHash: 'h5',
        roleTag: 'test',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: now,
      },
    ]);

    await repo.upsertSymbols([
      {
        id: 'src/controllers/order-controller.ts::createOrderHandler',
        filePath: 'src/controllers/order-controller.ts',
        name: 'createOrderHandler',
        kind: 'function',
        signature: 'function createOrderHandler(req: OrderRequest): Promise<OrderResponse>',
        startLine: 1,
        endLine: 20,
        exported: true,
      },
      {
        id: 'src/services/order-service.ts::OrderService.createOrder',
        filePath: 'src/services/order-service.ts',
        name: 'OrderService.createOrder',
        kind: 'method',
        signature: 'OrderService.createOrder(input: CreateOrderInput): Promise<Order>',
        startLine: 10,
        endLine: 45,
        exported: true,
      },
      {
        id: 'src/repos/order-repo.ts::OrderRepository.insert',
        filePath: 'src/repos/order-repo.ts',
        name: 'OrderRepository.insert',
        kind: 'method',
        signature: 'OrderRepository.insert(order: Order): Promise<void>',
        startLine: 5,
        endLine: 25,
        exported: true,
      },
      {
        id: 'src/legacy/old-order-helper.ts::legacyOrderMapper',
        filePath: 'src/legacy/old-order-helper.ts',
        name: 'legacyOrderMapper',
        kind: 'function',
        signature: 'function legacyOrderMapper(raw: unknown): unknown',
        startLine: 1,
        endLine: 15,
        exported: true,
      },
    ]);

    await repo.upsertEdges([
      {
        sourceId: 'src/controllers/order-controller.ts::createOrderHandler',
        targetId: 'src/services/order-service.ts::OrderService.createOrder',
        edgeType: 'CALLS',
        weight: 1,
      },
      {
        sourceId: 'src/services/order-service.ts::OrderService.createOrder',
        targetId: 'src/repos/order-repo.ts::OrderRepository.insert',
        edgeType: 'CALLS',
        weight: 1,
      },
      {
        sourceId: 'src/controllers/order-controller.ts::createOrderHandler',
        targetId: 'src/legacy/old-order-helper.ts::legacyOrderMapper',
        edgeType: 'CALLS',
        weight: 0.4,
      },
    ]);

    await repo.upsertCoChanges([
      {
        fileA: 'src/services/order-service.ts',
        fileB: 'src/tests/order-service.test.ts',
        coCommitCount: 8,
        confidenceScore: 0.85,
        lastSeenAt: now,
      },
      {
        fileA: 'src/services/order-service.ts',
        fileB: 'src/legacy/old-order-helper.ts',
        coCommitCount: 2,
        confidenceScore: 0.3,
        lastSeenAt: now,
      },
    ]);

    // 1. FTS5 search finds matching active symbol
    const ftsMatches = await repo.searchSymbolsFts('createOrderHandler');
    expect(ftsMatches.map((s) => s.id)).toContain(
      'src/controllers/order-controller.ts::createOrderHandler',
    );

    // 2. 1-hop BFS only reaches OrderService, not OrderRepository
    const hop1 = await repo.traverseSubgraphBfs(
      ['src/controllers/order-controller.ts::createOrderHandler'],
      1,
      { excludeLegacy: true },
    );
    expect(hop1.symbols.map((s) => s.name)).toEqual(
      expect.arrayContaining(['createOrderHandler', 'OrderService.createOrder']),
    );
    expect(hop1.symbols.map((s) => s.name)).not.toContain('OrderRepository.insert');
    expect(hop1.symbols.map((s) => s.name)).not.toContain('legacyOrderMapper');
    expect(hop1.excludedLegacyFilesCount).toBe(1);

    // 3. 2-hop BFS reaches OrderRepository while still excluding legacy_ignore
    const hop2 = await repo.traverseSubgraphBfs(
      ['src/controllers/order-controller.ts::createOrderHandler'],
      2,
      { excludeLegacy: true },
    );
    expect(hop2.symbols.map((s) => s.name)).toEqual(
      expect.arrayContaining([
        'createOrderHandler',
        'OrderService.createOrder',
        'OrderRepository.insert',
      ]),
    );
    expect(hop2.symbols.map((s) => s.name)).not.toContain('legacyOrderMapper');
    expect(hop2.symbolDistances).toEqual({
      'src/controllers/order-controller.ts::createOrderHandler': 0,
      'src/services/order-service.ts::OrderService.createOrder': 1,
      'src/repos/order-repo.ts::OrderRepository.insert': 2,
    });

    // 4. Co-change query returns only pairs strictly above 0.6 confidence
    const strongCoChanges = await repo.getStrongCoChanges(['src/services/order-service.ts'], 0.6);
    expect(strongCoChanges).toHaveLength(1);
    expect(strongCoChanges[0]?.fileB).toBe('src/tests/order-service.test.ts');
  });

  it('persists the latest technology profile and removes it when clearing the scan index', async () => {
    const profile = {
      detectedAt: '2026-11-30T00:00:00.000Z',
      sourceFilesCount: 2,
      parserSupportedFilesCount: 1,
      findings: [
        {
          category: 'language' as const,
          name: 'TypeScript',
          confidence: 0.99,
          evidencePaths: ['src/main.ts'],
          fileCount: 2,
          parserSupported: true,
        },
      ],
      warnings: [],
    };

    await repo.saveTechnologyProfile(profile);
    expect(await repo.getTechnologyProfile()).toEqual(profile);

    await repo.clearAll();
    expect(await repo.getTechnologyProfile()).toBeNull();
  });

  it('handles chunked frontier BFS across >400 nodes and computes getStats cleanly', async () => {
    const now = new Date().toISOString();
    const count = 450;
    const files = Array.from({ length: count }, (_, i) => ({
      path: `src/m${i}.ts`,
      lang: 'typescript',
      contentHash: `h${i}`,
      roleTag: i === 449 ? 'module' : 'service',
      isLegacy: i === 449,
      hotspotScore: 0,
      updatedAt: now,
    }));
    const symbols = Array.from({ length: count }, (_, i) => ({
      id: `src/m${i}.ts::fn${i}`,
      filePath: `src/m${i}.ts`,
      name: `fn${i}`,
      kind: 'function' as const,
      signature: `function fn${i}()`,
      startLine: 1,
      endLine: 3,
      exported: true,
    }));
    const edges = Array.from({ length: count - 1 }, (_, i) => ({
      sourceId: 'src/m0.ts::fn0',
      targetId: `src/m${i + 1}.ts::fn${i + 1}`,
      edgeType: 'CALLS' as const,
      weight: 0.9,
    }));

    await repo.upsertFiles(files);
    await repo.upsertSymbols(symbols);
    await repo.upsertEdges(edges);

    const stats = await repo.getStats();
    expect(stats.filesCount).toBe(count);
    expect(stats.symbolsCount).toBe(count);
    expect(stats.edgesCount).toBe(count - 1);

    const bfs = await repo.traverseSubgraphBfs(['src/m0.ts::fn0'], 1, { excludeLegacy: true });
    expect(bfs.symbols).toHaveLength(count - 1);
    expect(bfs.excludedLegacyFilesCount).toBe(1);
    expect(bfs.symbolDistances?.['src/m0.ts::fn0']).toBe(0);
    expect(bfs.symbolDistances?.['src/m448.ts::fn448']).toBe(1);
  });

  it('commits full scan snapshots atomically and prunes business flows by entry file prefix', async () => {
    const now = new Date().toISOString();
    await repo.replaceFullScanSnapshot({
      files: [
        {
          path: 'src/orders.ts',
          lang: 'typescript',
          contentHash: 'h1',
          roleTag: 'controller',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: now,
        },
        {
          path: 'src/billing.ts',
          lang: 'typescript',
          contentHash: 'h2',
          roleTag: 'controller',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: now,
        },
      ],
      symbols: [],
      edges: [],
      dbEntities: [],
      coChanges: [],
      conflicts: [],
      learnedRules: [],
      flows: [
        {
          id: 'flow_orders',
          name: 'Orders',
          domain: 'orders',
          entryPointId: 'src/orders.ts::createOrder',
          pathNodes: ['src/orders.ts'],
          summary: 'Orders',
          verified: false,
        },
        {
          id: 'flow_billing',
          name: 'Billing',
          domain: 'billing',
          entryPointId: 'src/billing.ts::pay',
          pathNodes: ['src/billing.ts'],
          summary: 'Billing',
          verified: false,
        },
      ],
      technologyProfile: {
        detectedAt: now,
        sourceFilesCount: 2,
        parserSupportedFilesCount: 2,
        findings: [],
        warnings: [],
      },
      syncState: {
        repoId: 'r1',
        currentBranch: 'main',
        lastIndexedSha: 'abc123',
        lastSyncedAt: now,
      },
    });

    await repo.deleteBusinessFlowsByEntryFiles(['src/orders.ts']);
    const remaining = await repo.getBusinessFlows();
    expect(remaining.map((f) => f.id)).toEqual(['flow_billing']);
  });

  it('persists and retrieves the latest SyncChangeReport per repository', async () => {
    await repo.saveSyncReport('r1', {
      fromSha: 'aaa',
      toSha: 'bbb',
      syncedAt: '2026-12-04T04:00:00.000Z',
      headline: 'Added POST /orders',
      summaryLines: ['Added 1 route(s): POST /orders'],
      dominantIntent: 'feature',
      commits: [{ sha: 'bbb', subject: 'feat: add orders', intent: 'feature' }],
      fileChanges: [
        {
          filePath: 'src/orders.ts',
          status: 'added',
          addedSymbols: [],
          modifiedSymbols: [],
          removedSymbols: [],
          addedRoutes: ['POST /orders'],
          removedRoutes: [],
          schemaChanges: [],
        },
      ],
      affectedFlowIds: [],
      affectedFlowNames: [],
    });

    await repo.saveSyncReport('r1', {
      fromSha: 'bbb',
      toSha: 'ccc',
      syncedAt: '2026-12-04T05:00:00.000Z',
      headline: 'Fixed logic in 1 file(s)',
      summaryLines: ['Fixed / updated 1 existing symbol(s): createOrder'],
      dominantIntent: 'bugfix',
      commits: [{ sha: 'ccc', subject: 'fix: handle null discount', intent: 'bugfix' }],
      fileChanges: [],
      affectedFlowIds: [],
      affectedFlowNames: [],
    });

    const latest = await repo.getLatestSyncReport('r1');
    expect(latest?.toSha).toBe('ccc');
    expect(latest?.dominantIntent).toBe('bugfix');
    expect(latest?.headline).toBe('Fixed logic in 1 file(s)');
  });
});

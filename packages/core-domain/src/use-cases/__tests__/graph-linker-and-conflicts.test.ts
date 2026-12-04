import { describe, expect, it } from 'vitest';
import type { FileNode, SymbolNode } from '../../entities/graph.js';
import { detectMultiCategoryConflicts } from '../conflict-detector.js';
import { linkCrossFileGraph, type FileLinkMetadata } from '../graph-linker.js';
import { mergeDbEntities } from '../scan-helpers.js';

describe('linkCrossFileGraph', () => {
  it('resolves cross-file IMPORTS, CALLS, IMPLEMENTS, path aliases, and USES_TABLE edges', () => {
    const now = new Date().toISOString();
    const files = [
      {
        path: 'src/ports/order-repo.ts',
        lang: 'typescript',
        contentHash: 'h0',
        roleTag: 'module',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: now,
      },
      {
        path: 'src/repos/prisma-order-repo.ts',
        lang: 'typescript',
        contentHash: 'h1',
        roleTag: 'persistence',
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
        hotspotScore: 0.2,
        updatedAt: now,
      },
      {
        path: 'src/http/order-controller.ts',
        lang: 'typescript',
        contentHash: 'h3',
        roleTag: 'controller',
        isLegacy: false,
        hotspotScore: 0.1,
        updatedAt: now,
      },
    ];

    const symbols = [
      {
        id: 'src/ports/order-repo.ts::IOrderRepository',
        filePath: 'src/ports/order-repo.ts',
        name: 'IOrderRepository',
        kind: 'interface' as const,
        signature: 'interface IOrderRepository',
        startLine: 1,
        endLine: 5,
        exported: true,
      },
      {
        id: 'src/repos/prisma-order-repo.ts::PrismaOrderRepository',
        filePath: 'src/repos/prisma-order-repo.ts',
        name: 'PrismaOrderRepository',
        kind: 'class' as const,
        signature: 'class PrismaOrderRepository',
        startLine: 1,
        endLine: 15,
        exported: true,
      },
      {
        id: 'src/services/order-service.ts::createOrder',
        filePath: 'src/services/order-service.ts',
        name: 'createOrder',
        kind: 'function' as const,
        signature: 'function createOrder(id: string): Promise<void>',
        startLine: 1,
        endLine: 12,
        exported: true,
      },
      {
        id: 'src/http/order-controller.ts::registerRoutes',
        filePath: 'src/http/order-controller.ts',
        name: 'registerRoutes',
        kind: 'function' as const,
        signature: 'function registerRoutes(): void',
        startLine: 1,
        endLine: 10,
        exported: true,
      },
    ];

    const rawEdges = [
      {
        sourceId: 'src/http/order-controller.ts::__module__',
        targetId: '@/services/order-service',
        edgeType: 'IMPORTS' as const,
        weight: 1,
      },
      {
        sourceId: 'src/http/order-controller.ts::registerRoutes',
        targetId: 'createOrder',
        edgeType: 'CALLS' as const,
        weight: 0.8,
      },
      {
        sourceId: 'src/repos/prisma-order-repo.ts::PrismaOrderRepository',
        targetId: 'IOrderRepository',
        edgeType: 'IMPLEMENTS' as const,
        weight: 1,
      },
    ];

    const fileMetaMap = new Map<string, FileLinkMetadata>([
      [
        'src/http/order-controller.ts',
        {
          imports: ['@/services/order-service'],
          importBindings: [
            { specifier: '@/services/order-service', importedNames: ['createOrder'] },
          ],
          tableHints: [],
        },
      ],
      [
        'src/repos/prisma-order-repo.ts',
        {
          imports: ['../ports/order-repo.js'],
          importBindings: [
            { specifier: '../ports/order-repo.js', importedNames: ['IOrderRepository'] },
          ],
          tableHints: ['orders'],
        },
      ],
    ]);

    const dbEntities = [
      {
        tableName: 'orders',
        schemaName: 'public',
        columns: [{ name: 'id', type: 'TEXT', nullable: false, isPrimaryKey: true }],
        relations: [],
        mappedSymbolId: 'prisma/schema.prisma::orders',
      },
    ];

    const linked = linkCrossFileGraph({
      files,
      symbols,
      rawEdges,
      dbEntities,
      fileMetaMap,
      pathAliases: { '@/*': ['src/*'] },
    });

    expect(linked).toContainEqual({
      sourceId: 'src/http/order-controller.ts::registerRoutes',
      targetId: 'src/services/order-service.ts::createOrder',
      edgeType: 'IMPORTS',
      weight: 1,
    });
    expect(linked).toContainEqual({
      sourceId: 'src/http/order-controller.ts::registerRoutes',
      targetId: 'src/services/order-service.ts::createOrder',
      edgeType: 'CALLS',
      weight: 0.8,
    });
    expect(linked).toContainEqual({
      sourceId: 'src/repos/prisma-order-repo.ts::PrismaOrderRepository',
      targetId: 'src/ports/order-repo.ts::IOrderRepository',
      edgeType: 'IMPLEMENTS',
      weight: 1,
    });
    expect(linked).toContainEqual({
      sourceId: 'src/repos/prisma-order-repo.ts::PrismaOrderRepository',
      targetId: 'prisma/schema.prisma::orders',
      edgeType: 'USES_TABLE',
      weight: 0.9,
    });
  });

  it('links Frontend apiCallHints directly to matching Backend EXPOSES_ROUTE controller handlers', () => {
    const now = new Date().toISOString();
    const files: FileNode[] = [
      {
        path: 'apps/web/src/services/order-api.ts',
        lang: 'typescript',
        contentHash: 'fe1',
        roleTag: 'service',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: now,
      },
      {
        path: 'apps/api/src/orders/order-controller.ts',
        lang: 'typescript',
        contentHash: 'be1',
        roleTag: 'controller',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: now,
      },
    ];
    const symbols: SymbolNode[] = [
      {
        id: 'apps/web/src/services/order-api.ts::getOrderById',
        filePath: 'apps/web/src/services/order-api.ts',
        name: 'getOrderById',
        kind: 'function',
        signature: 'function getOrderById(id: string)',
        startLine: 1,
        endLine: 4,
        exported: true,
      },
      {
        id: 'apps/api/src/orders/order-controller.ts::fetchOrderHandler',
        filePath: 'apps/api/src/orders/order-controller.ts',
        name: 'fetchOrderHandler',
        kind: 'function',
        signature: 'function fetchOrderHandler()',
        startLine: 1,
        endLine: 10,
        exported: true,
      },
      {
        id: 'apps/api/src/orders/order-controller.ts::GET /v1/orders/{id}',
        filePath: 'apps/api/src/orders/order-controller.ts',
        name: 'GET /v1/orders/{id}',
        kind: 'route',
        signature: 'GET /v1/orders/{id}',
        startLine: 1,
        endLine: 2,
        exported: true,
      },
    ];
    const fileMetaMap = new Map<string, FileLinkMetadata>([
      [
        'apps/web/src/services/order-api.ts',
        {
          imports: [],
          importBindings: [],
          tableHints: [],
          apiCallHints: [
            {
              callerId: 'apps/web/src/services/order-api.ts::getOrderById',
              method: 'GET',
              urlPath: '/api/v1/orders/:param',
            },
          ],
        },
      ],
      [
        'apps/api/src/orders/order-controller.ts',
        {
          imports: [],
          importBindings: [],
          tableHints: [],
        },
      ],
    ]);

    const linked = linkCrossFileGraph({
      files,
      symbols,
      rawEdges: [
        {
          sourceId: 'apps/api/src/orders/order-controller.ts::fetchOrderHandler',
          targetId: 'route::GET /v1/orders/{id}',
          edgeType: 'EXPOSES_ROUTE',
          weight: 1,
        },
      ],
      dbEntities: [],
      fileMetaMap,
    });

    expect(linked).toContainEqual({
      sourceId: 'apps/web/src/services/order-api.ts::getOrderById',
      targetId: 'apps/api/src/orders/order-controller.ts::fetchOrderHandler',
      edgeType: 'CALLS',
      weight: 0.92,
    });
  });
});

describe('detectMultiCategoryConflicts', () => {
  it('detects competing patterns weighted by recency and preserves existing human resolutions', () => {
    const filePatternTags = new Map<string, string[]>([
      ['src/api/modern-client.ts', ['http:axios']],
      ['src/api/users-api.ts', ['http:axios']],
      ['src/legacy/old-fetch.ts', ['http:fetch']],
      ['src/stores/app-store.ts', ['state:zustand']],
      ['src/legacy/redux-store.ts', ['state:redux']],
    ]);

    const recencyScores: Record<string, number> = {
      'src/api/modern-client.ts': 0.95,
      'src/api/users-api.ts': 0.9,
      'src/legacy/old-fetch.ts': 0.15,
      'src/stores/app-store.ts': 0.92,
      'src/legacy/redux-store.ts': 0.1,
    };

    const conflicts = detectMultiCategoryConflicts({
      filePatternTags,
      fileRecencyScores: recencyScores,
      gitConflicts: [],
      existingConflicts: [
        {
          id: 'conflict_api_http_client',
          category: 'api-style',
          title: 'Mixed HTTP',
          description: '',
          dominantPattern: '',
          legacyPattern: '',
          dominantFiles: [],
          legacyFiles: [],
          recencyScoreDominant: 0,
          recencyScoreLegacy: 0,
          resolution: 'mark_legacy_ignore',
        },
      ],
    });

    const apiConflict = conflicts.find((c) => c.id === 'conflict_api_http_client');
    expect(apiConflict).toBeDefined();
    expect(apiConflict?.dominantPattern).toContain('Axios');
    expect(apiConflict?.legacyFiles).toEqual(['src/legacy/old-fetch.ts']);
    expect(apiConflict?.resolution).toBe('mark_legacy_ignore');

    const stateConflict = conflicts.find((c) => c.id === 'conflict_state_management');
    expect(stateConflict).toBeDefined();
    expect(stateConflict?.dominantPattern).toContain('Zustand');
    expect(stateConflict?.resolution).toBe('pending');
  });
});

describe('mergeDbEntities', () => {
  it('deduplicates tables across SQL DDL, ALTER scripts, and JPA entities while resolving class aliases', () => {
    const merged = mergeDbEntities([
      {
        tableName: 'CM_CONTRACT',
        schemaName: 'public',
        mappedSymbolId: 'db/01.ddl_contract.sql::CM_CONTRACT',
        columns: [{ name: 'CONTRACT_ID', type: 'VARCHAR2(50)', nullable: false, isPrimaryKey: true }],
        relations: [],
      },
      {
        tableName: 'cm_mig_batch',
        schemaName: 'jpa',
        mappedSymbolId: 'src/entity/CmMigBatch.java::CmMigBatch',
        columns: [{ name: 'batch_id', type: 'String', nullable: true, isPrimaryKey: false }],
        relations: [{ field: 'contract_id', targetTable: 'CmContract', kind: 'many-to-one' }],
      },
      {
        tableName: 'CM_MIG_BATCH',
        schemaName: 'public',
        mappedSymbolId: 'db/02.ddl_cm_mig_batch.sql::CM_MIG_BATCH',
        columns: [{ name: 'BATCH_ID', type: 'VARCHAR2(50)', nullable: false, isPrimaryKey: true }],
        relations: [],
      },
      {
        tableName: 'cm_contract',
        schemaName: 'jpa',
        mappedSymbolId: 'src/entity/CmContract.java::CmContract',
        columns: [],
        relations: [],
      },
    ]);

    expect(merged).toHaveLength(2);
    const batch = merged.find((e) => e.tableName.toUpperCase() === 'CM_MIG_BATCH');
    expect(batch).toMatchObject({
      tableName: 'CM_MIG_BATCH',
      schemaName: 'public',
      columns: [{ name: 'batch_id', type: 'VARCHAR2(50)', isPrimaryKey: true, nullable: false }],
      relations: [{ field: 'contract_id', targetTable: 'CM_CONTRACT', kind: 'many-to-one' }],
    });
  });

  it('preserves distinct colliding table names across multiple explicit schemas', () => {
    const merged = mergeDbEntities([
      {
        tableName: 'users',
        schemaName: 'auth',
        mappedSymbolId: 'db/01.sql::users',
        columns: [{ name: 'id', type: 'UUID', nullable: false, isPrimaryKey: true }],
        relations: [],
      },
      {
        tableName: 'users',
        schemaName: 'billing',
        mappedSymbolId: 'db/02.sql::users',
        columns: [{ name: 'tax_id', type: 'VARCHAR(32)', nullable: true, isPrimaryKey: false }],
        relations: [],
      },
    ]);

    expect(merged).toHaveLength(2);
    expect(merged.map((e) => e.tableName).sort()).toEqual(['auth.users', 'billing.users']);
  });
});

describe('deep barrel re-exports & method-level USES_TABLE', () => {
  it('links symbols across 3-level re-export barrels and emits method-scoped USES_TABLE edges', () => {
    const now = new Date().toISOString();
    const files = [
      { path: 'src/a.ts', lang: 'typescript', contentHash: '1', roleTag: 'controller', isLegacy: false, hotspotScore: 0, updatedAt: now },
      { path: 'src/index.ts', lang: 'typescript', contentHash: '2', roleTag: 'module', isLegacy: false, hotspotScore: 0, updatedAt: now },
      { path: 'src/barrel.ts', lang: 'typescript', contentHash: '3', roleTag: 'module', isLegacy: false, hotspotScore: 0, updatedAt: now },
      { path: 'src/repo.ts', lang: 'typescript', contentHash: '4', roleTag: 'persistence', isLegacy: false, hotspotScore: 0, updatedAt: now },
    ];
    const symbols = [
      { id: 'src/a.ts::handle', filePath: 'src/a.ts', name: 'handle', kind: 'function' as const, signature: 'handle()', startLine: 1, endLine: 5, exported: true },
      { id: 'src/repo.ts::saveBatch', filePath: 'src/repo.ts', name: 'saveBatch', kind: 'function' as const, signature: 'saveBatch()', startLine: 1, endLine: 5, exported: true },
    ];
    const rawEdges = [
      { sourceId: 'src/a.ts::handle', targetId: 'saveBatch', edgeType: 'CALLS' as const, weight: 0.9 },
    ];
    const fileMetaMap = new Map<string, FileLinkMetadata>([
      ['src/a.ts', { imports: ['./index.js'], importBindings: [{ specifier: './index.js', importedNames: ['saveBatch'] }], tableHints: [] }],
      ['src/index.ts', { imports: ['./barrel.js'], importBindings: [], reExports: ['./barrel.js'], tableHints: [] }],
      ['src/barrel.ts', { imports: ['./repo.js'], importBindings: [], reExports: ['./repo.js'], tableHints: [] }],
      ['src/repo.ts', { imports: [], importBindings: [], tableHints: ['batches'], symbolTableHints: { 'src/repo.ts::saveBatch': ['batches'] } }],
    ]);
    const dbEntities = [
      { tableName: 'batches', schemaName: 'public', columns: [], relations: [], mappedSymbolId: null },
    ];

    const linked = linkCrossFileGraph({ files, symbols, rawEdges, dbEntities, fileMetaMap });
    expect(linked).toContainEqual(
      expect.objectContaining({
        sourceId: 'src/a.ts::handle',
        targetId: 'src/repo.ts::saveBatch',
        edgeType: 'CALLS',
      }),
    );
    expect(linked).toContainEqual(
      expect.objectContaining({
        sourceId: 'src/repo.ts::saveBatch',
        targetId: 'db::batches',
        edgeType: 'USES_TABLE',
      }),
    );
  });
});

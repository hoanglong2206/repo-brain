import { describe, expect, it } from 'vitest';
import type { DbEntity, SymbolNode } from '../../entities/graph.js';
import type { BusinessFlow } from '../../entities/knowledge.js';
import { buildSyncChangeReport } from '../sync-change-analyzer.js';

describe('buildSyncChangeReport', () => {
  it('detects added routes, added symbols, DB schema changes, and impacted flows', () => {
    const beforeSymbols: SymbolNode[] = [
      {
        id: 'src/orders/order-service.ts::createOrder',
        filePath: 'src/orders/order-service.ts',
        name: 'createOrder',
        kind: 'function',
        signature: 'function createOrder(dto: OrderDto)',
        startLine: 10,
        endLine: 25,
        exported: true,
      },
    ];

    const afterSymbols: SymbolNode[] = [
      {
        id: 'src/orders/order-service.ts::createOrder',
        filePath: 'src/orders/order-service.ts',
        name: 'createOrder',
        kind: 'function',
        signature: 'function createOrder(dto: OrderDto, couponCode?: string)',
        startLine: 10,
        endLine: 32,
        exported: true,
      },
      {
        id: 'src/orders/order-controller.ts::POST /v1/orders',
        filePath: 'src/orders/order-controller.ts',
        name: 'POST /v1/orders',
        kind: 'route',
        signature: 'POST /v1/orders',
        startLine: 1,
        endLine: 12,
        exported: true,
      },
      {
        id: 'src/orders/order-controller.ts::applyOrderCoupon',
        filePath: 'src/orders/order-controller.ts',
        name: 'applyOrderCoupon',
        kind: 'function',
        signature: 'function applyOrderCoupon(orderId: string)',
        startLine: 15,
        endLine: 28,
        exported: true,
      },
    ];

    const beforeDbEntities: DbEntity[] = [
      {
        tableName: 'orders',
        schemaName: 'public',
        columns: [{ name: 'id', type: 'uuid', nullable: false, isPrimaryKey: true }],
        relations: [],
        mappedSymbolId: null,
      },
    ];

    const afterDbEntities: DbEntity[] = [
      {
        tableName: 'orders',
        schemaName: 'public',
        columns: [
          { name: 'id', type: 'uuid', nullable: false, isPrimaryKey: true },
          { name: 'coupon_code', type: 'varchar', nullable: true, isPrimaryKey: false },
        ],
        relations: [],
        mappedSymbolId: null,
      },
    ];

    const businessFlows: BusinessFlow[] = [
      {
        id: 'flow_order',
        name: 'API Flow: Order Checkout',
        domain: 'orders',
        entryPointId: 'src/orders/order-service.ts::createOrder',
        pathNodes: ['src/orders/order-controller.ts', 'src/orders/order-service.ts'],
        summary: 'Creates order.',
        verified: false,
      },
    ];

    const report = buildSyncChangeReport({
      fromSha: 'aaa1111',
      toSha: 'bbb2222',
      syncedAt: '2026-12-04T04:00:00.000Z',
      diffEntries: [
        { status: 'added', filePath: 'src/orders/order-controller.ts' },
        { status: 'modified', filePath: 'src/orders/order-service.ts' },
        { status: 'modified', filePath: 'db/migration/V2__add_coupon.sql' },
      ],
      commits: [{ sha: 'bbb2222', subject: 'feat(orders): add POST /v1/orders with coupon support' }],
      beforeSymbols,
      afterSymbols,
      beforeDbEntities,
      afterDbEntities,
      businessFlows,
    });

    expect(report.commits[0]?.intent).toBe('feature');
    expect(report.affectedFlowNames).toEqual(['API Flow: Order Checkout']);
    expect(report.summaryLines.some((l) => l.includes('POST /v1/orders'))).toBe(true);
    expect(report.summaryLines.some((l) => l.includes('orders.coupon_code'))).toBe(true);
    expect(report.fileChanges[1]?.modifiedSymbols).toEqual([
      'createOrder (signature updated)',
    ]);
  });

  it('classifies bugfix commits and implementation-only edits accurately', () => {
    const existingSym: SymbolNode = {
      id: 'src/auth/token.ts::verifyToken',
      filePath: 'src/auth/token.ts',
      name: 'verifyToken',
      kind: 'function',
      signature: 'function verifyToken(token: string): boolean',
      startLine: 5,
      endLine: 20,
      exported: true,
    };

    const report = buildSyncChangeReport({
      fromSha: '111aaaa',
      toSha: '222bbbb',
      syncedAt: '2026-12-04T04:05:00.000Z',
      diffEntries: [{ status: 'modified', filePath: 'src/auth/token.ts' }],
      commits: [{ sha: '222bbbb', subject: '[fix]: handle expired token gracefully' }],
      beforeSymbols: [existingSym],
      afterSymbols: [existingSym],
      beforeDbEntities: [],
      afterDbEntities: [],
      businessFlows: [],
    });

    expect(report.dominantIntent).toBe('bugfix');
    expect(report.headline).toContain('Fixed logic');
    expect(report.fileChanges[0]?.modifiedSymbols).toEqual(['verifyToken (logic updated)']);
  });
});

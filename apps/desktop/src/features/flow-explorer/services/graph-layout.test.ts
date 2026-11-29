import { describe, expect, it } from 'vitest';
import type { CodeEdgeDto, DbEntityDto } from '@repo-brain/contracts';
import { buildModuleGraphLayout, resolveInspectedNode } from './graph-layout';

const SAMPLE_ENTITIES: DbEntityDto[] = [
  {
    tableName: 'orders',
    schemaName: 'public',
    columns: [{ name: 'id', type: 'uuid', nullable: false, isPrimaryKey: true }],
    relations: [{ field: 'userId', targetTable: 'users', kind: 'many-to-one' }],
    mappedSymbolId: 'prisma/schema.prisma::Order',
  },
];

describe('flow-explorer graph layout helpers', () => {
  it('builds a deduplicated Dagre module + DB dependency graph', () => {
    const edges: CodeEdgeDto[] = [
      {
        sourceId: 'src/routes/order.ts::__module__',
        targetId: 'src/services/order.ts::createOrder',
        edgeType: 'CALLS',
        weight: 0.9,
      },
      {
        sourceId: 'src/services/order.ts::createOrder',
        targetId: 'prisma/schema.prisma::Order',
        edgeType: 'USES_TABLE',
        weight: 0.9,
      },
    ];

    const layout = buildModuleGraphLayout(edges, SAMPLE_ENTITIES);
    expect(layout.nodes.map((node) => node.id)).toEqual(
      expect.arrayContaining([
        'src/routes/order.ts',
        'src/services/order.ts',
        'db::orders',
        'db::users',
      ]),
    );
    expect(layout.edges).toHaveLength(3);
    for (const node of layout.nodes) {
      expect(Number.isFinite(node.position.x)).toBe(true);
      expect(Number.isFinite(node.position.y)).toBe(true);
    }
  });

  it('resolves DB entities vs file paths vs logical nodes for inspector', () => {
    expect(resolveInspectedNode('n1', 'db::orders', SAMPLE_ENTITIES).kind).toBe('db');
    expect(
      resolveInspectedNode('n2', 'src/services/order.ts::createOrder', SAMPLE_ENTITIES),
    ).toEqual({
      id: 'n2',
      label: 'src/services/order.ts::createOrder',
      kind: 'file',
      filePath: 'src/services/order.ts',
    });
    expect(resolveInspectedNode('n3', 'route::POST /orders', SAMPLE_ENTITIES).kind).toBe('other');
  });
});

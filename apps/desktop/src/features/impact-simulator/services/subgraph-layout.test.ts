import { describe, expect, it } from 'vitest';
import type { QueryImpactSubgraphOutput } from '@repo-brain/contracts';
import { buildImpactSubgraphLayout } from './subgraph-layout';

describe('buildImpactSubgraphLayout', () => {
  it('categorizes seed, traversed, co-change, hotspot, and DB nodes with dagre coordinates', () => {
    const sample: QueryImpactSubgraphOutput = {
      query: 'createOrder',
      seedSymbolIds: ['src/services/order.ts::createOrder'],
      files: ['src/services/order.ts', 'src/routes/order.ts'],
      symbols: [
        {
          id: 'src/services/order.ts::createOrder',
          filePath: 'src/services/order.ts',
          name: 'createOrder',
          kind: 'function',
          signature: 'createOrder(): Promise<void>',
          startLine: 1,
          endLine: 10,
          exported: true,
        },
      ],
      edges: [
        {
          sourceId: 'src/routes/order.ts::__module__',
          targetId: 'src/services/order.ts::createOrder',
          edgeType: 'CALLS',
          weight: 0.9,
        },
        {
          sourceId: 'src/services/order.ts::createOrder',
          targetId: 'db::orders',
          edgeType: 'USES_TABLE',
          weight: 0.9,
        },
      ],
      dbEntities: [
        {
          tableName: 'orders',
          schemaName: 'public',
          columns: [],
          relations: [],
          mappedSymbolId: null,
        },
      ],
      coChangeSuggestions: [
        {
          sourceFile: 'src/services/order.ts',
          coupledFile: 'src/services/order.test.ts',
          confidenceScore: 0.85,
        },
      ],
      hotspotWarnings: [
        {
          filePath: 'src/routes/order.ts',
          hotspotScore: 0.72,
          reason: 'Frequent bugfix churn',
        },
      ],
      excludedLegacyFilesCount: 1,
      estimatedTokens: 320,
      maxTokens: 6000,
      truncated: false,
    };

    const result = buildImpactSubgraphLayout(sample);
    expect(result.roleCounts).toEqual({
      seed: 1,
      traversed: 1,
      coChange: 2,
      hotspot: 1,
      db: 1,
    });
    expect(result.nodes).toHaveLength(4);
    expect(result.edges).toHaveLength(3);
    expect(result.nodes.find((n) => n.id === 'src/services/order.ts')?.data['label']).toContain(
      '[SEED',
    );
    expect(result.nodes.find((n) => n.id === 'src/routes/order.ts')?.data['label']).toContain(
      'HOTSPOT',
    );
    expect(
      result.nodes.find((n) => n.id === 'src/services/order.test.ts')?.data['label'],
    ).toContain('CO-CHANGE');
  });
});

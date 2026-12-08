import { describe, expect, it } from 'vitest';
import type { BusinessFlow, DbEntity } from '@repo-brain/core-domain';
import { ProjectCapabilityAnalyzer, normalizeDomain } from '../project-capability-analyzer.js';
import { extractReadmeInsights } from '../project-profiler.js';

function flow(name: string, domain: string): BusinessFlow {
  return {
    id: `f_${name}`,
    name,
    domain,
    entryPointId: null,
    pathNodes: [],
    summary: '',
    verified: false,
  };
}

describe('ProjectCapabilityAnalyzer', () => {
  it('merges singular/plural domains, drops noise and links tables', () => {
    const dbEntities = [
      { tableName: 'orders', schemaName: 'public', columns: [], relations: [], mappedSymbolId: null },
    ] as DbEntity[];
    const result = new ProjectCapabilityAnalyzer().analyze({
      projectName: 'shop',
      flows: [
        flow('API Flow: GET /orders', 'orders'),
        flow('API Flow: POST /orders', 'order'),
        flow('UI Flow: OrderPage', 'order'),
        flow('API Flow: GET /health', 'health'),
      ],
      dbEntities,
      dependencyNames: ['stripe', 'ioredis'],
    });
    expect(result.capabilities).toHaveLength(1);
    const order = result.capabilities[0]!;
    expect(order.domain).toBe('order');
    expect(order.apiCount).toBe(2);
    expect(order.uiCount).toBe(1);
    expect(order.tables).toEqual(['orders']);
    expect(result.externalIntegrations).toEqual(['Redis Cache', 'Payment (Stripe)']);
    expect(result.headline).toContain('Order');
  });

  it('normalizes plural forms', () => {
    expect(normalizeDomain('Categories')).toBe('category');
    expect(normalizeDomain('orders')).toBe('order');
  });
});

describe('extractReadmeInsights', () => {
  it('filters Vite boilerplate and extracts feature bullets', () => {
    const readme = [
      '# App',
      '',
      'This template provides a minimal setup to get React working in Vite with HMR.',
      '',
      '## Features',
      '- Manage customer orders and invoices',
      '- Export monthly reports',
    ].join('\n');
    const insights = extractReadmeInsights(readme);
    expect(insights.summary).toBeUndefined();
    expect(insights.highlights).toEqual([
      'Manage customer orders and invoices',
      'Export monthly reports',
    ]);
  });
});

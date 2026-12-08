import { describe, expect, it } from 'vitest';
import type { ConflictItem, FileNode, SymbolNode } from '../entities/index.js';
import {
  autoResolveConflicts,
  buildArchitecturalGuardrails,
  detectAutoLegacyFiles,
} from '../use-cases/architecture-hygiene.js';

function makeFile(overrides: Partial<FileNode> & { path: string }): FileNode {
  return {
    lang: 'typescript',
    contentHash: 'h',
    roleTag: 'service',
    isLegacy: false,
    hotspotScore: 0,
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

describe('architecture-hygiene', () => {
  it('isolates backup/legacy paths and orphan stale modules without hiding live routes', () => {
    const files: FileNode[] = [
      makeFile({ path: 'src/orders/order-controller.ts', roleTag: 'controller' }),
      makeFile({ path: 'src/orders/order-service.ts', roleTag: 'service' }),
      makeFile({ path: 'src/legacy/old-helper.ts', roleTag: 'service' }),
      makeFile({ path: 'src/orders/billing.old.ts', roleTag: 'service' }),
      makeFile({ path: 'src/dead/unused-util.ts', roleTag: 'general' }),
      makeFile({ path: 'src/ui/HomeScreen.tsx', roleTag: 'ui' }),
    ];

    const symbols: SymbolNode[] = [
      {
        id: 'src/orders/order-controller.ts::GET /orders',
        filePath: 'src/orders/order-controller.ts',
        name: 'GET /orders',
        kind: 'route',
        signature: 'GET /orders',
        startLine: 1,
        endLine: 5,
        exported: true,
      },
    ];

    const result = detectAutoLegacyFiles({
      files,
      symbols,
      edges: [
        {
          sourceId: 'src/orders/order-controller.ts::GET /orders',
          targetId: 'src/orders/order-service.ts::createOrder',
          edgeType: 'CALLS',
          weight: 0.9,
        },
      ],
      fileRecencyScores: {
        'src/orders/order-controller.ts': 0.1,
        'src/orders/order-service.ts': 0.1,
        'src/dead/unused-util.ts': 0.1,
        'src/ui/HomeScreen.tsx': 0.1,
      },
    });

    expect(result.isolatedPaths.sort()).toEqual([
      'src/dead/unused-util.ts',
      'src/legacy/old-helper.ts',
      'src/orders/billing.old.ts',
    ]);
    expect(result.files.find((f) => f.path === 'src/orders/order-controller.ts')?.isLegacy).toBe(false);
    expect(result.files.find((f) => f.path === 'src/orders/order-service.ts')?.isLegacy).toBe(false);
    expect(result.files.find((f) => f.path === 'src/ui/HomeScreen.tsx')?.isLegacy).toBe(false);
  });

  it('auto-resolves pending conflicts into adopt_dominant, mark_legacy_ignore, or keep_both and generates guardrails', () => {
    const conflicts: ConflictItem[] = [
      {
        id: 'conflict_api_http_client',
        category: 'api-style',
        title: 'Mixed HTTP',
        description: '',
        dominantPattern: 'Axios client instance',
        legacyPattern: 'Direct fetch() calls',
        dominantFiles: ['a.ts', 'b.ts', 'c.ts'],
        legacyFiles: ['old.ts'],
        recencyScoreDominant: 0.9,
        recencyScoreLegacy: 0.2,
        resolution: 'pending',
      },
      {
        id: 'conflict_react_component_style',
        category: 'architecture',
        title: 'Mixed React',
        description: '',
        dominantPattern: 'Functional React components with Hooks',
        legacyPattern: 'Legacy React.Component class components',
        dominantFiles: ['App.tsx', 'Home.tsx'],
        legacyFiles: ['OldModal.tsx'],
        recencyScoreDominant: 0.8,
        recencyScoreLegacy: 0.3,
        resolution: 'pending',
      },
      {
        id: 'conflict_custom_even',
        category: 'architecture',
        title: 'Balanced styles',
        description: '',
        dominantPattern: 'Pattern A',
        legacyPattern: 'Pattern B',
        dominantFiles: ['a.ts', 'b.ts'],
        legacyFiles: ['c.ts', 'd.ts'],
        recencyScoreDominant: 0.85,
        recencyScoreLegacy: 0.82,
        resolution: 'pending',
      },
    ];

    const resolved = autoResolveConflicts(conflicts);
    expect(resolved.every((c) => c.resolution !== 'pending')).toBe(true);
    expect(resolved[0]?.resolution).toBe('adopt_dominant');
    expect(resolved[1]?.resolution).toBe('mark_legacy_ignore');
    expect(resolved[2]?.resolution).toBe('keep_both');

    const guardrails = buildArchitecturalGuardrails(resolved);
    expect(guardrails).toHaveLength(2);
    expect(guardrails.map((g) => g.preferredPattern)).toEqual([
      'Axios client instance',
      'Functional React components with Hooks',
    ]);
  });
});

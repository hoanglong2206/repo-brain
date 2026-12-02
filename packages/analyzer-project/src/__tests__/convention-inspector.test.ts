import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FileNode, SymbolNode } from '@repo-brain/core-domain';
import { ConventionInspector } from '../convention-inspector.js';

describe('ConventionInspector', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('detects file, class, function, and structured logging conventions', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repo-brain-conv-'));
    dirs.push(root);
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(
      join(root, 'src', 'logger.ts'),
      `import pino from 'pino';\nexport const logger = pino();\nlogger.info({ component: 'http' }, 'Started');\n`,
      'utf8',
    );

    const files: FileNode[] = [
      {
        path: 'src/order-service.ts',
        lang: 'typescript',
        contentHash: 'h1',
        roleTag: 'service',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        path: 'src/logger.ts',
        lang: 'typescript',
        contentHash: 'h2',
        roleTag: 'module',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ];

    const symbols: SymbolNode[] = [
      {
        id: 'src/order-service.ts::OrderService',
        filePath: 'src/order-service.ts',
        name: 'OrderService',
        kind: 'class',
        signature: 'class OrderService',
        startLine: 1,
        endLine: 10,
        exported: true,
      },
      {
        id: 'src/order-service.ts::UserService',
        filePath: 'src/order-service.ts',
        name: 'UserService',
        kind: 'class',
        signature: 'class UserService',
        startLine: 12,
        endLine: 20,
        exported: true,
      },
      {
        id: 'src/order-service.ts::useOrderModal',
        filePath: 'src/order-service.ts',
        name: 'useOrderModal',
        kind: 'function',
        signature: 'function useOrderModal()',
        startLine: 22,
        endLine: 26,
        exported: true,
      },
    ];

    const summary = await new ConventionInspector().analyze({
      projectRoot: root,
      files,
      symbols,
      currentBranch: 'main',
    });

    expect(summary.fileNaming.style).toBe('kebab-case');
    expect(summary.classNaming.dominantSuffixes).toContain('*Service');
    expect(summary.functionNaming.patterns).toEqual(
      expect.arrayContaining([expect.stringContaining('use* React Hooks')]),
    );
    expect(summary.loggingConvention.library).toContain('Pino');
    expect(summary.gitConventions.currentBranch).toBe('main');
  });
});

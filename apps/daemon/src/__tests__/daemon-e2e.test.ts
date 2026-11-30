import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDaemonServer } from '../http/server.js';
import { ProjectRegistry } from '../project-registry.js';

describe('Daemon End-to-End Pipeline', () => {
  const tempDirs: string[] = [];
  const registries: ProjectRegistry[] = [];

  afterEach(async () => {
    for (const reg of registries) {
      reg.closeAll();
    }
    registries.length = 0;

    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
    tempDirs.length = 0;
  });

  it('scans TS + Java + Prisma + SQL repo with cross-file edges, persists registry, installs hooks, and previews Context Pack', async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), 'repo-brain-e2e-'));
    const registryHome = await mkdtemp(join(tmpdir(), 'repo-brain-home-'));
    tempDirs.push(repoRoot, registryHome);

    const registryPath = join(registryHome, 'registry.json');

    await mkdir(join(repoRoot, '.git', 'hooks'), { recursive: true });
    await mkdir(join(repoRoot, 'src', 'orders'), { recursive: true });
    await mkdir(join(repoRoot, 'prisma'), { recursive: true });
    await mkdir(join(repoRoot, 'java'), { recursive: true });

    await writeFile(
      join(repoRoot, 'package.json'),
      JSON.stringify({
        name: 'e2e-sample',
        dependencies: { react: '^19.0.0' },
        scripts: { lint: 'eslint .', typecheck: 'tsc --noEmit', test: 'vitest run' },
      }),
      'utf8',
    );

    await writeFile(
      join(repoRoot, 'src', 'orders', 'order-controller.ts'),
      `import { createOrder } from './order-service.js';
export function registerOrderRoutes(app: { post: (path: string, fn: unknown) => void }) {
  app.post('/orders', createOrder);
}
`,
      'utf8',
    );

    await writeFile(
      join(repoRoot, 'src', 'orders', 'order-service.ts'),
      `export async function createOrder(customerId: string): Promise<{ id: string }> {
  return { id: customerId };
}
`,
      'utf8',
    );

    await writeFile(
      join(repoRoot, 'prisma', 'schema.prisma'),
      `model Order {
  id String @id
  customerId String
}
`,
      'utf8',
    );

    await writeFile(
      join(repoRoot, 'java', 'OrderController.java'),
      `package com.example.orders;
import org.springframework.web.bind.annotation.GetMapping;
public class OrderController {
  @GetMapping("/api/v1/orders")
  public String listOrders() {
    return "ok";
  }
}
`,
      'utf8',
    );

    const registry = new ProjectRegistry('deterministic-only', { registryPath });
    registries.push(registry);
    const { app } = await createDaemonServer(registry);

    let projectId: string;
    try {
      const healthRes = await app.inject({ method: 'GET', url: '/health' });
      expect(healthRes.statusCode).toBe(200);
      expect(healthRes.json().status).toBe('ok');

      const invalidPathRes = await app.inject({
        method: 'POST',
        url: '/projects/validate-path',
        payload: { projectRoot: join(repoRoot, 'does-not-exist') },
      });
      expect(invalidPathRes.statusCode).toBe(200);
      expect(invalidPathRes.json().valid).toBe(false);

      const validPathRes = await app.inject({
        method: 'POST',
        url: '/projects/validate-path',
        payload: { projectRoot: repoRoot },
      });
      expect(validPathRes.statusCode).toBe(200);
      expect(validPathRes.json().valid).toBe(true);
      expect(validPathRes.json().isGitRepo).toBe(true);
      expect(validPathRes.json().hasPackageJson).toBe(true);

      const scanRes = await app.inject({
        method: 'POST',
        url: '/projects/scan',
        payload: { projectRoot: repoRoot, llmMode: 'deterministic-only' },
      });
      expect(scanRes.statusCode).toBe(200);
      const scanBody = scanRes.json() as {
        project: {
          id: string;
          name: string;
          filesCount: number;
          symbolsCount: number;
          flowsCount: number;
        };
      };
      expect(scanBody.project.filesCount).toBe(4);
      expect(scanBody.project.symbolsCount).toBeGreaterThanOrEqual(4);
      expect(scanBody.project.flowsCount).toBeGreaterThanOrEqual(1);

      projectId = scanBody.project.id;

      const overviewRes = await app.inject({
        method: 'GET',
        url: `/projects/${projectId}/overview`,
      });
      expect(overviewRes.statusCode).toBe(200);
      expect(overviewRes.json()).toMatchObject({
        id: projectId,
        name: scanBody.project.name,
        domainGlossary: expect.any(Object),
        directoryMap: expect.objectContaining({ projectId }),
        dependencyInventory: expect.objectContaining({
          manifestCount: expect.any(Number),
          dependencyCount: expect.any(Number),
          dependencies: expect.arrayContaining([
            expect.objectContaining({
              name: 'react',
              declaredVersion: '^19.0.0',
              manifestPath: 'package.json',
              specKind: 'semver',
            }),
          ]),
        }),
        insights: expect.any(Array),
      });
      expect(overviewRes.json()).toHaveProperty('architectureSummary');

      const missingOverviewRes = await app.inject({
        method: 'GET',
        url: '/projects/missing-project/overview',
      });
      expect(missingOverviewRes.statusCode).toBe(404);

      const directoryMapRes = await app.inject({
        method: 'GET',
        url: `/projects/${projectId}/directory-map`,
      });
      expect(directoryMapRes.statusCode).toBe(200);
      const directoryMapBody = directoryMapRes.json() as {
        indexedFilesCount: number;
        directories: Array<{
          path: string;
          purposeCategory: string;
          totalFileCount: number;
          evidencePaths: string[];
        }>;
      };
      expect(directoryMapBody.indexedFilesCount).toBe(scanBody.project.filesCount);
      expect(
        directoryMapBody.directories.find((directory) => directory.path === 'src/orders'),
      ).toMatchObject({
        purposeCategory: 'source',
        totalFileCount: 2,
        evidencePaths: expect.arrayContaining(['src/orders/order-controller.ts']),
      });

      const missingDirectoryMapRes = await app.inject({
        method: 'GET',
        url: '/projects/missing-project/directory-map',
      });
      expect(missingDirectoryMapRes.statusCode).toBe(404);

      // Cross-file impact query starting from order-service.ts must reach order-controller.ts via linked CALLS/IMPORTS
      const impactRes = await app.inject({
        method: 'POST',
        url: `/projects/${projectId}/simulate-impact`,
        payload: { query: 'createOrder', depth: 2, maxTokens: 6000 },
      });
      expect(impactRes.statusCode).toBe(200);
      const impactBody = impactRes.json() as {
        files: string[];
        symbols: Array<{ name: string }>;
      };
      expect(impactBody.symbols.map((s) => s.name)).toContain('createOrder');
      expect(impactBody.files).toContain('src/orders/order-controller.ts');

      const symbolsRes = await app.inject({
        method: 'GET',
        url: `/projects/${projectId}/symbols?filePath=src/orders/order-service.ts`,
      });
      expect(symbolsRes.statusCode).toBe(200);
      expect(
        (symbolsRes.json() as { symbols: Array<{ name: string }> }).symbols.map((s) => s.name),
      ).toContain('createOrder');

      const flowsBeforeRes = await app.inject({
        method: 'GET',
        url: `/projects/${projectId}/flows`,
      });
      expect(flowsBeforeRes.statusCode).toBe(200);
      const firstFlowId = (flowsBeforeRes.json() as { flows: Array<{ id: string }> }).flows[0]?.id;
      expect(firstFlowId).toBeTruthy();

      const updateFlowRes = await app.inject({
        method: 'PATCH',
        url: `/projects/${projectId}/flows/${firstFlowId}`,
        payload: {
          name: 'Order Creation Flow (Verified)',
          summary: 'Verified route -> service execution path',
          pathNodes: ['src/orders/order-controller.ts', 'src/orders/order-service.ts'],
          verified: true,
        },
      });
      expect(updateFlowRes.statusCode).toBe(200);
      expect(updateFlowRes.json().flow.name).toBe('Order Creation Flow (Verified)');
      expect(updateFlowRes.json().flow.verified).toBe(true);

      const compileRes = await app.inject({
        method: 'POST',
        url: `/projects/${projectId}/compile`,
        payload: {},
      });
      expect(compileRes.statusCode).toBe(200);

      const playbookMd = await readFile(
        join(repoRoot, '.repo-brain', 'shared', 'PLAYBOOK.md'),
        'utf8',
      );
      expect(playbookMd).toContain('Order Creation Flow (Verified)');

      // Integration status & hooks installation & Context Pack preview endpoints
      const hooksRes = await app.inject({
        method: 'POST',
        url: `/projects/${projectId}/install-hooks`,
      });
      expect(hooksRes.statusCode).toBe(200);
      expect(hooksRes.json().installedHooks).toEqual([
        'post-commit',
        'post-merge',
        'post-checkout',
      ]);

      const statusRes = await app.inject({
        method: 'GET',
        url: `/projects/${projectId}/integration-status`,
      });
      expect(statusRes.statusCode).toBe(200);
      expect(statusRes.json().hooksInstalled).toEqual({
        postCommit: true,
        postMerge: true,
        postCheckout: true,
      });
      expect(statusRes.json().compiledFilesCount).toBe(6);

      const packRes = await app.inject({
        method: 'GET',
        url: `/projects/${projectId}/context-pack`,
      });
      expect(packRes.statusCode).toBe(200);
      expect(packRes.json().files).toHaveLength(6);
    } finally {
      await app.close();
    }

    // Verify ProjectRegistry persistence across Daemon restarts
    registry.closeAll();
    await writeFile(
      join(repoRoot, '.repo-brain', 'shared', 'PLAYBOOK.md'),
      [
        '# E2E Architecture Playbook',
        '',
        '## 1. Architecture Overview',
        'Known project architecture.',
        '',
        '- **Active Files Indexed:** 4',
        '- **Symbols Indexed:** 4',
        '',
        '## 2. Domain Glossary',
        '- **Order**: A purchase request.',
        '',
        '## 3. Verified & Synthesized Business Flows',
        '*(No business flows synthesized yet)*',
        '',
      ].join('\r\n'),
      'utf8',
    );
    const restartedRegistry = new ProjectRegistry('deterministic-only', { registryPath });
    registries.push(restartedRegistry);
    expect(restartedRegistry.listProjects().map((p) => p.id)).toContain(projectId);
    expect(restartedRegistry.getProjectById(projectId)?.metadata).toMatchObject({
      architectureSummary: 'Known project architecture.',
      domainGlossary: { Order: 'A purchase request.' },
    });
  });
});

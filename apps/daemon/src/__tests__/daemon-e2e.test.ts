import { existsSync } from 'node:fs';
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
        directoryMap: expect.objectContaining({
          projectId,
          dependencies: expect.any(Array),
        }),
        dbEntities: expect.arrayContaining([
          expect.objectContaining({ tableName: 'Order' }),
        ]),
        conventions: expect.objectContaining({
          fileNaming: expect.any(Object),
          classNaming: expect.any(Object),
          functionNaming: expect.any(Object),
          loggingConvention: expect.any(Object),
          gitConventions: expect.any(Object),
        }),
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

      // Verify live dry-run preview works BEFORE compile without writing files to disk
      const preCompilePreviewRes = await app.inject({
        method: 'GET',
        url: `/projects/${projectId}/context-pack`,
      });
      expect(preCompilePreviewRes.statusCode).toBe(200);
      const preCompilePreview = preCompilePreviewRes.json() as {
        compiledAt: string | null;
        files: Array<{ fileName: string; exists: boolean; content: string }>;
      };
      expect(preCompilePreview.compiledAt).toBeNull();
      expect(preCompilePreview.files).toHaveLength(3);
      expect(preCompilePreview.files.every((f) => f.exists === false)).toBe(true);
      expect(
        preCompilePreview.files.find((f) => f.fileName === 'BUSINESS_FLOWS.md')?.content,
      ).toContain('Order Creation Flow (Verified)');

      const compileRes = await app.inject({
        method: 'POST',
        url: `/projects/${projectId}/compile`,
        payload: {},
      });
      expect(compileRes.statusCode).toBe(200);

      const flowsMd = await readFile(
        join(repoRoot, '.repo-brain', 'shared', 'BUSINESS_FLOWS.md'),
        'utf8',
      );
      expect(flowsMd).toContain('Order Creation Flow (Verified)');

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
      expect(statusRes.json().compiledFilesCount).toBe(3);

      const packRes = await app.inject({
        method: 'GET',
        url: `/projects/${projectId}/context-pack`,
      });
      expect(packRes.statusCode).toBe(200);
      expect(packRes.json().files).toHaveLength(3);

      // Verify CORS preflight allows DELETE and PATCH methods for Desktop browser/Electron requests
      const corsPreflight = await app.inject({
        method: 'OPTIONS',
        url: `/projects/${projectId}`,
        headers: {
          origin: 'http://localhost:5173',
          'access-control-request-method': 'DELETE',
        },
      });
      expect(corsPreflight.statusCode).toBe(204);
      expect(corsPreflight.headers['access-control-allow-methods']).toContain('DELETE');

      // Verify project deletion removes registry entry and optional .repo-brain/ directory on disk
      const deleteTargetRoot = await mkdtemp(join(tmpdir(), 'repo-brain-del-'));
      tempDirs.push(deleteTargetRoot);
      const tempProject = registry.getOrCreateProject(deleteTargetRoot);
      const delRes = await app.inject({
        method: 'DELETE',
        url: `/projects/${tempProject.id}?deleteArtifacts=true`,
      });
      expect(delRes.statusCode).toBe(200);
      expect(delRes.json()).toEqual({
        removed: true,
        id: tempProject.id,
        deletedArtifacts: true,
      });
      expect(registry.getProjectById(tempProject.id)).toBeUndefined();
      expect(existsSync(join(deleteTargetRoot, '.repo-brain'))).toBe(false);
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

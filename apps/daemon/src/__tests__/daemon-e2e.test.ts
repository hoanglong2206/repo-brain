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

  it('scans TS + Java + Prisma + SQL repo, simulates impact subgraph, approves learned rule, and compiles shared Context Pack', async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), 'repo-brain-e2e-'));
    tempDirs.push(repoRoot);

    await mkdir(join(repoRoot, 'src', 'orders'), { recursive: true });
    await mkdir(join(repoRoot, 'prisma'), { recursive: true });
    await mkdir(join(repoRoot, 'java'), { recursive: true });

    await writeFile(
      join(repoRoot, 'package.json'),
      JSON.stringify({
        name: 'e2e-sample',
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

    const registry = new ProjectRegistry('deterministic-only');
    registries.push(registry);
    const { app } = await createDaemonServer(registry);

    try {
      const healthRes = await app.inject({ method: 'GET', url: '/health' });
      expect(healthRes.statusCode).toBe(200);
      expect(healthRes.json().status).toBe('ok');

      const scanRes = await app.inject({
        method: 'POST',
        url: '/projects/scan',
        payload: { projectRoot: repoRoot, llmMode: 'deterministic-only' },
      });
      expect(scanRes.statusCode).toBe(200);
      const scanBody = scanRes.json() as {
        project: { id: string; filesCount: number; symbolsCount: number; flowsCount: number };
      };
      expect(scanBody.project.filesCount).toBe(4);
      expect(scanBody.project.symbolsCount).toBeGreaterThanOrEqual(4);
      expect(scanBody.project.flowsCount).toBeGreaterThanOrEqual(1);

      const projectId = scanBody.project.id;

      const impactRes = await app.inject({
        method: 'POST',
        url: `/projects/${projectId}/simulate-impact`,
        payload: { query: 'createOrder', depth: 2, maxTokens: 6000 },
      });
      expect(impactRes.statusCode).toBe(200);
      const impactBody = impactRes.json() as { symbols: Array<{ name: string }> };
      expect(impactBody.symbols.map((s) => s.name)).toContain('createOrder');

      const proposeRes = await app.inject({
        method: 'POST',
        url: `/projects/${projectId}/learned-rules`,
        payload: {
          prContext: 'PR #7',
          reviewComment: 'Always validate order payloads using Zod.',
          suggestedScope: 'src/orders/**',
        },
      });
      expect(proposeRes.statusCode).toBe(200);
      const proposedId = (proposeRes.json() as { rule: { id: string } }).rule.id;

      const approveRes = await app.inject({
        method: 'PATCH',
        url: `/projects/${projectId}/learned-rules/${proposedId}`,
        payload: { status: 'approved' },
      });
      expect(approveRes.statusCode).toBe(200);

      const compileRes = await app.inject({
        method: 'POST',
        url: `/projects/${projectId}/compile`,
        payload: {},
      });
      expect(compileRes.statusCode).toBe(200);

      const learnedMd = await readFile(
        join(repoRoot, '.repo-brain', 'shared', 'LEARNED_RULES.md'),
        'utf8',
      );
      expect(learnedMd).toContain('Always validate order payloads using Zod.');
    } finally {
      await app.close();
    }
  });
});

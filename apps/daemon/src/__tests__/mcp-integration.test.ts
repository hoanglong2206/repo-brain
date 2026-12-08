import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GetGoldenExemplarsOutputSchema,
  GetProjectPlaybookOutputSchema,
  GetVerificationProfileOutputSchema,
  PlanTaskContextOutputSchema,
  QueryImpactSubgraphOutputSchema,
} from '@repo-brain/contracts';
import { createDaemonServer } from '../http/server.js';
import { ProjectRegistry } from '../project-registry.js';

function extractJsonToolText(result: {
  content?: Array<{ type: string; text?: string }>;
}): unknown {
  const firstText = result.content?.find((item) => item.type === 'text')?.text;
  if (!firstText) {
    throw new Error('MCP tool response did not contain a text content block.');
  }
  return JSON.parse(firstText);
}

describe('MCP Server Integration (Streamable HTTP Client)', () => {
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

  it('connects a real MCP Client and executes all 4 tools against compiled project intelligence', async () => {
    const repoRoot = await mkdtemp(join(tmpdir(), 'repo-brain-mcp-repo-'));
    const registryHome = await mkdtemp(join(tmpdir(), 'repo-brain-mcp-home-'));
    tempDirs.push(repoRoot, registryHome);

    await mkdir(join(repoRoot, 'src', 'payments'), { recursive: true });
    await mkdir(join(repoRoot, 'prisma'), { recursive: true });

    await writeFile(
      join(repoRoot, 'package.json'),
      JSON.stringify({
        name: 'mcp-sample-app',
        scripts: {
          lint: 'eslint src',
          typecheck: 'tsc --noEmit',
          test: 'vitest run',
          build: 'tsc',
        },
      }),
      'utf8',
    );

    await writeFile(
      join(repoRoot, 'src', 'payments', 'payment-controller.ts'),
      `import { chargeCustomer } from './payment-service.js';
export function registerPaymentRoutes(app: { post: (p: string, fn: unknown) => void }) {
  app.post('/payments', chargeCustomer);
}
`,
      'utf8',
    );

    await writeFile(
      join(repoRoot, 'src', 'payments', 'payment-service.ts'),
      `export async function chargeCustomer(accountId: string, amount: number): Promise<{ ok: boolean }> {
  return { ok: Boolean(accountId && amount > 0) };
}
`,
      'utf8',
    );

    await writeFile(
      join(repoRoot, 'prisma', 'schema.prisma'),
      `model Payment {
  id String @id
  accountId String
}
`,
      'utf8',
    );

    const registry = new ProjectRegistry('deterministic-only', {
      registryPath: join(registryHome, 'registry.json'),
    });
    registries.push(registry);

    const { app } = await createDaemonServer(registry);
    const listenAddress = await app.listen({ host: '127.0.0.1', port: 0 });
    const mcpUrl = new URL(`${listenAddress}/mcp`);

    const client = new Client({
      name: 'repo-brain-test-client',
      version: '1.0.0',
    });
    const transport = new StreamableHTTPClientTransport(mcpUrl, {
      requestInit: {
        headers: {
          'x-repo-brain-project': repoRoot,
        },
      },
    });

    try {
      // Seed and compile target repository before MCP client calls
      const scanRes = await app.inject({
        method: 'POST',
        url: '/projects/scan',
        payload: { projectRoot: repoRoot, llmMode: 'deterministic-only', autoCompile: true },
      });
      expect(scanRes.statusCode).toBe(200);
      const scanBody = scanRes.json() as { project: { id: string; compiledAt: string | null } };
      const projectId = scanBody.project.id;
      expect(scanBody.project.compiledAt).toBeTruthy();

      const compileRes = await app.inject({
        method: 'POST',
        url: `/projects/${projectId}/compile`,
        payload: {},
      });
      expect(compileRes.statusCode).toBe(200);

      await client.connect(transport);

      // 1. Verify all 5 MCP tools are registered
      const listed = await client.listTools();
      expect(listed.tools.map((t) => t.name).sort()).toEqual([
        'get_golden_exemplars',
        'get_project_playbook',
        'get_verification_profile',
        'plan_task_context',
        'query_impact_subgraph',
      ]);

      // 2. get_project_playbook
      const playbookRaw = await client.callTool({
        name: 'get_project_playbook',
        arguments: {},
      });
      const playbook = GetProjectPlaybookOutputSchema.parse(
        extractJsonToolText(playbookRaw as { content?: Array<{ type: string; text?: string }> }),
      );
      expect(playbook.playbookMarkdown).toContain('App 2 Task Routing & Business Flows');
      expect(playbook.playbookMarkdown).toContain('POST /payments');

      // 2b. get_project_playbook filtered by domain keeps full feature block lines
      const domainPlaybookRaw = await client.callTool({
        name: 'get_project_playbook',
        arguments: { domains: ['payments'] },
      });
      const domainPlaybook = GetProjectPlaybookOutputSchema.parse(
        extractJsonToolText(domainPlaybookRaw as { content?: Array<{ type: string; text?: string }> }),
      );
      expect(domainPlaybook.playbookMarkdown).toContain('POST /payments');
      expect(domainPlaybook.playbookMarkdown).toContain('payment-service.ts');

      // 3. query_impact_subgraph
      const impactRaw = await client.callTool({
        name: 'query_impact_subgraph',
        arguments: {
          query: 'chargeCustomer',
          depth: 2,
          maxTokens: 6000,
        },
      });
      const impact = QueryImpactSubgraphOutputSchema.parse(
        extractJsonToolText(impactRaw as { content?: Array<{ type: string; text?: string }> }),
      );
      expect(impact.symbols.map((s) => s.name)).toContain('chargeCustomer');
      expect(impact.files).toContain('src/payments/payment-controller.ts');
      expect(impact.estimatedTokens).toBeLessThanOrEqual(6000);

      // 4. get_golden_exemplars
      const exemplarRaw = await client.callTool({
        name: 'get_golden_exemplars',
        arguments: { category: 'domain-service' },
      });
      const exemplars = GetGoldenExemplarsOutputSchema.parse(
        extractJsonToolText(exemplarRaw as { content?: Array<{ type: string; text?: string }> }),
      );
      expect(exemplars.exemplars.length).toBeGreaterThanOrEqual(1);

      // 5. get_verification_profile
      const verifyRaw = await client.callTool({
        name: 'get_verification_profile',
        arguments: { affectedPaths: ['src/payments/payment-service.ts'] },
      });
      const verifyProfile = GetVerificationProfileOutputSchema.parse(
        extractJsonToolText(verifyRaw as { content?: Array<{ type: string; text?: string }> }),
      );
      expect(verifyProfile.matchedProfiles.length).toBeGreaterThanOrEqual(1);

      // 6. plan_task_context MCP tool + HTTP task-bundle + watcher toggle
      const taskPlanRaw = await client.callTool({
        name: 'plan_task_context',
        arguments: { task: 'Update chargeCustomer payment flow' },
      });
      const taskPlan = PlanTaskContextOutputSchema.parse(
        extractJsonToolText(taskPlanRaw as { content?: Array<{ type: string; text?: string }> }),
      );
      expect(taskPlan.impactFiles).toContain('src/payments/payment-service.ts');
      expect(taskPlan.matchedFlows.length).toBeGreaterThanOrEqual(1);
      expect(taskPlan.verificationProfiles.length).toBeGreaterThanOrEqual(1);
      expect(taskPlan.codingStandardHints).toBeDefined();

      const tightBudgetRaw = await client.callTool({
        name: 'plan_task_context',
        arguments: { task: 'Update chargeCustomer payment flow', maxTokens: 450 },
      });
      const tightBudget = PlanTaskContextOutputSchema.parse(
        extractJsonToolText(tightBudgetRaw as { content?: Array<{ type: string; text?: string }> }),
      );
      expect(tightBudget.estimatedTokens).toBeLessThanOrEqual(450);

      const bundleHttp = await app.inject({
        method: 'POST',
        url: `/projects/${projectId}/task-bundle`,
        payload: { task: 'chargeCustomer payment' },
      });
      expect(bundleHttp.statusCode).toBe(200);
      expect(PlanTaskContextOutputSchema.parse(bundleHttp.json()).estimatedTokens).toBeGreaterThan(0);

      const watchOn = await app.inject({
        method: 'POST',
        url: `/projects/${projectId}/watcher`,
        payload: { enabled: true },
      });
      expect(watchOn.statusCode).toBe(200);
      const watchOff = await app.inject({
        method: 'POST',
        url: `/projects/${projectId}/watcher`,
        payload: { enabled: false },
      });
      expect(watchOff.statusCode).toBe(200);
      expect((watchOff.json() as { watcherActive: boolean }).watcherActive).toBe(false);
    } finally {
      await transport.close().catch(() => undefined);
      await client.close().catch(() => undefined);
      await app.close();
    }
  });
});

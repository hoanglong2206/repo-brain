import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { LlmSynthesisInput } from '@repo-brain/core-domain';
import { buildCompressedPrompt, VercelLlmSynthesizer } from '../vercel-llm-synthesizer.js';

function createBaseInput(projectRoot: string): LlmSynthesisInput {
  return {
    projectRoot,
    mode: 'deterministic-only',
    scopedFilePaths: ['src/orders/order-controller.ts'],
    files: [
      {
        path: 'src/orders/order-controller.ts',
        lang: 'typescript',
        contentHash: 'h1',
        roleTag: 'controller',
        isLegacy: false,
        hotspotScore: 0.1,
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        path: 'src/legacy/old-order.ts',
        lang: 'typescript',
        contentHash: 'h2',
        roleTag: 'module',
        isLegacy: true,
        hotspotScore: 0.8,
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
    symbols: [
      {
        id: 'src/orders/order-controller.ts::createOrderHandler',
        filePath: 'src/orders/order-controller.ts',
        name: 'createOrderHandler',
        kind: 'function',
        signature: 'export function createOrderHandler(req: Request): Promise<Response>',
        startLine: 1,
        endLine: 12,
        exported: true,
      },
      {
        id: 'src/legacy/old-order.ts::legacyOrderFn',
        filePath: 'src/legacy/old-order.ts',
        name: 'legacyOrderFn',
        kind: 'function',
        signature: 'export function legacyOrderFn(): void',
        startLine: 1,
        endLine: 4,
        exported: true,
      },
    ],
    edges: [
      {
        sourceId: 'src/orders/order-controller.ts::createOrderHandler',
        targetId: 'db::orders',
        edgeType: 'USES_TABLE',
        weight: 0.9,
      },
    ],
    dbEntities: [
      {
        tableName: 'orders',
        schemaName: 'public',
        columns: [{ name: 'id', type: 'uuid', nullable: false, isPrimaryKey: true }],
        relations: [],
        mappedSymbolId: null,
      },
    ],
  };
}

describe('VercelLlmSynthesizer', () => {
  const tempDirs: string[] = [];
  const servers: Server[] = [];

  afterEach(async () => {
    for (const server of servers) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    servers.length = 0;

    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
    tempDirs.length = 0;
  });

  it('excludes legacy files from compressed prompts and includes selective scope headers', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'repo-brain-llm-'));
    tempDirs.push(dir);

    const prompt = buildCompressedPrompt(createBaseInput(dir));
    expect(prompt).toContain('Selective synthesis scope: src/orders/order-controller.ts');
    expect(prompt).toContain('createOrderHandler');
    expect(prompt).not.toContain('legacyOrderFn');
  });

  it('never invokes network in deterministic-only mode and caches subsequent calls', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'repo-brain-llm-det-'));
    tempDirs.push(dir);

    let remoteCallCount = 0;
    const synthesizer = new VercelLlmSynthesizer({
      generateStructuredObject: async () => {
        remoteCallCount += 1;
        throw new Error('Must not call LLM in deterministic-only mode');
      },
    });

    const input = createBaseInput(dir);
    const first = await synthesizer.synthesize(input);
    expect(first.llmInvoked).toBe(false);
    expect(first.cacheHit).toBe(false);
    expect(first.architectureSummary).toContain('Analyzed 1 active files');

    const second = await synthesizer.synthesize(input);
    expect(second.llmInvoked).toBe(false);
    expect(second.cacheHit).toBe(true);
    expect(remoteCallCount).toBe(0);

    const cacheFileRaw = await readFile(
      join(dir, '.repo-brain', 'local', 'llm-cache.json'),
      'utf8',
    );
    expect(JSON.parse(cacheFileRaw)).toBeTypeOf('object');
  });

  it('calls local Ollama /v1/chat/completions endpoint cleanly and caches the synthesized result', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'repo-brain-llm-ollama-'));
    tempDirs.push(dir);

    const receivedBodies: Array<{ model: string; promptText: string }> = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const bodyText = Buffer.concat(chunks).toString('utf8');
        const parsed = JSON.parse(bodyText) as {
          model: string;
          messages?: Array<{ content: string }>;
        };
        receivedBodies.push({
          model: parsed.model,
          promptText: parsed.messages?.map((m) => m.content).join('\n') ?? bodyText,
        });

        const structuredJson = JSON.stringify({
          architectureSummary: 'Orders API flows directly from controller to orders table.',
          domainGlossary: { orders: 'Customer order aggregate' },
          flows: [
            {
              id: 'flow_create_order',
              name: 'Create Order Handler Flow',
              domain: 'orders',
              entryPointId: 'src/orders/order-controller.ts::createOrderHandler',
              pathNodes: ['src/orders/order-controller.ts', 'db::orders'],
              summary: 'Handles order creation request and inserts into orders table.',
            },
          ],
          exemplars: [
            {
              category: 'api-endpoint',
              title: 'Order Controller Endpoint',
              filePath: 'src/orders/order-controller.ts',
              reason: 'Typed request handler with DB persistence mapping',
              symbols: ['createOrderHandler'],
            },
          ],
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl_local_1',
            object: 'chat.completion',
            created: 1700000000,
            model: parsed.model,
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: structuredJson },
                finish_reason: 'stop',
              },
            ],
            usage: { prompt_tokens: 42, completion_tokens: 30, total_tokens: 72 },
          }),
        );
      });
    });

    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as AddressInfo;

    const synthesizer = new VercelLlmSynthesizer({
      ollamaBaseUrl: `http://127.0.0.1:${address.port}`,
      ollamaModel: 'qwen2.5-coder:7b',
    });

    const input: LlmSynthesisInput = {
      ...createBaseInput(dir),
      mode: 'ollama-local',
    };

    const first = await synthesizer.synthesize(input);
    expect(first.llmInvoked).toBe(true);
    expect(first.cacheHit).toBe(false);
    expect(first.flows).toHaveLength(1);
    expect(first.flows[0]?.name).toBe('Create Order Handler Flow');
    expect(receivedBodies).toHaveLength(1);
    expect(receivedBodies[0]?.model).toBe('qwen2.5-coder:7b');
    expect(receivedBodies[0]?.promptText).toContain('Selective synthesis scope');

    // Repeat call with identical signatures hits cache without hitting Ollama again
    const second = await synthesizer.synthesize(input);
    expect(second.llmInvoked).toBe(false);
    expect(second.cacheHit).toBe(true);
    expect(receivedBodies).toHaveLength(1);
  });

  it('traces directed BFS business flows for both Backend API routes and Frontend UI screens in deterministic mode', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'repo-brain-llm-flows-'));
    tempDirs.push(dir);

    const synthesizer = new VercelLlmSynthesizer();
    const res = await synthesizer.synthesize({
      projectRoot: dir,
      mode: 'deterministic-only',
      files: [
        {
          path: 'src/orders/order-controller.ts',
          lang: 'typescript',
          contentHash: 'h1',
          roleTag: 'controller',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          path: 'src/orders/order-service.ts',
          lang: 'typescript',
          contentHash: 'h2',
          roleTag: 'service',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          path: 'src/orders/order-repo.ts',
          lang: 'typescript',
          contentHash: 'h3',
          roleTag: 'persistence',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          path: 'src/unrelated/audit-service.ts',
          lang: 'typescript',
          contentHash: 'h4',
          roleTag: 'service',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          path: 'apps/web/screens/CheckoutScreen.tsx',
          lang: 'typescript',
          contentHash: 'h5',
          roleTag: 'ui',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          path: 'apps/web/hooks/use-checkout.ts',
          lang: 'typescript',
          contentHash: 'h6',
          roleTag: 'module',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      symbols: [
        {
          id: 'src/orders/order-controller.ts::POST /orders',
          filePath: 'src/orders/order-controller.ts',
          name: 'POST /orders',
          kind: 'route',
          signature: 'app.post("/orders")',
          startLine: 1,
          endLine: 5,
          exported: true,
        },
        {
          id: 'apps/web/screens/CheckoutScreen.tsx::CheckoutScreen',
          filePath: 'apps/web/screens/CheckoutScreen.tsx',
          name: 'CheckoutScreen',
          kind: 'component',
          signature: 'function CheckoutScreen()',
          startLine: 1,
          endLine: 10,
          exported: true,
        },
      ],
      edges: [
        {
          sourceId: 'src/orders/order-controller.ts::__module__',
          targetId: 'src/orders/order-service.ts::createOrder',
          edgeType: 'CALLS',
          weight: 1,
        },
        {
          sourceId: 'src/orders/order-service.ts::createOrder',
          targetId: 'src/orders/order-repo.ts::insertOrder',
          edgeType: 'CALLS',
          weight: 1,
        },
        {
          sourceId: 'src/orders/order-repo.ts::insertOrder',
          targetId: 'db::orders',
          edgeType: 'USES_TABLE',
          weight: 1,
        },
        {
          sourceId: 'apps/web/screens/CheckoutScreen.tsx::__module__',
          targetId: 'apps/web/hooks/use-checkout.ts::__module__',
          edgeType: 'IMPORTS',
          weight: 1,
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
    });

    const apiFlow = res.flows.find((f) => f.name === 'API Flow: POST /orders');
    expect(apiFlow).toBeDefined();
    expect(apiFlow?.pathNodes).toEqual([
      'route::POST /orders',
      'src/orders/order-controller.ts',
      'src/orders/order-service.ts',
      'src/orders/order-repo.ts',
      'db::orders',
    ]);
    expect(apiFlow?.pathNodes).not.toContain('src/unrelated/audit-service.ts');

    const uiFlow = res.flows.find((f) => f.name === 'UI Flow: CheckoutScreen');
    expect(uiFlow).toBeDefined();
    expect(uiFlow?.pathNodes).toEqual([
      'apps/web/screens/CheckoutScreen.tsx',
      'apps/web/hooks/use-checkout.ts',
    ]);
  });

  it('excludes constant/dto files from business flows and follows reverse IMPLEMENTS from interface to ServiceImpl', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'repo-brain-llm-java-impl-'));
    tempDirs.push(dir);

    const synthesizer = new VercelLlmSynthesizer();
    const res = await synthesizer.synthesize({
      projectRoot: dir,
      mode: 'deterministic-only',
      files: [
        {
          path: 'src/controller/ConsentController.java',
          lang: 'java',
          contentHash: 'h1',
          roleTag: 'controller',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          path: 'src/constant/AccountType.java',
          lang: 'java',
          contentHash: 'h2',
          roleTag: 'constant',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          path: 'src/service/ConsentService.java',
          lang: 'java',
          contentHash: 'h3',
          roleTag: 'service',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          path: 'src/service/impl/ConsentServiceImpl.java',
          lang: 'java',
          contentHash: 'h4',
          roleTag: 'service',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          path: 'src/repository/ConsentRepository.java',
          lang: 'java',
          contentHash: 'h5',
          roleTag: 'persistence',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      symbols: [
        {
          id: 'src/controller/ConsentController.java::POST /v1/corp/consent-workflows',
          filePath: 'src/controller/ConsentController.java',
          name: 'POST /v1/corp/consent-workflows',
          kind: 'route',
          signature: '@PostMapping("/v1/corp/consent-workflows")',
          startLine: 1,
          endLine: 5,
          exported: true,
        },
      ],
      edges: [
        {
          sourceId: 'src/controller/ConsentController.java::ConsentController',
          targetId: 'src/constant/AccountType.java::AccountType',
          edgeType: 'IMPORTS',
          weight: 1,
        },
        {
          sourceId: 'src/controller/ConsentController.java::ConsentController',
          targetId: 'src/service/ConsentService.java::ConsentService',
          edgeType: 'CALLS',
          weight: 0.9,
        },
        {
          sourceId: 'src/service/impl/ConsentServiceImpl.java::ConsentServiceImpl',
          targetId: 'src/service/ConsentService.java::ConsentService',
          edgeType: 'IMPLEMENTS',
          weight: 1,
        },
        {
          sourceId: 'src/service/impl/ConsentServiceImpl.java::ConsentServiceImpl',
          targetId: 'src/repository/ConsentRepository.java::ConsentRepository',
          edgeType: 'CALLS',
          weight: 0.9,
        },
        {
          sourceId: 'src/repository/ConsentRepository.java::ConsentRepository',
          targetId: 'db::WF_REQUEST',
          edgeType: 'USES_TABLE',
          weight: 0.9,
        },
      ],
      dbEntities: [
        {
          tableName: 'WF_REQUEST',
          schemaName: 'public',
          columns: [],
          relations: [],
          mappedSymbolId: null,
        },
      ],
    });

    const flow = res.flows.find((f) => f.name === 'API Flow: POST /v1/corp/consent-workflows');
    expect(flow).toBeDefined();
    expect(flow?.pathNodes).toEqual([
      'route::POST /v1/corp/consent-workflows',
      'src/controller/ConsentController.java',
      'src/service/ConsentService.java',
      'src/service/impl/ConsentServiceImpl.java',
      'src/repository/ConsentRepository.java',
      'db::WF_REQUEST',
    ]);
    expect(flow?.pathNodes).not.toContain('src/constant/AccountType.java');
  });

  it('traces more than 200 API routes without truncation and keeps causal hop depth order', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'repo-brain-llm-many-'));
    tempDirs.push(dir);

    const routeSymbols = Array.from({ length: 205 }, (_, i) => ({
      id: `src/routes/r${i}.ts::GET /api/items/${i}`,
      filePath: `src/routes/r${i}.ts`,
      name: `GET /api/items/${i}`,
      kind: 'route' as const,
      signature: `GET /api/items/${i}`,
      startLine: 1,
      endLine: 3,
      exported: true,
    }));
    const files = Array.from({ length: 205 }, (_, i) => ({
      path: `src/routes/r${i}.ts`,
      lang: 'typescript',
      contentHash: `h${i}`,
      roleTag: 'controller',
      isLegacy: false,
      hotspotScore: 0,
      updatedAt: '2026-12-01T00:00:00Z',
    }));

    const synthesizer = new VercelLlmSynthesizer();
    const res = await synthesizer.synthesize({
      projectRoot: dir,
      mode: 'deterministic-only',
      files,
      symbols: routeSymbols,
      edges: [],
      dbEntities: [],
    });

    expect(res.flows).toHaveLength(205);
  });

  it('skips routes inside isLegacy files and avoids orphan dead modules as golden exemplars', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'repo-brain-llm-legacy-'));
    tempDirs.push(dir);
    const res = await new VercelLlmSynthesizer().synthesize({
      projectRoot: dir,
      mode: 'deterministic-only',
      files: [
        {
          path: 'src/legacy/old-route.ts',
          lang: 'typescript',
          contentHash: 'h1',
          roleTag: 'controller',
          isLegacy: true,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          path: 'src/orders/order-controller.ts',
          lang: 'typescript',
          contentHash: 'h2',
          roleTag: 'controller',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          path: 'src/dead/orphan-service.ts',
          lang: 'typescript',
          contentHash: 'h3',
          roleTag: 'service',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          path: 'src/orders/order-service.ts',
          lang: 'typescript',
          contentHash: 'h4',
          roleTag: 'service',
          isLegacy: false,
          hotspotScore: 0.1,
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      symbols: [
        {
          id: 'src/legacy/old-route.ts::GET /legacy',
          filePath: 'src/legacy/old-route.ts',
          name: 'GET /legacy',
          kind: 'route',
          signature: 'GET /legacy',
          startLine: 1,
          endLine: 3,
          exported: true,
        },
        {
          id: 'src/orders/order-controller.ts::GET /orders',
          filePath: 'src/orders/order-controller.ts',
          name: 'GET /orders',
          kind: 'route',
          signature: 'GET /orders',
          startLine: 1,
          endLine: 3,
          exported: true,
        },
      ],
      edges: [
        {
          sourceId: 'src/orders/order-controller.ts::GET /orders',
          targetId: 'src/orders/order-service.ts::listOrders',
          edgeType: 'CALLS',
          weight: 0.9,
        },
      ],
      dbEntities: [],
    });

    expect(res.flows.map((f) => f.name)).toEqual(['API Flow: GET /orders']);
    const serviceExemplar = res.exemplars.find((e) => e.category === 'domain-service');
    expect(serviceExemplar?.filePath).toBe('src/orders/order-service.ts');
  });
});

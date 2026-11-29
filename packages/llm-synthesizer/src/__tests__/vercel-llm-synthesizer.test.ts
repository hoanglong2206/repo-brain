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
});

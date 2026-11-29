import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { runNotifySyncCommand } from '../commands/notify-sync.js';

describe('CLI notify-sync command', () => {
  const servers: Server[] = [];

  afterEach(async () => {
    process.exitCode = undefined;
    for (const server of servers) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    servers.length = 0;
  });

  it('completes within 50ms when daemon responds promptly', async () => {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            repoId: 'proj_fast',
            synced: true,
            reason: 'updated',
            changedFilesCount: 1,
            semanticChangeDetected: false,
            llmInvoked: false,
            fromSha: 'abc111',
            toSha: 'def222',
            durationMs: 4,
          }),
        );
      });
    });

    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as AddressInfo;

    const start = performance.now();
    await runNotifySyncCommand({
      path: '.',
      daemon: `http://127.0.0.1:${address.port}`,
      timeoutMs: 45,
      quiet: true,
    });
    const elapsedMs = performance.now() - start;

    expect(process.exitCode).toBeUndefined();
    expect(elapsedMs).toBeLessThan(50);
  });

  it('aborts promptly instead of blocking git hooks when daemon stalls', async () => {
    const pendingTimers: ReturnType<typeof setTimeout>[] = [];
    const server = createServer((_req, res) => {
      const timer = setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200);
          res.end('{}');
        }
      }, 400);
      pendingTimers.push(timer);
    });

    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as AddressInfo;

    const start = performance.now();
    await runNotifySyncCommand({
      path: '.',
      daemon: `http://127.0.0.1:${address.port}`,
      timeoutMs: 35,
      quiet: true,
    });
    const elapsedMs = performance.now() - start;

    for (const timer of pendingTimers) {
      clearTimeout(timer);
    }

    // Must abort strictly before the 400ms daemon stall completes
    expect(elapsedMs).toBeLessThan(200);
  });
});

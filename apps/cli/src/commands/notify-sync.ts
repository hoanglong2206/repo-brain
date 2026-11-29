import { resolve } from 'node:path';
import { IncrementalSyncRequestSchema, SyncResultDtoSchema } from '@repo-brain/contracts';

export interface NotifySyncOptions {
  path?: string;
  daemon?: string;
  timeoutMs?: number;
  quiet?: boolean;
}

export async function runNotifySyncCommand(options: NotifySyncOptions): Promise<void> {
  const projectRoot = resolve(options.path ?? '.');
  const daemonUrl = (options.daemon ?? 'http://127.0.0.1:7432').replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? 45;

  const body = IncrementalSyncRequestSchema.parse({
    projectRoot,
    triggerSource: 'git-hook',
  });

  try {
    const res = await fetch(`${daemonUrl}/projects/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      if (!options.quiet) {
        console.error(`Daemon returned HTTP ${res.status}`);
        process.exitCode = 1;
      }
      return;
    }

    const data = SyncResultDtoSchema.parse(await res.json());
    if (!options.quiet) {
      console.log(
        `Sync ${data.reason}: ${data.changedFilesCount} changed file(s), semanticChange=${data.semanticChangeDetected}, llmInvoked=${data.llmInvoked} (${data.durationMs}ms)`,
      );
    }
  } catch (err) {
    if (!options.quiet) {
      console.error(
        `Could not notify daemon within ${timeoutMs}ms (${err instanceof Error ? err.message : 'network error'}).`,
      );
      process.exitCode = 1;
    }
  }
}

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { LlmMode, RunFullScanOutput, ScanProgressEvent } from '@repo-brain/core-domain';
import { logger } from '../logger.js';
import type { ManagedProject } from '../project-registry.js';
import type { ScanWorkerMessage, ScanWorkerPayload } from './scan-worker.js';

export class ScanWorkerPool {
  async runScan(
    project: ManagedProject,
    llmMode: LlmMode,
    onProgress: (event: ScanProgressEvent) => void,
  ): Promise<RunFullScanOutput> {
    const currentFile = fileURLToPath(import.meta.url);
    const workerJsUrl = new URL('./scan-worker.js', import.meta.url);
    const workerTsUrl = new URL('./scan-worker.ts', import.meta.url);

    // Run in isolated Worker Thread when compiled JS worker exists or running under Bun
    const canSpawnJsWorker = currentFile.endsWith('.js') && existsSync(fileURLToPath(workerJsUrl));
    const canSpawnBunTsWorker =
      typeof process.versions?.bun === 'string' && existsSync(fileURLToPath(workerTsUrl));

    if (canSpawnJsWorker || canSpawnBunTsWorker) {
      const workerUrl = canSpawnJsWorker ? workerJsUrl : workerTsUrl;
      const sqlitePath = join(project.rootPath, '.repo-brain', 'local', 'graph.sqlite');

      return new Promise<RunFullScanOutput>((resolve, reject) => {
        const worker = new Worker(workerUrl, {
          workerData: {
            repoId: project.id,
            projectRoot: project.rootPath,
            sqlitePath,
            llmMode,
          } satisfies ScanWorkerPayload,
        });

        let finishedOutput: RunFullScanOutput | undefined;
        let settled = false;

        worker.on('message', (msg: ScanWorkerMessage) => {
          if (msg.type === 'progress') {
            onProgress(msg.event);
          } else if (msg.type === 'done') {
            finishedOutput = msg.output;
          } else if (msg.type === 'error') {
            if (!settled) {
              settled = true;
              reject(new Error(msg.message));
            }
          }
        });

        worker.on('error', (err: unknown) => {
          const errMessage = err instanceof Error ? err.message : String(err);
          logger.error({ component: 'worker.scan', err: errMessage }, 'Scan worker crashed');
          if (!settled) {
            settled = true;
            reject(err instanceof Error ? err : new Error(errMessage));
          }
        });

        worker.on('exit', (code) => {
          if (settled) return;
          settled = true;
          if (finishedOutput !== undefined && code === 0) {
            resolve(finishedOutput);
          } else {
            reject(new Error(`Scan worker exited with code ${code}`));
          }
        });
      });
    }

    // Fallback in-process async execution when running TS sources directly on Node without compiled worker
    const result = await project.runFullScan.execute({
      repoId: project.id,
      projectRoot: project.rootPath,
      llmMode,
      onProgress,
    });

    if (!result.ok) {
      throw new Error(result.error.message);
    }
    return result.value;
  }
}

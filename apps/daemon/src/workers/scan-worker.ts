import { parentPort, workerData } from 'node:worker_threads';
import { createDefaultLanguageRegistry } from '@repo-brain/analyzer-ast';
import { DbSchemaExtractor } from '@repo-brain/analyzer-db';
import { GitIntelligenceMiner } from '@repo-brain/analyzer-git';
import {
  ConventionInspector,
  DirectoryMapBuilder,
  ProjectProfiler,
  createBusinessCapabilitiesBuilder,
} from '@repo-brain/analyzer-project';
import {
  RunFullScanUseCase,
  type LlmMode,
  type RunFullScanOutput,
  type ScanProgressEvent,
} from '@repo-brain/core-domain';
import { VercelLlmSynthesizer } from '@repo-brain/llm-synthesizer';
import { SqliteGraphRepository } from '@repo-brain/storage-sqlite';
import { NodeWorkspaceReader } from '../workspace-reader.js';

export interface ScanWorkerPayload {
  repoId: string;
  projectRoot: string;
  sqlitePath: string;
  llmMode: LlmMode;
}

export type ScanWorkerMessage =
  | { type: 'progress'; event: ScanProgressEvent }
  | { type: 'done'; output: RunFullScanOutput }
  | { type: 'error'; message: string };

async function run(): Promise<void> {
  if (!parentPort) return;
  const payload = workerData as ScanWorkerPayload;
  const repository = new SqliteGraphRepository(payload.sqlitePath);

  try {
    const workspaceReader = new NodeWorkspaceReader();
    const directoryMapBuilder = new DirectoryMapBuilder();
    const conventionInspector = new ConventionInspector();
    const useCase = new RunFullScanUseCase(
      workspaceReader,
      repository,
      createDefaultLanguageRegistry().getAll(),
      [new DbSchemaExtractor()],
      new GitIntelligenceMiner(),
      new VercelLlmSynthesizer(),
      new ProjectProfiler(),
      createBusinessCapabilitiesBuilder(),
    );

    const result = await useCase.execute({
      repoId: payload.repoId,
      projectRoot: payload.projectRoot,
      llmMode: payload.llmMode,
      buildDirectoryMap: (files, edges, featuredPaths) =>
        directoryMapBuilder.build(files, edges, featuredPaths),
      inspectConventions: (params) =>
        conventionInspector.analyze({
          ...params,
          gitRules: params.gitRules,
        }),
      onProgress: (event) => {
        parentPort?.postMessage({ type: 'progress', event } satisfies ScanWorkerMessage);
      },
    });

    if (result.ok) {
      repository.close();
      parentPort.postMessage({ type: 'done', output: result.value } satisfies ScanWorkerMessage);
    } else {
      repository.close();
      parentPort.postMessage({
        type: 'error',
        message: result.error.message,
      } satisfies ScanWorkerMessage);
    }
  } catch (err) {
    repository.close();
    parentPort.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : 'Scan worker error',
    } satisfies ScanWorkerMessage);
  }
}

void run();

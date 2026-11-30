import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  CompileContextPackRequestSchema,
  ContextPackPreviewDtoSchema,
  DirectoryMapDtoSchema,
  HealthResponseDtoSchema,
  IncrementalSyncRequestSchema,
  InstallHooksResponseDtoSchema,
  IntegrationStatusDtoSchema,
  ProjectOverviewDtoSchema,
  ProjectSummaryDtoSchema,
  QueryImpactSubgraphInputSchema,
  ResolveConflictRequestSchema,
  TriggerScanRequestSchema,
  UpdateFlowRequestSchema,
  ValidatePathRequestSchema,
  ValidatePathResponseDtoSchema,
} from '@repo-brain/contracts';
import { DependencyInventoryAnalyzer, ProjectInsightBuilder } from '@repo-brain/analyzer-project';
import { z } from 'zod';
import {
  getProjectIntegrationStatus,
  installProjectGitHooks,
  readCompiledContextPack,
} from '../git-hooks.js';
import { createCorrelationId, logger } from '../logger.js';
import { createRepoBrainMcpServer } from '../mcp/mcp-server.js';
import type { ManagedProject, ProjectRegistry } from '../project-registry.js';
import { ScanWorkerPool } from '../workers/worker-pool.js';
import { WsProgressHub } from './ws-hub.js';

const LegacyIgnoreUpdateSchema = z.object({
  paths: z.array(z.string()).min(1),
  isLegacy: z.boolean(),
});

export async function createDaemonServer(registry: ProjectRegistry): Promise<{
  app: FastifyInstance;
  wsHub: WsProgressHub;
}> {
  const app = Fastify({ logger: false });
  const wsHub = new WsProgressHub();
  const workerPool = new ScanWorkerPool();
  const projectInsightBuilder = new ProjectInsightBuilder();
  const dependencyInventoryAnalyzer = new DependencyInventoryAnalyzer();

  await app.register(cors, { origin: true });
  await app.register(websocket);

  // WebSocket progress hub
  app.get('/ws/events', { websocket: true }, (socket) => {
    wsHub.register(socket);
    socket.on('close', () => {
      wsHub.unregister(socket);
    });
  });

  app.get('/health', async () => {
    return HealthResponseDtoSchema.parse({
      status: 'ok',
      version: '0.1.0',
      uptimeSeconds: Math.round(process.uptime()),
      activeProjects: registry.listProjects().length,
      llmMode: registry.getDefaultLlmMode(),
    });
  });

  app.get('/projects', async () => {
    const summaries = await Promise.all(
      registry.listProjects().map((proj) => buildProjectSummary(proj)),
    );
    return { projects: summaries };
  });

  app.get<{ Params: { id: string } }>('/projects/:id/directory-map', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const files = await project.repository.getFiles();
    const directoryMap = project.directoryMapBuilder.build(files);
    return DirectoryMapDtoSchema.parse({ projectId: project.id, ...directoryMap });
  });

  app.get<{ Params: { id: string } }>('/projects/:id/overview', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const [summary, files, dependencyInventory] = await Promise.all([
      buildProjectSummary(project),
      project.repository.getFiles(),
      dependencyInventoryAnalyzer.analyzeProject(project.rootPath),
    ]);
    const directoryMap = project.directoryMapBuilder.build(files);
    const directoryMapDto = DirectoryMapDtoSchema.parse({
      projectId: project.id,
      ...directoryMap,
    });
    const insights = projectInsightBuilder.build({
      technologyProfile: summary.technologyProfile,
      directoryMap,
      domainGlossary: project.metadata.domainGlossary,
      businessFlowsCount: summary.flowsCount,
      verificationProfiles: project.metadata.verificationProfiles,
      dependencyInventory,
    });

    return ProjectOverviewDtoSchema.parse({
      ...summary,
      architectureSummary: project.metadata.architectureSummary ?? null,
      domainGlossary: project.metadata.domainGlossary,
      directoryMap: directoryMapDto,
      dependencyInventory,
      insights,
    });
  });

  app.post('/projects/validate-path', async (req, reply) => {
    const parsed = ValidatePathRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    const rawPath = parsed.data.projectRoot.trim();
    if (!rawPath) {
      return ValidatePathResponseDtoSchema.parse({
        valid: false,
        exists: false,
        isDirectory: false,
        resolvedPath: '',
        projectName: '',
        isGitRepo: false,
        currentBranch: null,
        hasPackageJson: false,
        hasPomXml: false,
        hasPrismaSchema: false,
        alreadyInitialized: false,
        reason: 'Please enter a repository directory path.',
      });
    }

    const resolvedPath = resolve(rawPath);
    let isDirectory: boolean;
    try {
      const info = await stat(resolvedPath);
      isDirectory = info.isDirectory();
    } catch {
      return ValidatePathResponseDtoSchema.parse({
        valid: false,
        exists: false,
        isDirectory: false,
        resolvedPath,
        projectName: basename(resolvedPath) || resolvedPath,
        isGitRepo: false,
        currentBranch: null,
        hasPackageJson: false,
        hasPomXml: false,
        hasPrismaSchema: false,
        alreadyInitialized: false,
        reason: `Directory does not exist: ${resolvedPath}`,
      });
    }

    if (!isDirectory) {
      return ValidatePathResponseDtoSchema.parse({
        valid: false,
        exists: true,
        isDirectory: false,
        resolvedPath,
        projectName: basename(resolvedPath) || resolvedPath,
        isGitRepo: false,
        currentBranch: null,
        hasPackageJson: false,
        hasPomXml: false,
        hasPrismaSchema: false,
        alreadyInitialized: false,
        reason: 'The specified path is a file, not a directory.',
      });
    }

    const gitDir = join(resolvedPath, '.git');
    const isGitRepo = existsSync(gitDir);
    let currentBranch: string | null = null;
    if (isGitRepo) {
      try {
        const headRaw = await readFile(join(gitDir, 'HEAD'), 'utf8');
        const refMatch = /^ref:\s*refs\/heads\/(.+)$/.exec(headRaw.trim());
        currentBranch = refMatch?.[1]?.trim() ?? headRaw.trim().slice(0, 12);
      } catch {
        currentBranch = null;
      }
    }

    const hasPackageJson = existsSync(join(resolvedPath, 'package.json'));
    const hasPomXml = existsSync(join(resolvedPath, 'pom.xml'));
    const hasPrismaSchema = existsSync(join(resolvedPath, 'prisma', 'schema.prisma'));
    const alreadyInitialized =
      existsSync(join(resolvedPath, '.repo-brain', 'local', 'graph.sqlite')) ||
      existsSync(join(resolvedPath, '.repo-brain', 'shared'));

    return ValidatePathResponseDtoSchema.parse({
      valid: true,
      exists: true,
      isDirectory: true,
      resolvedPath,
      projectName: basename(resolvedPath) || resolvedPath,
      isGitRepo,
      currentBranch,
      hasPackageJson,
      hasPomXml,
      hasPrismaSchema,
      alreadyInitialized,
      reason: null,
    });
  });

  app.post('/projects/scan', async (req, reply) => {
    const parsed = TriggerScanRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    const correlationId = createCorrelationId('scan');
    const project = registry.getOrCreateProject(parsed.data.projectRoot);
    const llmMode = parsed.data.llmMode ?? registry.getDefaultLlmMode();

    wsHub.broadcast({
      type: 'scan:started',
      projectId: project.id,
      projectRoot: project.rootPath,
      timestamp: new Date().toISOString(),
    });

    try {
      const output = await workerPool.runScan(project, llmMode, (progress) => {
        wsHub.broadcast({
          type: 'scan:progress',
          projectId: project.id,
          phase: progress.phase,
          percent: progress.percent,
          message: progress.message,
          filesProcessed: progress.filesProcessed,
          totalFiles: progress.totalFiles,
          timestamp: new Date().toISOString(),
        });
      });

      project.metadata.namingRules = output.namingRules;
      project.metadata.gitRules = output.gitRules;
      project.metadata.exemplars = output.exemplars;
      project.metadata.verificationProfiles = output.verificationProfiles;
      project.metadata.architectureSummary = output.architectureSummary;
      project.metadata.domainGlossary = output.domainGlossary;

      wsHub.broadcast({
        type: 'scan:completed',
        projectId: project.id,
        filesCount: output.filesCount,
        symbolsCount: output.symbolsCount,
        flowsCount: output.flowsCount,
        durationMs: output.durationMs,
        timestamp: new Date().toISOString(),
      });

      logger.info({
        component: 'daemon.http',
        correlationId,
        projectId: project.id,
        filesCount: output.filesCount,
        durationMs: output.durationMs,
      });

      const summary = await buildProjectSummary(project);
      return { project: summary, scan: output };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Scan failed';
      wsHub.broadcast({
        type: 'scan:failed',
        projectId: project.id,
        error: message,
        timestamp: new Date().toISOString(),
      });
      logger.error({ component: 'daemon.http', correlationId, err: message });
      return reply.status(500).send({ error: message });
    }
  });

  app.post('/projects/sync', async (req, reply) => {
    const parsed = IncrementalSyncRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    const correlationId = createCorrelationId('sync');
    const project = registry.getOrCreateProject(parsed.data.projectRoot);
    const result = await project.runIncrementalSync.execute({
      repoId: project.id,
      projectRoot: project.rootPath,
      llmMode: registry.getDefaultLlmMode(),
    });

    if (!result.ok) {
      logger.error({ component: 'daemon.http', correlationId, err: result.error.message });
      return reply.status(500).send({ error: result.error.message });
    }

    wsHub.broadcast({
      type: 'sync:completed',
      projectId: project.id,
      changedFilesCount: result.value.changedFilesCount,
      semanticChangeDetected: result.value.semanticChangeDetected,
      timestamp: new Date().toISOString(),
    });

    return {
      projectId: project.id,
      synced: result.value.synced,
      reason: result.value.reason,
      changedFilesCount: result.value.changedFilesCount,
      semanticChangeDetected: result.value.semanticChangeDetected,
      llmInvoked: result.value.llmInvoked,
      fromSha: result.value.fromSha,
      toSha: result.value.toSha,
      durationMs: result.value.durationMs,
    };
  });

  app.get<{ Params: { id: string } }>('/projects/:id/conflicts', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const [conflicts, files] = await Promise.all([
      project.repository.getConflicts(),
      project.repository.getFiles(),
    ]);

    return {
      conflicts,
      namingRules: project.metadata.namingRules,
      files: files.map((f) => ({
        path: f.path,
        roleTag: f.roleTag,
        isLegacy: f.isLegacy,
        hotspotScore: f.hotspotScore,
      })),
    };
  });

  app.post<{ Params: { id: string } }>('/projects/:id/conflicts/resolve', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const parsed = ResolveConflictRequestSchema.safeParse(req.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const resolved = await project.repository.resolveConflict(
      parsed.data.conflictId,
      parsed.data.resolution,
    );
    if (!resolved) return reply.status(404).send({ error: 'Conflict not found' });

    if (parsed.data.resolution === 'mark_legacy_ignore') {
      const targetPaths = parsed.data.markLegacyPaths ?? resolved.legacyFiles;
      await project.repository.markFilesLegacy(targetPaths, true);
    }

    return { conflict: resolved };
  });

  app.post<{ Params: { id: string } }>('/projects/:id/legacy-ignore', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const parsed = LegacyIgnoreUpdateSchema.safeParse(req.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    await project.repository.markFilesLegacy(parsed.data.paths, parsed.data.isLegacy);
    return { updated: parsed.data.paths.length, isLegacy: parsed.data.isLegacy };
  });

  app.post<{ Params: { id: string } }>('/projects/:id/compile', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const parsed = CompileContextPackRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const verificationProfiles =
      project.metadata.verificationProfiles.length > 0
        ? project.metadata.verificationProfiles
        : await project.workspaceReader.detectVerificationProfiles(project.rootPath);

    const result = await project.compileContextPack.execute({
      projectRoot: project.rootPath,
      projectName: project.name,
      architectureOverview:
        parsed.data.architectureOverview ?? project.metadata.architectureSummary,
      domainGlossary: parsed.data.domainGlossary ?? project.metadata.domainGlossary,
      namingRules: project.metadata.namingRules,
      legacyIgnorePaths: parsed.data.legacyIgnorePaths,
      gitRules: project.metadata.gitRules,
      exemplars: project.metadata.exemplars,
      verificationProfiles,
    });

    if (!result.ok) {
      return reply.status(500).send({ error: result.error.message });
    }

    project.metadata.compiledAt = result.value.compiledAt;
    wsHub.broadcast({
      type: 'compile:completed',
      projectId: project.id,
      generatedFiles: result.value.generatedFiles,
      timestamp: new Date().toISOString(),
    });

    return result.value;
  });

  app.get<{ Params: { id: string } }>('/projects/:id/flows', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const [flows, edges, dbEntities] = await Promise.all([
      project.repository.getBusinessFlows(),
      project.repository.getAllEdges(),
      project.repository.getDbEntities(),
    ]);
    return { flows, edges: edges.slice(0, 150), dbEntities };
  });

  app.patch<{ Params: { id: string; flowId: string } }>(
    '/projects/:id/flows/:flowId',
    async (req, reply) => {
      const project = registry.getProjectById(req.params.id);
      if (!project) return reply.status(404).send({ error: 'Project not found' });

      const parsed = UpdateFlowRequestSchema.safeParse(req.body);
      if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

      const updated = await project.repository.updateBusinessFlow(req.params.flowId, parsed.data);
      if (!updated) return reply.status(404).send({ error: 'Business flow not found' });
      return { flow: updated };
    },
  );

  app.post<{ Params: { id: string } }>('/projects/:id/simulate-impact', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const parsed = QueryImpactSubgraphInputSchema.safeParse(req.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const result = await project.queryImpactSubgraph.execute(parsed.data);
    if (!result.ok) return reply.status(400).send({ error: result.error.message });
    return result.value;
  });

  app.get<{ Params: { id: string }; Querystring: { filePath?: string } }>(
    '/projects/:id/symbols',
    async (req, reply) => {
      const project = registry.getProjectById(req.params.id);
      if (!project) return reply.status(404).send({ error: 'Project not found' });

      const targetFile = req.query.filePath?.trim();
      const symbols = targetFile
        ? await project.repository.getSymbolsByFiles([targetFile])
        : (await project.repository.getAllSymbols()).slice(0, 200);
      return { symbols };
    },
  );

  app.get<{ Params: { id: string } }>('/projects/:id/integration-status', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const daemonBaseUrl = resolveDaemonBaseUrl(req.headers.host);
    const status = await getProjectIntegrationStatus(project.id, project.rootPath, daemonBaseUrl);
    return IntegrationStatusDtoSchema.parse(status);
  });

  app.post<{ Params: { id: string } }>('/projects/:id/install-hooks', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    try {
      const daemonBaseUrl = resolveDaemonBaseUrl(req.headers.host);
      const result = await installProjectGitHooks(project.rootPath, daemonBaseUrl);
      return InstallHooksResponseDtoSchema.parse(result);
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : 'Failed to install Git hooks',
      });
    }
  });

  app.get<{ Params: { id: string } }>('/projects/:id/context-pack', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const preview = await readCompiledContextPack(project.rootPath, project.metadata.compiledAt);
    return ContextPackPreviewDtoSchema.parse(preview);
  });

  // Streamable HTTP MCP Endpoint
  app.all('/mcp', async (req, reply) => {
    const projectRootHeader = req.headers['x-repo-brain-project'];
    const queryRoot = (req.query as { projectRoot?: string } | undefined)?.projectRoot;
    const projectRoot = typeof projectRootHeader === 'string' ? projectRootHeader : queryRoot;

    const mcpServer = createRepoBrainMcpServer(registry, projectRoot);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    await mcpServer.connect(transport);
    await transport.handleRequest(req.raw, reply.raw, req.body);
    return reply.hijack();
  });

  return { app, wsHub };
}

async function buildProjectSummary(project: ManagedProject) {
  const [stats, syncState] = await Promise.all([
    project.repository.getStats(),
    project.repository.getSyncState(project.id),
  ]);
  const technologyProfile = await project.repository.getTechnologyProfile();

  return ProjectSummaryDtoSchema.parse({
    id: project.id,
    name: project.name,
    rootPath: project.rootPath,
    filesCount: stats.filesCount,
    symbolsCount: stats.symbolsCount,
    edgesCount: stats.edgesCount,
    flowsCount: stats.flowsCount,
    pendingConflictsCount: stats.pendingConflictsCount,
    syncState,
    technologyProfile,
    compiledAt: project.metadata.compiledAt,
  });
}

function resolveDaemonBaseUrl(hostHeader?: string): string {
  if (hostHeader?.trim()) {
    return `http://${hostHeader.trim()}`;
  }
  const host = process.env.REPO_BRAIN_DAEMON_HOST ?? '127.0.0.1';
  const port = process.env.REPO_BRAIN_DAEMON_PORT ?? '7432';
  return `http://${host}:${port}`;
}

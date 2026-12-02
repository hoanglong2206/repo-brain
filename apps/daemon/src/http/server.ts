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
  TriggerScanRequestSchema,
  UpdateFlowRequestSchema,
  ValidatePathRequestSchema,
  ValidatePathResponseDtoSchema,
} from '@repo-brain/contracts';
import { ConventionInspector, ProjectProfiler } from '@repo-brain/analyzer-project';
import { mergeDbEntities } from '@repo-brain/core-domain';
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

export async function createDaemonServer(registry: ProjectRegistry): Promise<{
  app: FastifyInstance;
  wsHub: WsProgressHub;
}> {
  const app = Fastify({ logger: false });
  const wsHub = new WsProgressHub();
  const workerPool = new ScanWorkerPool();
  const conventionInspector = new ConventionInspector();
  const projectProfiler = new ProjectProfiler();

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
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

  app.delete<{ Params: { id: string }; Querystring: { deleteArtifacts?: string } }>(
    '/projects/:id',
    async (req, reply) => {
      const deleteArtifacts = req.query.deleteArtifacts === 'true';
      const removed = registry.removeProject(req.params.id, { deleteArtifacts });
      if (!removed) return reply.status(404).send({ error: 'Project not found' });
      return { removed: true, id: req.params.id, deletedArtifacts: deleteArtifacts };
    },
  );

  app.get<{ Params: { id: string } }>('/projects/:id/directory-map', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const [files, edges] = await Promise.all([
      project.repository.getFiles(),
      project.repository.getAllEdges(),
    ]);
    const directoryMap = project.directoryMapBuilder.build(files, edges);
    return DirectoryMapDtoSchema.parse({ projectId: project.id, ...directoryMap });
  });

  app.get<{ Params: { id: string } }>('/projects/:id/overview', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const [summary, files, symbols, edges, rawDbEntities] = await Promise.all([
      buildProjectSummary(project),
      project.repository.getFiles(),
      project.repository.getAllSymbols(),
      project.repository.getAllEdges(),
      project.repository.getDbEntities(),
    ]);
    const dbEntities = mergeDbEntities(rawDbEntities);

    const directoryMap = project.directoryMapBuilder.build(files, edges);
    const directoryMapDto = DirectoryMapDtoSchema.parse({
      projectId: project.id,
      ...directoryMap,
    });

    const conventions = await conventionInspector.analyze({
      projectRoot: project.rootPath,
      files,
      symbols,
      dbEntities,
      gitRules: project.metadata.gitRules,
      currentBranch: summary.syncState?.currentBranch ?? null,
    });

    let technologyProfile = summary.technologyProfile;
    if (technologyProfile && !technologyProfile.classification && existsSync(project.rootPath)) {
      technologyProfile = await projectProfiler.analyzeProject(project.rootPath, []);
      await project.repository.saveTechnologyProfile(technologyProfile);
    }

    return ProjectOverviewDtoSchema.parse({
      ...summary,
      technologyProfile,
      architectureSummary: project.metadata.architectureSummary ?? null,
      directoryMap: directoryMapDto,
      dbEntities,
      conventions,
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

  app.post<{ Params: { id: string } }>('/projects/:id/compile', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const parsed = CompileContextPackRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const [verificationProfiles, files, symbols, edges, dbEntities, syncState] = await Promise.all([
      project.metadata.verificationProfiles.length > 0
        ? Promise.resolve(project.metadata.verificationProfiles)
        : project.workspaceReader.detectVerificationProfiles(project.rootPath),
      project.repository.getFiles(),
      project.repository.getAllSymbols(),
      project.repository.getAllEdges(),
      project.repository.getDbEntities(),
      project.repository.getSyncState(project.id),
    ]);

    const directoryMap = project.directoryMapBuilder.build(files, edges);
    const conventions = await conventionInspector.analyze({
      projectRoot: project.rootPath,
      files,
      symbols,
      dbEntities,
      gitRules: project.metadata.gitRules,
      currentBranch: syncState?.currentBranch ?? null,
    });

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
      directoryMap,
      conventions,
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

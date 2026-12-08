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
  PlanTaskContextInputSchema,
  ProjectOverviewDtoSchema,
  ProjectSummaryDtoSchema,
  TriggerScanRequestSchema,
  UpdateFlowRequestSchema,
  ValidatePathRequestSchema,
  ValidatePathResponseDtoSchema,
  WatcherStatusDtoSchema,
  WatcherToggleRequestSchema,
} from '@repo-brain/contracts';
import {
  ConventionInspector,
  ProjectProfiler,
  createBusinessCapabilitiesBuilder,
} from '@repo-brain/analyzer-project';
import {
  autoResolveConflicts,
  buildArchitectureHygieneSummary,
  DEFAULT_EXCLUDE_DIRS,
  mergeDbEntities,
} from '@repo-brain/core-domain';
import {
  getProjectIntegrationStatus,
  installProjectGitHooks,
  readCompiledContextPack,
} from '../git-hooks.js';
import { createCorrelationId, logger } from '../logger.js';
import { createRepoBrainMcpServer } from '../mcp/mcp-server.js';
import type { ManagedProject, ProjectRegistry } from '../project-registry.js';
import { buildTaskContextBundle } from '../task-bundle.js';
import { WorkspaceWatcherManager } from '../watchers/workspace-watcher.js';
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
  const buildBusinessCapabilities = createBusinessCapabilitiesBuilder();
  let compileForSync: ((project: ManagedProject) => Promise<void>) | null = null;

  const watcherManager = new WorkspaceWatcherManager(async (projectId, changedRelativePaths) => {
    const project = registry.getProjectById(projectId);
    if (!project) return;
    const syncRes = await registry.runExclusive(project.id, () =>
      project.runIncrementalSync.execute({
        repoId: project.id,
        projectRoot: project.rootPath,
        llmMode: registry.getDefaultLlmMode(),
        overrideChangedPaths: changedRelativePaths,
      }),
    );
    if (!syncRes.ok || !syncRes.value.synced) return;
    project.metadata.cachedOverview = undefined;
    if (syncRes.value.semanticChangeDetected && project.metadata.compiledAt && compileForSync) {
      await registry.runExclusive(project.id, () => compileForSync!(project));
    }
    wsHub.broadcast({
      type: 'sync:completed',
      projectId: project.id,
      changedFilesCount: syncRes.value.changedFilesCount,
      semanticChangeDetected: syncRes.value.semanticChangeDetected,
      changeHeadline: syncRes.value.changeReport?.headline ?? null,
      timestamp: new Date().toISOString(),
    });
  });

  app.addHook('onClose', async () => {
    watcherManager.closeAll();
  });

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
      watcherManager.stop(req.params.id);
      const deleteArtifacts = req.query.deleteArtifacts === 'true';
      const removed = registry.removeProject(req.params.id, { deleteArtifacts });
      if (!removed) return reply.status(404).send({ error: 'Project not found' });
      return { removed: true, id: req.params.id, deletedArtifacts: deleteArtifacts };
    },
  );

  app.get<{ Params: { id: string }; Querystring: { refresh?: string } }>(
    '/projects/:id/directory-map',
    async (req, reply) => {
      const project = registry.getProjectById(req.params.id);
      if (!project) return reply.status(404).send({ error: 'Project not found' });

      const forceRefresh = req.query.refresh === 'true';
      const [stats, syncState] = await Promise.all([
        project.repository.getStats(),
        project.repository.getSyncState(project.id),
      ]);
      const cacheKey = buildOverviewCacheKey(
        syncState?.lastSyncedAt ?? null,
        syncState?.currentBranch ?? null,
        stats.filesCount,
        stats.edgesCount,
      );

      if (!forceRefresh && project.metadata.cachedOverview?.cacheKey === cacheKey) {
        return DirectoryMapDtoSchema.parse({
          projectId: project.id,
          ...project.metadata.cachedOverview.directoryMap,
        });
      }

      const [files, edges, featuredFiles] = await Promise.all([
        project.repository.getFiles(),
        project.repository.getAllEdges(),
        project.workspaceReader.listFeaturedFiles
          ? project.workspaceReader.listFeaturedFiles(project.rootPath, DEFAULT_EXCLUDE_DIRS)
          : Promise.resolve([]),
      ]);
      const directoryMap = project.directoryMapBuilder.build(files, edges, featuredFiles);
      if (project.metadata.cachedOverview?.cacheKey === cacheKey) {
        project.metadata.cachedOverview.directoryMap = directoryMap;
      }
      return DirectoryMapDtoSchema.parse({ projectId: project.id, ...directoryMap });
    },
  );

  app.get<{ Params: { id: string }; Querystring: { refresh?: string } }>(
    '/projects/:id/overview',
    async (req, reply) => {
      const project = registry.getProjectById(req.params.id);
      if (!project) return reply.status(404).send({ error: 'Project not found' });

      const forceRefresh = req.query.refresh === 'true';
      const [summary, rawDbEntities] = await Promise.all([
        buildProjectSummary(project),
        project.repository.getDbEntities(),
      ]);
      const dbEntities = mergeDbEntities(rawDbEntities);
      const cacheKey = buildOverviewCacheKey(
        summary.syncState?.lastSyncedAt ?? null,
        summary.syncState?.currentBranch ?? null,
        summary.filesCount,
        summary.edgesCount,
      );

      let directoryMap = project.metadata.cachedOverview?.cacheKey === cacheKey && !forceRefresh
        ? project.metadata.cachedOverview.directoryMap
        : undefined;
      let conventions = project.metadata.cachedOverview?.cacheKey === cacheKey && !forceRefresh
        ? project.metadata.cachedOverview.conventions
        : undefined;

      if (!directoryMap || !conventions) {
        const [files, symbols, edges, featuredFiles] = await Promise.all([
          project.repository.getFiles(),
          project.repository.getAllSymbols(),
          project.repository.getAllEdges(),
          project.workspaceReader.listFeaturedFiles
            ? project.workspaceReader.listFeaturedFiles(project.rootPath, DEFAULT_EXCLUDE_DIRS)
            : Promise.resolve([]),
        ]);
        directoryMap = project.directoryMapBuilder.build(files, edges, featuredFiles);
        conventions = await conventionInspector.analyze({
          projectRoot: project.rootPath,
          files,
          symbols,
          dbEntities,
          gitRules: project.metadata.gitRules,
          currentBranch: summary.syncState?.currentBranch ?? null,
        });
        project.metadata.cachedOverview = { cacheKey, directoryMap, conventions };
      }

      const directoryMapDto = DirectoryMapDtoSchema.parse({
        projectId: project.id,
        ...directoryMap,
      });

      let technologyProfile = summary.technologyProfile;
      if (technologyProfile && !technologyProfile.classification && existsSync(project.rootPath)) {
        technologyProfile = await projectProfiler.analyzeProject(project.rootPath, []);
        await project.repository.saveTechnologyProfile(technologyProfile);
      }
      if (technologyProfile && !technologyProfile.businessCapabilities) {
        const flows = await project.repository.getBusinessFlows();
        technologyProfile = {
          ...technologyProfile,
          businessCapabilities: await buildBusinessCapabilities({
            projectRoot: project.rootPath,
            technologyProfile,
            flows,
            dbEntities,
          }),
        };
        await project.repository.saveTechnologyProfile(technologyProfile);
      }

      const [allFiles, rawConflicts] = await Promise.all([
        project.repository.getFiles(),
        project.repository.getConflicts(),
      ]);
      const resolvedConflicts = autoResolveConflicts(rawConflicts);
      if (rawConflicts.some((c) => c.resolution === 'pending') && resolvedConflicts.length > 0) {
        await project.repository.upsertConflicts(resolvedConflicts);
      }
      const architectureHygiene = buildArchitectureHygieneSummary({
        files: allFiles,
        conflicts: resolvedConflicts,
      });

      return ProjectOverviewDtoSchema.parse({
        ...summary,
        pendingConflictsCount: resolvedConflicts.filter((c) => c.resolution === 'pending').length,
        technologyProfile,
        architectureSummary: project.metadata.architectureSummary ?? null,
        directoryMap: directoryMapDto,
        dbEntities,
        conventions,
        architectureHygiene,
      });
    },
  );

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

    try {
      const responsePayload = await registry.runExclusive(project.id, async () => {
        wsHub.broadcast({
          type: 'scan:started',
          projectId: project.id,
          projectRoot: project.rootPath,
          timestamp: new Date().toISOString(),
        });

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
        if (output.directoryMap && output.conventions) {
          const cacheKey = buildOverviewCacheKey(
            output.syncState.lastSyncedAt,
            output.syncState.currentBranch,
            output.filesCount,
            output.edgesCount,
          );
          project.metadata.cachedOverview = {
            cacheKey,
            directoryMap: output.directoryMap,
            conventions: output.conventions,
          };
        } else {
          project.metadata.cachedOverview = undefined;
        }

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

        if (parsed.data.autoCompile) {
          try {
            const compileRes = await compileProjectAndBroadcast(project);
            if (!compileRes.ok) {
              logger.warn({
                component: 'daemon.http',
                correlationId,
                projectId: project.id,
                err: compileRes.error.message,
                msg: 'Auto-compile after scan failed',
              });
            }
          } catch (compileErr) {
            logger.warn({
              component: 'daemon.http',
              correlationId,
              projectId: project.id,
              err: compileErr instanceof Error ? compileErr.message : String(compileErr),
              msg: 'Auto-compile after scan threw unexpectedly',
            });
          }
        }

        const summary = await buildProjectSummary(project);
        return { project: summary, scan: output };
      });
      return responsePayload;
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

  const buildCompileInput = async (
    project: ManagedProject,
    options?: {
      architectureOverview?: string;
      domainGlossary?: Record<string, string>;
      legacyIgnorePaths?: string[];
    },
  ) => {
    const [verificationProfiles, stats, dbEntities, syncState] = await Promise.all([
      project.metadata.verificationProfiles.length > 0
        ? Promise.resolve(project.metadata.verificationProfiles)
        : project.workspaceReader.detectVerificationProfiles(project.rootPath),
      project.repository.getStats(),
      project.repository.getDbEntities(),
      project.repository.getSyncState(project.id),
    ]);

    const cacheKey = buildOverviewCacheKey(
      syncState?.lastSyncedAt ?? null,
      syncState?.currentBranch ?? null,
      stats.filesCount,
      stats.edgesCount,
    );

    let directoryMap =
      project.metadata.cachedOverview?.cacheKey === cacheKey
        ? project.metadata.cachedOverview.directoryMap
        : undefined;
    let conventions =
      project.metadata.cachedOverview?.cacheKey === cacheKey
        ? project.metadata.cachedOverview.conventions
        : undefined;

    if (!directoryMap || !conventions) {
      const [files, symbols, edges, featuredFiles] = await Promise.all([
        project.repository.getFiles(),
        project.repository.getAllSymbols(),
        project.repository.getAllEdges(),
        project.workspaceReader.listFeaturedFiles
          ? project.workspaceReader.listFeaturedFiles(project.rootPath, DEFAULT_EXCLUDE_DIRS)
          : Promise.resolve([]),
      ]);
      directoryMap = project.directoryMapBuilder.build(files, edges, featuredFiles);
      conventions = await conventionInspector.analyze({
        projectRoot: project.rootPath,
        files,
        symbols,
        dbEntities,
        gitRules: project.metadata.gitRules,
        currentBranch: syncState?.currentBranch ?? null,
      });
      project.metadata.cachedOverview = { cacheKey, directoryMap, conventions };
    }

    return {
      repoId: project.id,
      projectRoot: project.rootPath,
      projectName: project.name,
      architectureOverview: options?.architectureOverview ?? project.metadata.architectureSummary,
      domainGlossary: options?.domainGlossary ?? project.metadata.domainGlossary,
      namingRules: project.metadata.namingRules,
      legacyIgnorePaths: options?.legacyIgnorePaths,
      gitRules: project.metadata.gitRules,
      exemplars: project.metadata.exemplars,
      verificationProfiles,
      directoryMap,
      conventions,
    };
  };

  const compileProjectAndBroadcast = async (
    project: ManagedProject,
    options?: {
      architectureOverview?: string;
      domainGlossary?: Record<string, string>;
      legacyIgnorePaths?: string[];
    },
  ) => {
    const compileInput = await buildCompileInput(project, options);
    const result = await project.compileContextPack.execute(compileInput);

    if (result.ok) {
      project.metadata.compiledAt = result.value.compiledAt;
      wsHub.broadcast({
        type: 'compile:completed',
        projectId: project.id,
        generatedFiles: result.value.generatedFiles,
        timestamp: new Date().toISOString(),
      });
    }

    return result;
  };

  compileForSync = async (project: ManagedProject): Promise<void> => {
    await compileProjectAndBroadcast(project);
  };

  app.post('/projects/sync', async (req, reply) => {
    const parsed = IncrementalSyncRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    const correlationId = createCorrelationId('sync');
    const project = registry.getOrCreateProject(parsed.data.projectRoot);
    const result = await registry.runExclusive(project.id, () =>
      project.runIncrementalSync.execute({
        repoId: project.id,
        projectRoot: project.rootPath,
        llmMode: registry.getDefaultLlmMode(),
      }),
    );

    if (!result.ok) {
      logger.error({ component: 'daemon.http', correlationId, err: result.error.message });
      return reply.status(500).send({ error: result.error.message });
    }

    if (result.value.synced) {
      project.metadata.cachedOverview = undefined;
      if (result.value.semanticChangeDetected && project.metadata.compiledAt) {
        await registry.runExclusive(project.id, () => compileProjectAndBroadcast(project));
      }
    }

    wsHub.broadcast({
      type: 'sync:completed',
      projectId: project.id,
      changedFilesCount: result.value.changedFilesCount,
      semanticChangeDetected: result.value.semanticChangeDetected,
      changeHeadline: result.value.changeReport?.headline ?? null,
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
      changeReport: result.value.changeReport ?? null,
    };
  });

  app.post<{ Params: { id: string } }>('/projects/:id/compile', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const parsed = CompileContextPackRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const result = await registry.runExclusive(project.id, () =>
      compileProjectAndBroadcast(project, parsed.data),
    );

    if (!result.ok) {
      return reply.status(500).send({ error: result.error.message });
    }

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
    const status = await getProjectIntegrationStatus(
      project.id,
      project.rootPath,
      daemonBaseUrl,
      watcherManager.isWatching(project.id),
    );
    return IntegrationStatusDtoSchema.parse(status);
  });

  app.post<{ Params: { id: string } }>('/projects/:id/watcher', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const parsed = WatcherToggleRequestSchema.safeParse(req.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    if (parsed.data.enabled) {
      watcherManager.start(project.id, project.rootPath);
    } else {
      watcherManager.stop(project.id);
    }

    return WatcherStatusDtoSchema.parse({
      projectId: project.id,
      watcherActive: watcherManager.isWatching(project.id),
    });
  });

  app.post<{ Params: { id: string } }>('/projects/:id/task-bundle', async (req, reply) => {
    const project = registry.getProjectById(req.params.id);
    if (!project) return reply.status(404).send({ error: 'Project not found' });

    const parsed = PlanTaskContextInputSchema.safeParse(req.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    try {
      return await buildTaskContextBundle(project, parsed.data);
    } catch (err) {
      return reply.status(500).send({
        error: err instanceof Error ? err.message : 'Failed to build task context bundle',
      });
    }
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

    const diskPreview = await readCompiledContextPack(
      project.rootPath,
      project.metadata.compiledAt,
    );

    if (diskPreview.files.length > 0 && diskPreview.files.every((file) => file.exists)) {
      return ContextPackPreviewDtoSchema.parse(diskPreview);
    }

    const compileInput = await buildCompileInput(project);
    const livePreview = await project.compileContextPack.preview(compileInput);
    if (!livePreview.ok) {
      return ContextPackPreviewDtoSchema.parse(diskPreview);
    }

    const diskByName = new Map(diskPreview.files.map((f) => [f.fileName, f]));
    const mergedFiles = livePreview.value.files.map((liveFile) => {
      const existing = diskByName.get(liveFile.fileName);
      if (existing?.exists) return existing;
      return {
        fileName: liveFile.fileName,
        exists: false,
        content: liveFile.content,
      };
    });

    return ContextPackPreviewDtoSchema.parse({
      sharedDir: diskPreview.sharedDir,
      compiledAt: diskPreview.compiledAt,
      files: mergedFiles,
    });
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

    reply.raw.on('close', () => {
      void transport.close().catch(() => undefined);
      void mcpServer.close().catch(() => undefined);
    });

    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);
      return reply.hijack();
    } catch (err) {
      void transport.close().catch(() => undefined);
      void mcpServer.close().catch(() => undefined);
      if (!reply.raw.headersSent) {
        return reply.status(500).send({
          error: err instanceof Error ? err.message : 'MCP transport failure',
        });
      }
      return reply.hijack();
    }
  });

  return { app, wsHub };
}

async function buildProjectSummary(project: ManagedProject) {
  const [stats, syncState, technologyProfile, latestSyncReport] = await Promise.all([
    project.repository.getStats(),
    project.repository.getSyncState(project.id),
    project.repository.getTechnologyProfile(),
    project.repository.getLatestSyncReport
      ? project.repository.getLatestSyncReport(project.id)
      : Promise.resolve(null),
  ]);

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
    latestSyncReport,
  });
}

function buildOverviewCacheKey(
  lastSyncedAt: string | null,
  currentBranch: string | null,
  filesCount: number,
  edgesCount: number,
): string {
  return `${lastSyncedAt ?? ''}::${currentBranch ?? ''}::${filesCount}::${edgesCount}`;
}

function resolveDaemonBaseUrl(hostHeader?: string): string {
  if (hostHeader?.trim()) {
    return `http://${hostHeader.trim()}`;
  }
  const host = process.env.REPO_BRAIN_DAEMON_HOST ?? '127.0.0.1';
  const port = process.env.REPO_BRAIN_DAEMON_PORT ?? '7432';
  return `http://${host}:${port}`;
}

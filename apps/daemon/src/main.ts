import type { LlmMode } from '@repo-brain/core-domain';
import { createDaemonServer } from './http/server.js';
import { logger } from './logger.js';
import { ProjectRegistry } from './project-registry.js';

async function bootstrap(): Promise<void> {
  const host = process.env.REPO_BRAIN_DAEMON_HOST ?? '127.0.0.1';
  const port = Number(process.env.REPO_BRAIN_DAEMON_PORT ?? '7432');
  const llmMode = (process.env.REPO_BRAIN_LLM_MODE as LlmMode | undefined) ?? 'deterministic-only';

  const registry = new ProjectRegistry(llmMode);
  if (process.env.REPO_BRAIN_PROJECT_ROOT?.trim()) {
    registry.getOrCreateProject(process.env.REPO_BRAIN_PROJECT_ROOT.trim());
  }

  const { app } = await createDaemonServer(registry);

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ component: 'daemon.main', signal }, 'Shutting down repo-brain daemon');
    await app.close();
    registry.closeAll();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host, port });
  logger.info(
    { component: 'daemon.main', host, port, llmMode },
    `repo-brain daemon listening on http://${host}:${port}`,
  );
}

bootstrap().catch((err) => {
  logger.error({ component: 'daemon.main', err: String(err) }, 'Daemon startup failed');
  process.exit(1);
});

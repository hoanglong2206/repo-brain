import { watch, type FSWatcher } from 'node:fs';
import { logger } from '../logger.js';

const IGNORED_PATH_SEGMENTS = [
  '/.git/',
  '/.repo-brain/',
  '/node_modules/',
  '/dist/',
  '/dist-electron/',
  '/build/',
  '/.turbo/',
  '/coverage/',
  '/target/',
  '/vendor/',
  '/obj/',
  '/__pycache__/',
  '/.venv/',
  '/venv/',
];

const WATCHED_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mts',
  '.cts',
  '.mjs',
  '.cjs',
  '.java',
  '.py',
  '.go',
  '.prisma',
  '.sql',
  '.xml',
  '.yaml',
  '.yml',
]);

interface WatcherEntry {
  watcher: FSWatcher;
  timer: ReturnType<typeof setTimeout> | null;
  pendingPaths: Set<string>;
}

export class WorkspaceWatcherManager {
  private readonly entries = new Map<string, WatcherEntry>();

  constructor(
    private readonly onChanged: (projectId: string, changedRelativePaths: string[]) => Promise<void>,
    private readonly debounceMs = 1500,
  ) {}

  isWatching(projectId: string): boolean {
    return this.entries.has(projectId);
  }

  start(projectId: string, projectRoot: string): boolean {
    if (this.entries.has(projectId)) return true;

    try {
      const pendingPaths = new Set<string>();
      const entry: WatcherEntry = {
        watcher: undefined as unknown as FSWatcher,
        timer: null,
        pendingPaths,
      };

      const watcher = watch(projectRoot, { recursive: true }, (_eventType, rawFilename) => {
        if (!rawFilename) return;
        const normalized = String(rawFilename).replace(/\\/g, '/').replace(/^\.\//, '');
        if (!normalized || isIgnoredWatcherPath(normalized)) return;

        const dotIdx = normalized.lastIndexOf('.');
        const ext = dotIdx >= 0 ? normalized.slice(dotIdx).toLowerCase() : '';
        if (!WATCHED_EXTENSIONS.has(ext)) return;

        pendingPaths.add(normalized);
        if (entry.timer) clearTimeout(entry.timer);
        entry.timer = setTimeout(() => {
          entry.timer = null;
          const batch = [...pendingPaths];
          pendingPaths.clear();
          if (batch.length === 0) return;

          void this.onChanged(projectId, batch).catch((err) => {
            logger.warn(
              {
                component: 'daemon.watcher',
                projectId,
                err: err instanceof Error ? err.message : String(err),
              },
              'Live workspace incremental refresh failed',
            );
          });
        }, this.debounceMs);
      });

      entry.watcher = watcher;
      this.entries.set(projectId, entry);
      logger.info({ component: 'daemon.watcher', projectId, projectRoot }, 'Live watcher started');
      return true;
    } catch (err) {
      logger.warn(
        {
          component: 'daemon.watcher',
          projectId,
          err: err instanceof Error ? err.message : String(err),
        },
        'Could not start recursive workspace watcher',
      );
      return false;
    }
  }

  stop(projectId: string): void {
    const entry = this.entries.get(projectId);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    try {
      entry.watcher.close();
    } catch {
      // Ignore watcher close error
    }
    this.entries.delete(projectId);
    logger.info({ component: 'daemon.watcher', projectId }, 'Live watcher stopped');
  }

  closeAll(): void {
    for (const id of [...this.entries.keys()]) {
      this.stop(id);
    }
  }
}

function isIgnoredWatcherPath(relPath: string): boolean {
  const padded = `/${relPath}/`;
  return IGNORED_PATH_SEGMENTS.some((seg) => padded.includes(seg));
}

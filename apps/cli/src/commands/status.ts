import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  HealthResponseDtoSchema,
  ProjectsListResponseDtoSchema,
} from '@repo-brain/contracts';

export async function runStatusCommand(
  targetPath = '.',
  daemonUrl = 'http://127.0.0.1:7432',
): Promise<void> {
  const root = resolve(targetPath);
  const base = daemonUrl.replace(/\/+$/, '');
  const hasShared = existsSync(join(root, '.repo-brain', 'shared', 'PLAYBOOK.md'));
  const hasSqlite = existsSync(join(root, '.repo-brain', 'local', 'graph.sqlite'));

  console.log(`Target Repo: ${root}`);
  console.log(`- Local SQLite Graph: ${hasSqlite ? 'present' : 'not initialized'}`);
  console.log(`- Compiled Playbook:  ${hasShared ? 'present' : 'not compiled'}`);

  try {
    const healthRes = await fetch(`${base}/health`, { signal: AbortSignal.timeout(1500) });
    if (!healthRes.ok) {
      console.log(`Daemon Status: degraded (HTTP ${healthRes.status})`);
      return;
    }

    const health = HealthResponseDtoSchema.parse(await healthRes.json());
    console.log(
      `Daemon Status: ${health.status} (v${health.version}, llmMode=${health.llmMode}, activeProjects=${health.activeProjects})`,
    );

    const projRes = await fetch(`${base}/projects`, { signal: AbortSignal.timeout(1500) });
    if (projRes.ok) {
      const { projects } = ProjectsListResponseDtoSchema.parse(await projRes.json());
      const current = projects.find(
        (p) => p.rootPath.toLowerCase() === root.toLowerCase(),
      );
      if (current) {
        console.log(
          `Indexed Graph: ${current.filesCount} files, ${current.symbolsCount} symbols, ${current.flowsCount} flows, pendingRules=${current.pendingRulesCount}`,
        );
      }
    }
  } catch {
    console.log(`Daemon Status: offline (unreachable at ${base})`);
  }
}

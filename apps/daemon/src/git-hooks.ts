import { existsSync } from 'node:fs';
import { chmod, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ContextPackPreviewDto,
  InstallHooksResponseDto,
  IntegrationStatusDto,
} from '@repo-brain/contracts';

const MANAGED_HOOKS = ['post-commit', 'post-merge', 'post-checkout'] as const;
const CONTEXT_PACK_FILES = [
  'BUSINESS_FLOWS.md',
  'PROJECT_SPEC.json',
  'DB_SCHEMA.json',
] as const;

export async function getProjectIntegrationStatus(
  projectId: string,
  projectRoot: string,
  daemonBaseUrl: string,
  watcherActive = false,
): Promise<IntegrationStatusDto> {
  const sharedDir = join(projectRoot, '.repo-brain', 'shared');
  const localDir = join(projectRoot, '.repo-brain', 'local');
  const gitDir = join(projectRoot, '.git');
  const hooksDir = join(gitDir, 'hooks');

  const isHookInstalled = async (name: string): Promise<boolean> => {
    const hookPath = join(hooksDir, name);
    if (!existsSync(hookPath)) return false;
    try {
      const content = await readFile(hookPath, 'utf8');
      return content.includes('repo-brain') && content.includes('notify-sync');
    } catch {
      return false;
    }
  };

  const [postCommit, postMerge, postCheckout] = await Promise.all([
    isHookInstalled('post-commit'),
    isHookInstalled('post-merge'),
    isHookInstalled('post-checkout'),
  ]);

  const compiledFilesCount = CONTEXT_PACK_FILES.filter((fileName) =>
    existsSync(join(sharedDir, fileName)),
  ).length;

  const daemonPkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const stdioEntryPath = join(daemonPkgRoot, 'dist', 'mcp', 'stdio-entry.js').replace(/\\/g, '/');

  return {
    projectId,
    initialized: existsSync(sharedDir) || existsSync(localDir),
    gitRepoDetected: existsSync(gitDir),
    hooksInstalled: {
      postCommit,
      postMerge,
      postCheckout,
    },
    compiledFilesCount,
    watcherActive,
    mcpConfig: {
      streamableHttpUrl: `${daemonBaseUrl.replace(/\/+$/, '')}/mcp`,
      stdioEntryArgs: [stdioEntryPath],
    },
  };
}

export async function installProjectGitHooks(
  projectRoot: string,
  daemonBaseUrl: string,
): Promise<InstallHooksResponseDto> {
  const gitDir = join(projectRoot, '.git');
  if (!existsSync(gitDir)) {
    throw new Error(`No .git directory found at ${projectRoot}`);
  }

  const hooksDir = join(gitDir, 'hooks');
  await mkdir(hooksDir, { recursive: true });
  const base = daemonBaseUrl.replace(/\/+$/, '');

  const scriptBody = `#!/bin/sh
# repo-brain incremental sync hook (non-blocking, <50ms)
REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
if command -v repo-brain >/dev/null 2>&1; then
  repo-brain notify-sync --path "$REPO_ROOT" --daemon "${base}" --quiet >/dev/null 2>&1 &
elif command -v curl >/dev/null 2>&1; then
  curl -s -m 0.045 -X POST "${base}/projects/sync" \\
    -H "Content-Type: application/json" \\
    -d "{\\"projectRoot\\":\\"$REPO_ROOT\\",\\"triggerSource\\":\\"git-hook\\"}" >/dev/null 2>&1 &
fi
exit 0
`;

  const installedHooks: string[] = [];
  for (const hookName of MANAGED_HOOKS) {
    const hookPath = join(hooksDir, hookName);
    await writeFile(hookPath, scriptBody, 'utf8');
    try {
      await chmod(hookPath, 0o755);
    } catch {
      // Windows NTFS ignores POSIX chmod bits
    }
    installedHooks.push(hookName);
  }

  return { installedHooks, hooksDir };
}

export async function readCompiledContextPack(
  projectRoot: string,
  compiledAt: string | null,
): Promise<ContextPackPreviewDto> {
  const sharedDir = join(projectRoot, '.repo-brain', 'shared');
  const coreFiles = await Promise.all(
    CONTEXT_PACK_FILES.map(async (fileName) => {
      const targetPath = join(sharedDir, fileName);
      if (!existsSync(targetPath)) {
        return { fileName, exists: false, content: '' };
      }
      const content = await readFile(targetPath, 'utf8');
      return { fileName, exists: true, content };
    }),
  );

  const shardFiles: ContextPackPreviewDto['files'] = [];
  const featuresDir = join(sharedDir, 'features');
  if (existsSync(featuresDir)) {
    try {
      const entries = (await readdir(featuresDir))
        .filter((name) => name.endsWith('.md'))
        .sort();
      for (const name of entries) {
        const content = await readFile(join(featuresDir, name), 'utf8');
        shardFiles.push({
          fileName: `features/${name}`,
          exists: true,
          content,
        });
      }
    } catch {
      // Ignore unreadable features directory
    }
  }

  return {
    sharedDir,
    compiledAt,
    files: [...coreFiles, ...shardFiles],
  };
}

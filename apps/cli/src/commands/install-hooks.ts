import { existsSync } from 'node:fs';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const MANAGED_HOOKS = ['post-commit', 'post-merge', 'post-checkout'] as const;

export async function runInstallHooksCommand(
  targetPath = '.',
  daemonUrl = 'http://127.0.0.1:7432',
): Promise<void> {
  const root = resolve(targetPath);
  const hooksDir = join(root, '.git', 'hooks');
  if (!existsSync(join(root, '.git'))) {
    throw new Error(`No .git directory found at ${root}`);
  }

  await mkdir(hooksDir, { recursive: true });

  const scriptBody = `#!/bin/sh
# repo-brain incremental sync hook (non-blocking, <50ms)
REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
if command -v repo-brain >/dev/null 2>&1; then
  repo-brain notify-sync --path "$REPO_ROOT" --daemon "${daemonUrl}" --quiet >/dev/null 2>&1 &
elif command -v curl >/dev/null 2>&1; then
  curl -s -m 0.045 -X POST "${daemonUrl}/projects/sync" \\
    -H "Content-Type: application/json" \\
    -d "{\\"projectRoot\\":\\"$REPO_ROOT\\",\\"triggerSource\\":\\"git-hook\\"}" >/dev/null 2>&1 &
fi
exit 0
`;

  for (const hookName of MANAGED_HOOKS) {
    const hookPath = join(hooksDir, hookName);
    await writeFile(hookPath, scriptBody, 'utf8');
    try {
      await chmod(hookPath, 0o755);
    } catch {
      // Windows NTFS ignores POSIX chmod bits
    }
  }

  console.log(`Installed Git hooks (${MANAGED_HOOKS.join(', ')}) in ${hooksDir}`);
}

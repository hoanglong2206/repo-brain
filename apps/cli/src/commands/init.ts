import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export async function runInitCommand(targetPath = '.'): Promise<void> {
  const root = resolve(targetPath);
  const sharedDir = join(root, '.repo-brain', 'shared');
  const localDir = join(root, '.repo-brain', 'local');

  await mkdir(sharedDir, { recursive: true });
  await mkdir(localDir, { recursive: true });

  const gitignorePath = join(root, '.gitignore');
  const ignoreEntry = '.repo-brain/local/';

  if (existsSync(gitignorePath)) {
    const content = await readFile(gitignorePath, 'utf8');
    if (!content.split(/\r?\n/).some((line) => line.trim() === ignoreEntry)) {
      const sep = content.endsWith('\n') || content.length === 0 ? '' : '\n';
      await writeFile(
        gitignorePath,
        `${content}${sep}# repo-brain local index (never commit)\n${ignoreEntry}\n`,
        'utf8',
      );
    }
  } else {
    await writeFile(gitignorePath, `# repo-brain local index\n${ignoreEntry}\n`, 'utf8');
  }

  console.log(`Initialized repo-brain dual storage at ${join(root, '.repo-brain')}`);
  console.log(`- Shared (commit to Git): ${sharedDir}`);
  console.log(`- Local (gitignored):    ${localDir}`);
}

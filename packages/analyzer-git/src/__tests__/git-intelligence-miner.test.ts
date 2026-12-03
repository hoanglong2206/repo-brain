import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { GitIntelligenceMiner } from '../git-intelligence-miner.js';

const execFileAsync = promisify(execFile);

describe('GitIntelligenceMiner', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it('recognizes bracketed [fix]: commits for hotspot scores and underscore feature/fix branches', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repo-brain-git-miner-'));
    dirs.push(root);

    await execFileAsync('git', ['init', '-b', 'main'], { cwd: root });
    await execFileAsync('git', ['config', 'user.name', 'Test Dev'], { cwd: root });
    await execFileAsync('git', ['config', 'user.email', 'dev@example.com'], { cwd: root });

    await writeFile(join(root, 'a.ts'), 'export const a = 1;\n', 'utf8');
    await execFileAsync('git', ['add', '.'], { cwd: root });
    await execFileAsync('git', ['commit', '-m', '[feat]: initial commit'], { cwd: root });

    await execFileAsync('git', ['checkout', '-b', 'fix_order_contract'], { cwd: root });
    await writeFile(join(root, 'a.ts'), 'export const a = 2;\n', 'utf8');
    await execFileAsync('git', ['add', '.'], { cwd: root });
    await execFileAsync('git', ['commit', '-m', '[fix]: handle null contract'], { cwd: root });

    const miner = new GitIntelligenceMiner();
    const res = await miner.mineRepository(root, ['a.ts'], {
      recencyWindowDays: 90,
      hotspotCommitPrefixes: ['fix:', 'hotfix:'],
    });

    expect(res.fileHotspotScores['a.ts']).toBe(0.5);
    expect(res.gitRules.branchPatterns).toEqual(
      expect.arrayContaining(['fix_<snake_case_topic>']),
    );
    expect(res.conflicts.find((c) => c.id === 'conflict_git_commit_convention')).toBeUndefined();
  });
});

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DependencyInventoryAnalyzer } from '../dependency-inventory-analyzer.js';

describe('DependencyInventoryAnalyzer', () => {
  const projectRoots: string[] = [];

  afterEach(async () => {
    await Promise.all(
      projectRoots.splice(0).map((path) => rm(path, { recursive: true, force: true })),
    );
  });

  it('collects dependency groups, safe spec kinds, package managers, and lockfile evidence', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repo-brain-dependencies-'));
    projectRoots.push(root);
    await write(
      root,
      'package.json',
      JSON.stringify({
        name: 'sample-root',
        packageManager: 'bun@1.3.0',
        dependencies: {
          react: '^19.0.0',
          'local-package': 'workspace:*',
          'git-package': 'github:org/repo#main',
          'aliased-package': 'npm:actual-package@^1.0.0',
        },
        devDependencies: { vitest: '~3.0.0' },
        peerDependencies: { typescript: '>=5.0.0' },
        optionalDependencies: { 'optional-tool': 'latest' },
      }),
    );
    await write(
      root,
      'packages/ui/package.json',
      JSON.stringify({
        name: '@sample/ui',
        dependencies: { react: '^18.2.0', 'file-package': 'file:../shared' },
      }),
    );
    await write(root, 'bun.lock', '');
    await write(
      root,
      'node_modules/ignored/package.json',
      JSON.stringify({ dependencies: { bad: '1.0.0' } }),
    );

    const inventory = await new DependencyInventoryAnalyzer().analyzeProject(root);

    expect(inventory).toMatchObject({
      manifestCount: 2,
      dependencyCount: 9,
      packageManagers: ['bun'],
      lockfiles: ['bun.lock'],
      warnings: [],
      truncated: false,
    });
    expect(inventory.dependencies).toEqual(
      expect.arrayContaining([
        {
          name: 'react',
          declaredVersion: '^19.0.0',
          dependencyType: 'dependencies',
          manifestPath: 'package.json',
          workspaceName: 'sample-root',
          specKind: 'semver',
        },
        {
          name: 'local-package',
          declaredVersion: 'workspace:*',
          dependencyType: 'dependencies',
          manifestPath: 'package.json',
          workspaceName: 'sample-root',
          specKind: 'workspace',
        },
        {
          name: 'git-package',
          declaredVersion: 'github:org/repo#main',
          dependencyType: 'dependencies',
          manifestPath: 'package.json',
          workspaceName: 'sample-root',
          specKind: 'git',
        },
        {
          name: 'aliased-package',
          declaredVersion: 'npm:actual-package@^1.0.0',
          dependencyType: 'dependencies',
          manifestPath: 'package.json',
          workspaceName: 'sample-root',
          specKind: 'alias',
        },
        {
          name: 'vitest',
          declaredVersion: '~3.0.0',
          dependencyType: 'devDependencies',
          manifestPath: 'package.json',
          workspaceName: 'sample-root',
          specKind: 'semver',
        },
        {
          name: 'typescript',
          declaredVersion: '>=5.0.0',
          dependencyType: 'peerDependencies',
          manifestPath: 'package.json',
          workspaceName: 'sample-root',
          specKind: 'semver',
        },
        {
          name: 'optional-tool',
          declaredVersion: 'latest',
          dependencyType: 'optionalDependencies',
          manifestPath: 'package.json',
          workspaceName: 'sample-root',
          specKind: 'tag',
        },
        {
          name: 'react',
          declaredVersion: '^18.2.0',
          dependencyType: 'dependencies',
          manifestPath: 'packages/ui/package.json',
          workspaceName: '@sample/ui',
          specKind: 'semver',
        },
        {
          name: 'file-package',
          declaredVersion: 'file:../shared',
          dependencyType: 'dependencies',
          manifestPath: 'packages/ui/package.json',
          workspaceName: '@sample/ui',
          specKind: 'local',
        },
      ]),
    );
    expect(inventory.dependencies.some((item) => item.name === 'bad')).toBe(false);
  });

  it('reports malformed manifests and infers package manager from lockfiles', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repo-brain-dependencies-'));
    projectRoots.push(root);
    await write(root, 'package.json', '{ invalid json');
    await write(root, 'apps/api/package.json', JSON.stringify({ name: 'api', dependencies: {} }));
    await write(root, 'apps/api/package-lock.json', '{}');
    await write(root, 'yarn.lock', '');

    const inventory = await new DependencyInventoryAnalyzer().analyzeProject(root);

    expect(inventory).toMatchObject({
      manifestCount: 2,
      dependencyCount: 0,
      packageManagers: ['npm', 'yarn'],
      lockfiles: ['apps/api/package-lock.json', 'yarn.lock'],
    });
    expect(inventory.warnings).toEqual(
      expect.arrayContaining([expect.stringContaining('Could not parse "package.json"')]),
    );
  });

  it('caps returned dependency entries while reporting the complete observed count', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repo-brain-dependencies-'));
    projectRoots.push(root);
    const dependencies = Object.fromEntries(
      Array.from({ length: 5001 }, (_, index) => [`package-${index}`, '^1.0.0']),
    );
    await write(root, 'package.json', JSON.stringify({ dependencies }));

    const inventory = await new DependencyInventoryAnalyzer().analyzeProject(root);

    expect(inventory.manifestCount).toBe(1);
    expect(inventory.dependencyCount).toBe(5001);
    expect(inventory.dependencies).toHaveLength(5000);
    expect(inventory.truncated).toBe(true);
    expect(inventory.warnings).toContain(
      'Dependency entries were capped; the reported count includes undisplayed entries.',
    );
  });
});

async function write(root: string, relativePath: string, content: string): Promise<void> {
  const filePath = join(root, relativePath);
  await mkdir(join(filePath, '..'), { recursive: true });
  await writeFile(filePath, content, 'utf8');
}

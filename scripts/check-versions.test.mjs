import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectDependencyRows, listWorkspacePackages } from './check-versions.mjs';

const temporaryDirectories = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('dependency version report helpers', () => {
  it('collects and sorts declarations from all dependency sections', () => {
    const rootPackage = {
      name: 'repo-brain',
      dependencies: { fastify: '^5.0.0' },
      devDependencies: { vitest: '^5.0.0' },
      peerDependencies: { react: '^19.0.0' },
      optionalDependencies: { fsevents: '^2.0.0' },
    };
    const workspacePackages = [
      {
        workspace: 'apps/desktop',
        manifest: {
          dependencies: { '@repo-brain/contracts': 'workspace:*' },
          devDependencies: { electron: '^40.0.0' },
        },
      },
    ];

    const result = collectDependencyRows(rootPackage, workspacePackages);

    expect(result.warnings).toEqual([]);
    expect(result.rows).toEqual([
      {
        Workspace: 'apps/desktop (dependencies)',
        Package: '@repo-brain/contracts',
        Declared: 'workspace:*',
      },
      { Workspace: 'apps/desktop (devDependencies)', Package: 'electron', Declared: '^40.0.0' },
      { Workspace: 'root (dependencies)', Package: 'fastify', Declared: '^5.0.0' },
      { Workspace: 'root (devDependencies)', Package: 'vitest', Declared: '^5.0.0' },
      { Workspace: 'root (optionalDependencies)', Package: 'fsevents', Declared: '^2.0.0' },
      { Workspace: 'root (peerDependencies)', Package: 'react', Declared: '^19.0.0' },
    ]);
  });

  it('lists workspace manifests deterministically and reports malformed manifests', () => {
    const root = mkdtempSync(join(tmpdir(), 'repo-brain-version-report-'));
    temporaryDirectories.push(root);
    mkdirSync(join(root, 'apps', 'zeta'), { recursive: true });
    mkdirSync(join(root, 'apps', 'alpha'), { recursive: true });
    mkdirSync(join(root, 'packages', 'broken'), { recursive: true });
    mkdirSync(join(root, 'packages', 'invalid-shape'), { recursive: true });
    writeFileSync(
      join(root, 'apps', 'zeta', 'package.json'),
      JSON.stringify({ name: '@repo/zeta', version: '1.0.0' }),
    );
    writeFileSync(join(root, 'apps', 'alpha', 'package.json'), JSON.stringify({}));
    writeFileSync(join(root, 'packages', 'broken', 'package.json'), '{invalid');
    writeFileSync(join(root, 'packages', 'invalid-shape', 'package.json'), '[]');

    const result = listWorkspacePackages(root);

    expect(result.packages.map((pkg) => pkg.workspace)).toEqual(['apps/alpha', 'apps/zeta']);
    expect(result.packages[0]).toMatchObject({
      name: 'alpha',
      version: '—',
    });
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toContain('packages/broken/package.json');
    expect(result.warnings[1]).toContain('packages/invalid-shape/package.json');
  });

  it('warns instead of silently omitting malformed dependency sections', () => {
    const result = collectDependencyRows(
      {
        dependencies: ['not', 'an', 'object'],
        devDependencies: { missingVersion: 1 },
      },
      [],
    );

    expect(result.rows).toEqual([]);
    expect(result.warnings).toHaveLength(2);
  });
});

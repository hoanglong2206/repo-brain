import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ProjectProfiler } from '../project-profiler.js';

describe('ProjectProfiler', () => {
  const projectRoots: string[] = [];

  afterEach(async () => {
    await Promise.all(
      projectRoots.splice(0).map((path) => rm(path, { recursive: true, force: true })),
    );
  });

  it('detects source languages, frameworks, package managers, and parser coverage from evidence', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repo-brain-profiler-'));
    projectRoots.push(root);
    await write(
      root,
      'package.json',
      JSON.stringify({
        packageManager: 'bun@1.2.0',
        dependencies: { next: '^15.0.0', react: '^19.0.0' },
      }),
    );
    await write(
      root,
      'apps/api/package.json',
      JSON.stringify({
        dependencies: { '@nestjs/core': '^11.0.0' },
      }),
    );
    await write(root, 'bun.lock', '');
    await write(root, 'pyproject.toml', '[project]\ndependencies = ["fastapi"]\n');
    await write(root, 'go.mod', 'require github.com/gin-gonic/gin v1.10.0\n');
    await write(root, 'src/main.ts', 'export const main = true;\n');
    await write(root, 'apps/api/index.ts', 'export const api = true;\n');
    await write(root, 'scripts/manage.py', 'print("ok")\n');
    await write(root, 'worker/main.go', 'package main\n');
    await write(root, 'db/schema.prisma', 'model User { id Int @id }\n');
    await write(root, 'db/migration.sql', 'CREATE TABLE users (id INTEGER PRIMARY KEY);\n');
    await write(root, 'vendor/ignored.go', 'package vendor\n');
    await write(root, 'node_modules/ignored.js', 'module.exports = {};\n');

    const profile = await new ProjectProfiler().analyzeProject(root, ['node_modules', 'vendor']);
    const finding = (category: string, name: string) =>
      profile.findings.find((item) => item.category === category && item.name === name);

    expect(profile.sourceFilesCount).toBe(6);
    expect(profile.parserSupportedFilesCount).toBe(4);
    expect(finding('language', 'TypeScript')).toMatchObject({
      fileCount: 2,
      parserSupported: true,
    });
    expect(finding('language', 'Python')).toMatchObject({
      fileCount: 1,
      parserSupported: true,
    });
    expect(finding('language', 'Go')).toMatchObject({ fileCount: 1, parserSupported: true });
    expect(finding('language', 'Prisma Schema')).toMatchObject({
      fileCount: 1,
      parserSupported: false,
    });
    expect(finding('language', 'SQL')).toMatchObject({
      fileCount: 1,
      parserSupported: false,
    });
    expect(finding('database', 'Prisma')?.evidencePaths).toContain('db/schema.prisma');
    expect(finding('database', 'SQL schema/migrations')?.evidencePaths).toContain(
      'db/migration.sql',
    );
    expect(finding('framework', 'Next.js')?.evidencePaths).toContain('package.json');
    expect(finding('framework', 'NestJS')?.evidencePaths).toContain('apps/api/package.json');
    expect(finding('framework', 'FastAPI')?.evidencePaths).toContain('pyproject.toml');
    expect(finding('framework', 'Gin')?.evidencePaths).toContain('go.mod');
    expect(finding('package-manager', 'Bun')?.evidencePaths).toContain('bun.lock');
    expect(
      profile.findings.some((item) => item.evidencePaths.some((path) => path.includes('ignored'))),
    ).toBe(false);
    expect(profile.warnings).toEqual([]);
  });

  it('returns a warning for malformed manifests without losing language detection', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repo-brain-profiler-'));
    projectRoots.push(root);
    await write(root, 'package.json', '{ invalid json');
    await write(root, 'src/main.ts', 'export const main = true;\n');

    const profile = await new ProjectProfiler().analyzeProject(root, []);

    expect(profile.sourceFilesCount).toBe(1);
    expect(profile.findings.some((item) => item.name === 'TypeScript')).toBe(true);
    expect(profile.warnings).toEqual(
      expect.arrayContaining([expect.stringContaining('Could not parse "package.json"')]),
    );
  });

  it('classifies frontend/backend/fullstack archetype and summarizes project purpose from README and manifests', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repo-brain-profiler-cls-'));
    projectRoots.push(root);
    await write(
      root,
      'README.md',
      '# Billing Hub\n\n[![CI](badge.svg)](link)\n\nManages automated invoice workflows and payment reconciliation for enterprise teams.\n',
    );
    await write(
      root,
      'package.json',
      JSON.stringify({
        description: 'Enterprise billing portal',
        dependencies: { react: '^19.0.0', fastify: '^5.0.0', 'drizzle-orm': '^0.40.0', pg: '^8.13.0' },
      }),
    );
    await write(root, 'src/App.tsx', 'export function App() { return null; }\n');
    await write(root, 'src/server.ts', 'export const ok = true;\n');

    const profile = await new ProjectProfiler().analyzeProject(root, []);

    expect(profile.classification).toMatchObject({
      archetype: 'fullstack',
      subRoles: expect.arrayContaining(['frontend', 'backend', 'database']),
    });
    expect(profile.classification?.purposeSummary).toContain('Enterprise billing portal');
    expect(profile.classification?.purposeSummary).toContain('invoice workflows');
    expect(profile.classification?.primaryStack).toEqual(
      expect.arrayContaining(['React', 'Fastify', 'Drizzle ORM', 'PostgreSQL']),
    );
  });

  it('reuses preWalkedPaths for single-pass language counting while scanning manifests', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repo-brain-profiler-pre-'));
    projectRoots.push(root);
    await write(root, 'package.json', JSON.stringify({ dependencies: { fastify: '^5.0.0' } }));
    await write(root, 'src/a.ts', 'export const a = 1;\n');
    await write(root, 'src/b.ts', 'export const b = 2;\n');

    const profile = await new ProjectProfiler().analyzeProject(root, [], ['src/a.ts', 'src/b.ts']);
    expect(profile.sourceFilesCount).toBe(2);
    expect(profile.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ category: 'language', name: 'TypeScript', fileCount: 2 }),
        expect.objectContaining({ category: 'framework', name: 'Fastify' }),
      ]),
    );
  });
});

async function write(root: string, relativePath: string, content: string): Promise<void> {
  const filePath = join(root, relativePath);
  await mkdir(join(filePath, '..'), { recursive: true });
  await writeFile(filePath, content, 'utf8');
}

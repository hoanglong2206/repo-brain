import { describe, expect, it } from 'vitest';
import type { FileNode } from '@repo-brain/core-domain';
import { DirectoryMapBuilder } from '../directory-map-builder.js';

describe('DirectoryMapBuilder', () => {
  it('builds nested file counts, language and role summaries, evidence, and legacy counts', () => {
    const files = [
      createFile('src/components/button.tsx', 'TypeScript', 'component'),
      createFile('src/services/order-service.ts', 'TypeScript', 'service'),
      createFile('src/services/legacy-service.ts', 'TypeScript', 'service', true),
      createFile('src/jobs/worker.py', 'Python', 'module'),
    ];

    const map = new DirectoryMapBuilder().build(files);
    const root = findDirectory(map.directories, '.');
    const source = findDirectory(map.directories, 'src');
    const services = findDirectory(map.directories, 'src/services');

    expect(map.indexedFilesCount).toBe(4);
    expect(root).toMatchObject({
      parentPath: null,
      directFileCount: 0,
      totalFileCount: 4,
      legacyFileCount: 1,
      languageCounts: { Python: 1, TypeScript: 3 },
    });
    expect(source).toMatchObject({
      purposeCategory: 'source',
      directFileCount: 0,
      totalFileCount: 4,
      roleCounts: { component: 1, module: 1, service: 2 },
    });
    expect(services).toMatchObject({
      purposeCategory: 'services',
      directFileCount: 2,
      totalFileCount: 2,
      legacyFileCount: 1,
    });
    expect(services.evidencePaths).toEqual([
      'src/services/order-service.ts',
      'src/services/legacy-service.ts',
    ]);
  });

  it('classifies monorepo workspaces and leaves unrecognized folders explicitly unknown', () => {
    const map = new DirectoryMapBuilder().build([
      createFile('apps/daemon/src/server.ts', 'TypeScript', 'module'),
      createFile('packages/core-domain/src/result.ts', 'TypeScript', 'module'),
      createFile('custom/area/file.go', 'Go', 'module'),
    ]);

    expect(findDirectory(map.directories, '.').purposeCategory).toBe('project-root');
    expect(findDirectory(map.directories, 'apps').purposeCategory).toBe('workspace');
    expect(findDirectory(map.directories, 'apps/daemon')).toMatchObject({
      purposeCategory: 'application',
      purpose: 'Dịch vụ nền xử lý API, phân tích và đồng bộ.',
    });
    expect(findDirectory(map.directories, 'packages/core-domain')).toMatchObject({
      purposeCategory: 'library',
      purpose: 'Chứa entities, ports và quy tắc nghiệp vụ cốt lõi.',
    });
    expect(findDirectory(map.directories, 'custom/area')).toMatchObject({
      purposeCategory: 'unknown',
      confidence: 0,
    });
  });

  it('normalizes Windows-style file paths before building directories', () => {
    const map = new DirectoryMapBuilder().build([
      createFile('src\\routes\\health.ts', 'TypeScript', 'route'),
    ]);

    expect(findDirectory(map.directories, 'src/routes')).toMatchObject({
      parentPath: 'src',
      purposeCategory: 'routes',
      directFileCount: 1,
    });
    expect(findDirectory(map.directories, 'src/routes').evidencePaths).toEqual([
      'src/routes/health.ts',
    ]);
  });
});

function createFile(path: string, lang: string, roleTag: string, isLegacy = false): FileNode {
  return {
    path,
    lang,
    roleTag,
    isLegacy,
    contentHash: 'hash',
    hotspotScore: 0,
    updatedAt: '2026-11-30T00:00:00.000Z',
  };
}

function findDirectory(
  directories: ReturnType<DirectoryMapBuilder['build']>['directories'],
  path: string,
) {
  const directory = directories.find((item) => item.path === path);
  if (!directory) throw new Error(`Directory "${path}" was not built.`);
  return directory;
}

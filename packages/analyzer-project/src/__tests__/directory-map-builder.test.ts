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
      layer: 'presentation',
      directFileCount: 1,
    });
    expect(findDirectory(map.directories, 'src/routes').evidencePaths).toEqual([
      'src/routes/health.ts',
    ]);
  });

  it('assigns architecture layers and aggregates cross-folder dependency flows', () => {
    const map = new DirectoryMapBuilder().build(
      [
        createFile('src/controllers/order-controller.ts', 'TypeScript', 'route'),
        createFile('src/services/order-service.ts', 'TypeScript', 'service'),
        createFile('src/repositories/order-repo.ts', 'TypeScript', 'repository'),
      ],
      [
        {
          sourceId: 'src/controllers/order-controller.ts::createOrder',
          targetId: 'src/services/order-service.ts::saveOrder',
          edgeType: 'CALLS',
          weight: 1,
        },
        {
          sourceId: 'src/services/order-service.ts::__module__',
          targetId: 'src/repositories/order-repo.ts::__module__',
          edgeType: 'IMPORTS',
          weight: 1,
        },
      ],
    );

    expect(findDirectory(map.directories, 'src/controllers').layer).toBe('presentation');
    expect(findDirectory(map.directories, 'src/services').layer).toBe('application');
    expect(findDirectory(map.directories, 'src/repositories').layer).toBe('data');
    expect(map.dependencies).toEqual([
      {
        sourceDir: 'src/controllers',
        targetDir: 'src/services',
        edgeCount: 1,
        edgeTypes: ['CALLS'],
      },
      {
        sourceDir: 'src/services',
        targetDir: 'src/repositories',
        edgeCount: 1,
        edgeTypes: ['IMPORTS'],
      },
    ]);
  });

  it('detects normalized module patterns for service+impl pairs and controller groups', () => {
    const map = new DirectoryMapBuilder().build([
      createFile('src/interfaces/controller_corp/OrderController.java', 'java', 'controller'),
      createFile('src/application/service/OrderService.java', 'java', 'service'),
      createFile('src/application/service/impl/OrderServiceImpl.java', 'java', 'service'),
    ]);

    expect(map.normalizedPatterns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          pattern: '<module>/service/*Service + impl/*ServiceImpl',
          matchedCount: 1,
        }),
        expect.objectContaining({
          pattern: 'interfaces/controller_*/<domain>/*Controller',
          matchedCount: 1,
        }),
      ]),
    );
  });

  it('attaches config and schema featuredFiles to directories without altering indexedFilesCount', () => {
    const map = new DirectoryMapBuilder().build(
      [
        createFile('src/main/java/com/acme/App.java', 'java', 'module'),
        createFile('prisma/schema.prisma', 'prisma', 'db-schema'),
      ],
      [],
      ['pom.xml', 'package.json', 'src/main/resources/application.yml', 'README.md'],
    );

    expect(map.indexedFilesCount).toBe(2);
    const rootDir = findDirectory(map.directories, '.');
    expect(rootDir.featuredFiles).toEqual([
      { name: 'package.json', path: 'package.json', kind: 'config' },
      { name: 'pom.xml', path: 'pom.xml', kind: 'config' },
      { name: 'README.md', path: 'README.md', kind: 'doc' },
    ]);
    const prismaDir = findDirectory(map.directories, 'prisma');
    expect(prismaDir.featuredFiles).toEqual([
      { name: 'schema.prisma', path: 'prisma/schema.prisma', kind: 'schema' },
    ]);
    const resourcesDir = findDirectory(map.directories, 'src/main/resources');
    expect(resourcesDir.featuredFiles).toEqual([
      {
        name: 'application.yml',
        path: 'src/main/resources/application.yml',
        kind: 'config',
      },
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

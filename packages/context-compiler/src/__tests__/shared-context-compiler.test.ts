import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DbSchemaPackSchema, ProjectSpecPackSchema } from '@repo-brain/contracts';
import { SharedContextCompiler } from '../shared-context-compiler.js';

describe('SharedContextCompiler', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('compiles all 3 normalized App 2 Context Pack artifacts into .repo-brain/shared/', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'repo-brain-compiler-'));
    tempDirs.push(projectRoot);

    const compiler = new SharedContextCompiler();
    const result = await compiler.compile({
      projectRoot,
      projectName: 'sample-commerce',
      architectureOverview: 'Clean modular monolith with Fastify API and Drizzle persistence.',
      domainGlossary: {},
      namingRules: [
        {
          scope: 'src/**/*.ts',
          pattern: '^[a-z0-9-]+\\.ts$',
          description: 'kebab-case filenames',
          confidence: 0.96,
        },
      ],
      legacyIgnore: [],
      conflictsResolved: 0,
      gitRules: {
        branchPatterns: ['feat/<slug>', 'fix/<slug>'],
        commitMessageRegex: '^(feat|fix|chore): .+$',
        commitTypes: ['feat', 'fix', 'chore'],
        prChecklist: ['Run bun run test before PR'],
      },
      exemplars: [
        {
          category: 'api-endpoint',
          title: 'Order Controller',
          filePath: 'src/orders/order-controller.ts',
          reason: 'Uses Zod validation and clean service delegation.',
          symbols: ['createOrderRoute'],
        },
      ],
      verificationProfiles: [
        {
          scopeGlob: 'apps/api/**',
          moduleName: 'api',
          commands: {
            lint: 'bun run lint',
            typecheck: 'bun run typecheck',
            test: 'bun run test',
          },
        },
      ],
      approvedLearnedRules: [],
      businessFlows: [
        {
          id: 'flow_checkout',
          name: 'API Flow: POST /v1/corp/consent-workflows',
          domain: 'consent-workflows',
          entryPointId: 'src/orders/order-controller.ts::createOrderRoute',
          pathNodes: [
            'route::POST /v1/corp/consent-workflows',
            'src/orders/order-controller.ts',
            'src/orders/order-service.ts',
            'db::orders',
          ],
          summary: 'Validates consent workflow payload and persists order record.',
          verified: false,
        },
      ],
      directoryMap: {
        indexedFilesCount: 12,
        directoryCount: 5,
        normalizedPatterns: [],
        directories: [
          {
            path: '.',
            parentPath: null,
            purposeCategory: 'project-root',
            purpose: 'Root',
            layer: 'shared',
            confidence: 1,
            directFileCount: 1,
            totalFileCount: 12,
            legacyFileCount: 0,
            languageCounts: { typescript: 12 },
            roleCounts: {},
            evidencePaths: ['package.json'],
          },
          {
            path: 'src/controller',
            parentPath: '.',
            purposeCategory: 'routes',
            purpose: 'REST Controllers',
            layer: 'application',
            confidence: 0.95,
            directFileCount: 2,
            totalFileCount: 2,
            legacyFileCount: 0,
            languageCounts: { typescript: 2 },
            roleCounts: { controller: 2 },
            evidencePaths: ['src/controller/OrderController.ts'],
          },
          {
            path: 'src/service',
            parentPath: '.',
            purposeCategory: 'services',
            purpose: 'Service Interfaces',
            layer: 'application',
            confidence: 0.95,
            directFileCount: 2,
            totalFileCount: 4,
            legacyFileCount: 0,
            languageCounts: { typescript: 4 },
            roleCounts: { service: 4 },
            evidencePaths: ['src/service/OrderService.ts'],
          },
          {
            path: 'src/service/impl',
            parentPath: 'src/service',
            purposeCategory: 'services',
            purpose: 'Service Implementations',
            layer: 'application',
            confidence: 0.95,
            directFileCount: 2,
            totalFileCount: 2,
            legacyFileCount: 0,
            languageCounts: { typescript: 2 },
            roleCounts: { service: 2 },
            evidencePaths: ['src/service/impl/OrderServiceImpl.ts'],
          },
          {
            path: 'src/db/migration',
            parentPath: '.',
            purposeCategory: 'data',
            purpose: 'SQL Migrations',
            layer: 'data',
            confidence: 0.95,
            directFileCount: 2,
            totalFileCount: 2,
            legacyFileCount: 0,
            languageCounts: { sql: 2 },
            roleCounts: { 'db-schema': 2 },
            evidencePaths: ['src/db/migration/01.ddl_orders.sql'],
          },
        ],
      },
      dbEntitiesCount: 2,
      dbEntities: [
        {
          tableName: 'users',
          schemaName: 'public',
          mappedSymbolId: 'prisma/schema.prisma::users',
          columns: [{ name: 'id', type: 'String', nullable: false, isPrimaryKey: true }],
          relations: [],
        },
        {
          tableName: 'orders',
          schemaName: 'billing',
          mappedSymbolId: 'prisma/schema.prisma::orders',
          columns: [
            { name: 'id', type: 'String', nullable: false, isPrimaryKey: true },
            { name: 'user_id', type: 'String', nullable: false, isPrimaryKey: false },
          ],
          relations: [{ field: 'user_id', targetTable: 'users', kind: 'many-to-one' }],
        },
      ],
      files: [
        {
          path: 'src/db/migration/02.ddl_orders.sql',
          lang: 'sql',
          contentHash: 'm2',
          roleTag: 'db-schema',
          isLegacy: false,
          hotspotScore: 0,
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
      symbols: [
        {
          id: 'src/orders/order-controller.ts::createOrderRoute',
          filePath: 'src/orders/order-controller.ts',
          name: 'createOrderRoute',
          kind: 'function',
          signature: 'export function createOrderRoute(req: OrderReq): Promise<OrderRes>',
          startLine: 1,
          endLine: 10,
          exported: true,
        },
      ],
      edges: [
        {
          sourceId: 'src/orders/order-service.ts::createOrder',
          targetId: 'db::orders',
          edgeType: 'USES_TABLE',
          weight: 0.9,
        },
      ],
      filesCount: 12,
      symbolsCount: 40,
    });

    expect(result.generatedFiles).toEqual([
      'BUSINESS_FLOWS.md',
      'PROJECT_SPEC.json',
      'DB_SCHEMA.json',
    ]);

    const sharedDir = join(projectRoot, '.repo-brain', 'shared');
    const specRaw = JSON.parse(await readFile(join(sharedDir, 'PROJECT_SPEC.json'), 'utf8')) as unknown;
    const dbRaw = JSON.parse(await readFile(join(sharedDir, 'DB_SCHEMA.json'), 'utf8')) as unknown;

    const spec = ProjectSpecPackSchema.parse(specRaw);
    expect(spec.projectName).toBe('sample-commerce');
    expect(spec.gitRules.commitTypes).toEqual(['feat', 'fix', 'chore']);
    expect(spec.exemplars).toHaveLength(1);
    expect(spec.verificationProfiles).toHaveLength(1);
    expect(spec.normalizedDirectoryStructure.whereToCreate).toMatchObject({
      controller: 'src/controller',
      serviceInterface: 'src/service',
      serviceImpl: 'src/service/impl',
      migration: 'src/db/migration',
    });

    const dbSchema = DbSchemaPackSchema.parse(dbRaw);
    expect(dbSchema.totalTables).toBe(2);
    expect(dbSchema.schemas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ schemaName: 'public', tableCount: 1 }),
        expect.objectContaining({ schemaName: 'billing', tableCount: 1 }),
      ]),
    );
    const usersTable = dbSchema.tables.find((t) => t.tableName === 'users');
    expect(usersTable?.referencedBy).toEqual([
      { sourceTable: 'orders', field: 'user_id', kind: 'many-to-one' },
    ]);
    expect(dbSchema.nextMigrationSequence).toBe('03');
    const ordersTable = dbSchema.tables.find((t) => t.tableName === 'orders');
    expect(ordersTable?.referencedInCodeFiles).toContain('src/orders/order-service.ts');

    const flowsMd = await readFile(join(sharedDir, 'BUSINESS_FLOWS.md'), 'utf8');
    expect(flowsMd).toContain('sample-commerce');
    expect(flowsMd).toContain('## 2. Feature & Resource Routing Matrix');
    expect(flowsMd).toContain('`consent-workflows`');
    expect(flowsMd).toContain('db::orders');
    expect(flowsMd).toContain('Key Public Signatures & Guards');
    expect(flowsMd).toContain('createOrderRoute(req: OrderReq)');
  });
});

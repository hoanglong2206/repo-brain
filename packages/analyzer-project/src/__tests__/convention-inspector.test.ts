import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import type { DbEntity, FileNode, SymbolNode } from '@repo-brain/core-domain';
import { ConventionInspector } from '../convention-inspector.js';

const execFileAsync = promisify(execFile);

describe('ConventionInspector', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('detects file, class, function, and structured logging conventions', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repo-brain-conv-'));
    dirs.push(root);
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(
      join(root, 'src', 'logger.ts'),
      `import pino from 'pino';\nexport const logger = pino();\nlogger.info({ component: 'http' }, 'Started');\n`,
      'utf8',
    );

    const files: FileNode[] = [
      {
        path: 'src/order-service.ts',
        lang: 'typescript',
        contentHash: 'h1',
        roleTag: 'service',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        path: 'src/logger.ts',
        lang: 'typescript',
        contentHash: 'h2',
        roleTag: 'module',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ];

    const symbols: SymbolNode[] = [
      {
        id: 'src/order-service.ts::OrderService',
        filePath: 'src/order-service.ts',
        name: 'OrderService',
        kind: 'class',
        signature: 'class OrderService',
        startLine: 1,
        endLine: 10,
        exported: true,
      },
      {
        id: 'src/order-service.ts::UserService',
        filePath: 'src/order-service.ts',
        name: 'UserService',
        kind: 'class',
        signature: 'class UserService',
        startLine: 12,
        endLine: 20,
        exported: true,
      },
      {
        id: 'src/order-service.ts::useOrderModal',
        filePath: 'src/order-service.ts',
        name: 'useOrderModal',
        kind: 'function',
        signature: 'function useOrderModal()',
        startLine: 22,
        endLine: 26,
        exported: true,
      },
    ];

    const summary = await new ConventionInspector().analyze({
      projectRoot: root,
      files,
      symbols,
      currentBranch: 'main',
    });

    expect(summary.fileNaming.style).toBe('kebab-case');
    expect(summary.classNaming.dominantSuffixes).toEqual(
      expect.arrayContaining([expect.stringContaining('*Service')]),
    );
    expect(summary.functionNaming.patterns).toEqual(
      expect.arrayContaining([expect.stringContaining('use* React Hooks')]),
    );
    expect(summary.loggingConvention.library).toContain('Pino');
    expect(summary.gitConventions.currentBranch).toBe('main');
  });

  it('classifies migration SQL patterns accurately, groups multi-DB profiles, and parses bracketed commits & underscore branches', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repo-brain-conv-git-'));
    dirs.push(root);

    await execFileAsync('git', ['init', '-b', 'main'], { cwd: root });
    await execFileAsync('git', ['config', 'user.name', 'Test Bot'], { cwd: root });
    await execFileAsync('git', ['config', 'user.email', 'test@example.com'], { cwd: root });
    await writeFile(join(root, 'README.md'), '# test\n', 'utf8');
    await execFileAsync('git', ['add', '.'], { cwd: root });
    await execFileAsync('git', ['commit', '-m', '[feat]: init project structure'], { cwd: root });
    await execFileAsync('git', ['branch', 'sit'], { cwd: root });
    await execFileAsync('git', ['checkout', '-b', 'fix_vibbizz_approval_api_contract'], {
      cwd: root,
    });
    await writeFile(join(root, 'README.md'), '# updated\n', 'utf8');
    await execFileAsync('git', ['add', '.'], { cwd: root });
    await execFileAsync('git', ['commit', '-m', '[fix]: sửa lỗi init otp'], { cwd: root });

    const files: FileNode[] = [
      {
        path: 'src/main/resources/db/migration/02.ddl_cm_mig_batch.sql',
        lang: 'sql',
        contentHash: 'm1',
        roleTag: 'db-schema',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        path: 'src/main/resources/db/migration/01.dml_seed.sql',
        lang: 'sql',
        contentHash: 'm2',
        roleTag: 'db-schema',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        path: 'src/main/resources/db/migration/V1__init.sql',
        lang: 'sql',
        contentHash: 'm3',
        roleTag: 'db-schema',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        path: 'src/db/DbHelper.java',
        lang: 'java',
        contentHash: 'j1',
        roleTag: 'module',
        isLegacy: false,
        hotspotScore: 0,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ];

    const dbEntities: DbEntity[] = [
      {
        tableName: 'CM_MIG_BATCH',
        schemaName: 'public',
        mappedSymbolId: null,
        columns: [
          { name: 'BATCH_ID', type: 'VARCHAR2', nullable: false, isPrimaryKey: true },
          { name: 'TOTAL_RECORDS', type: 'NUMBER', nullable: true, isPrimaryKey: false },
        ],
        relations: [],
      },
      {
        tableName: 'billing_invoices',
        schemaName: 'billing',
        mappedSymbolId: 'src/entity/BillingInvoice.java::BillingInvoice',
        columns: [{ name: 'invoice_id', type: 'UUID', nullable: false, isPrimaryKey: true }],
        relations: [],
      },
    ];

    const summary = await new ConventionInspector().analyze({
      projectRoot: root,
      files,
      symbols: [],
      dbEntities,
      currentBranch: 'fix_vibbizz_approval_api_contract',
    });

    expect(summary.migrationNaming?.detected).toBe(true);
    expect(summary.migrationNaming?.examples).not.toContain('src/db/DbHelper.java');
    expect(summary.migrationNaming?.patterns?.map((p) => p.pattern)).toEqual(
      expect.arrayContaining([
        '<NN>.ddl_<table_or_scope>.sql',
        '<NN>.dml_<scope>.sql',
        '<V|R><version>__<description>.sql',
      ]),
    );

    expect(summary.dbNaming?.profiles?.length).toBeGreaterThanOrEqual(2);
    expect(summary.dbNaming?.profiles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          engineOrSchema: 'Schema "public"',
          tableCount: 1,
          tableStyle: 'UPPER_SNAKE_CASE (100%)',
          columnStyle: 'UPPER_SNAKE_CASE (100%)',
        }),
        expect.objectContaining({
          engineOrSchema: 'Schema "billing"',
          tableCount: 1,
          tableStyle: 'snake_case (100%)',
          columnStyle: 'snake_case (100%)',
        }),
      ]),
    );

    expect(summary.gitConventions.environmentBranches).toEqual(
      expect.arrayContaining(['main', 'sit']),
    );
    expect(summary.gitConventions.branchPatterns).toEqual(
      expect.arrayContaining(['fix_<snake_case_topic>']),
    );
    expect(summary.gitConventions.commitFormat).toContain('Bracketed Tag Prefix');
    expect(summary.gitConventions.commitTypes).toEqual(
      expect.arrayContaining(['[fix]', '[feat]']),
    );
  });
});

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ConventionsPackSchema,
  ExemplarsPackSchema,
  GitRulesPackSchema,
  VerificationPackSchema,
} from '@repo-brain/contracts';
import { SharedContextCompiler } from '../shared-context-compiler.js';

describe('SharedContextCompiler', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('compiles all 6 shared Context Pack artifacts into .repo-brain/shared/', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'repo-brain-compiler-'));
    tempDirs.push(projectRoot);

    const compiler = new SharedContextCompiler();
    const result = await compiler.compile({
      projectRoot,
      projectName: 'sample-commerce',
      architectureOverview: 'Clean modular monolith with Fastify API and Drizzle persistence.',
      domainGlossary: {
        Order: 'Customer purchase order persisted in PostgreSQL.',
      },
      namingRules: [
        {
          scope: 'src/**/*.ts',
          pattern: '^[a-z0-9-]+\\.ts$',
          description: 'kebab-case filenames',
          confidence: 0.96,
        },
      ],
      legacyIgnore: ['src/legacy/v1-checkout.ts'],
      conflictsResolved: 1,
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
      approvedLearnedRules: [
        {
          id: 'rule_1',
          title: 'Always sanitize FTS5 search tokens',
          ruleText: 'Escape punctuation before passing user queries to SQLite FTS5 MATCH.',
          scopeGlob: 'packages/storage-sqlite/**',
          status: 'approved',
          sourcePr: 'PR #42',
          createdAt: '2026-11-29T00:00:00.000Z',
        },
      ],
      businessFlows: [
        {
          id: 'flow_checkout',
          name: 'Checkout Flow',
          domain: 'orders',
          entryPointId: 'src/orders/order-controller.ts::createOrderRoute',
          pathNodes: ['src/orders/order-controller.ts', 'src/orders/order-service.ts'],
          summary: 'Validates cart and creates persisted order.',
          verified: true,
        },
      ],
      dbEntitiesCount: 1,
      filesCount: 12,
      symbolsCount: 40,
    });

    expect(result.generatedFiles).toEqual([
      'PLAYBOOK.md',
      'CONVENTIONS.json',
      'GIT_RULES.json',
      'EXEMPLARS.json',
      'VERIFICATION.json',
      'LEARNED_RULES.md',
    ]);

    const sharedDir = join(projectRoot, '.repo-brain', 'shared');
    const conventionsRaw = JSON.parse(
      await readFile(join(sharedDir, 'CONVENTIONS.json'), 'utf8'),
    ) as unknown;
    const gitRulesRaw = JSON.parse(
      await readFile(join(sharedDir, 'GIT_RULES.json'), 'utf8'),
    ) as unknown;
    const exemplarsRaw = JSON.parse(
      await readFile(join(sharedDir, 'EXEMPLARS.json'), 'utf8'),
    ) as unknown;
    const verificationRaw = JSON.parse(
      await readFile(join(sharedDir, 'VERIFICATION.json'), 'utf8'),
    ) as unknown;

    const conventions = ConventionsPackSchema.parse(conventionsRaw);
    expect(conventions.legacyIgnore).toEqual(['src/legacy/v1-checkout.ts']);
    expect(conventions.conflictsResolved).toBe(1);

    expect(GitRulesPackSchema.parse(gitRulesRaw).commitTypes).toEqual(['feat', 'fix', 'chore']);
    expect(ExemplarsPackSchema.parse(exemplarsRaw).exemplars).toHaveLength(1);
    expect(VerificationPackSchema.parse(verificationRaw).profiles).toHaveLength(1);

    const playbook = await readFile(join(sharedDir, 'PLAYBOOK.md'), 'utf8');
    expect(playbook).toContain('sample-commerce');
    expect(playbook).toContain('Checkout Flow');

    const learnedRules = await readFile(join(sharedDir, 'LEARNED_RULES.md'), 'utf8');
    expect(learnedRules).toContain('Always sanitize FTS5 search tokens');
    expect(learnedRules).toContain('packages/storage-sqlite/**');
  });
});

import { describe, expect, it } from 'vitest';
import { ProjectInsightBuilder, type ProjectInsightInput } from '../project-insight-builder.js';

describe('ProjectInsightBuilder', () => {
  it('creates evidence-backed actions for analysis, documentation, and verification gaps', () => {
    const builder = new ProjectInsightBuilder();
    const input: ProjectInsightInput = {
      technologyProfile: {
        detectedAt: '2026-11-30T00:00:00.000Z',
        sourceFilesCount: 6,
        parserSupportedFilesCount: 2,
        findings: [
          {
            category: 'language',
            name: 'Python',
            confidence: 0.99,
            evidencePaths: ['pyproject.toml'],
            fileCount: 4,
            parserSupported: false,
          },
        ],
        warnings: [],
      },
      directoryMap: {
        indexedFilesCount: 1,
        directoryCount: 2,
        directories: [
          {
            path: '.',
            parentPath: null,
            purposeCategory: 'project-root',
            purpose: 'Project root',
            confidence: 1,
            directFileCount: 0,
            totalFileCount: 1,
            legacyFileCount: 0,
            languageCounts: { Python: 1 },
            roleCounts: { module: 1 },
            evidencePaths: ['custom/area/service.py'],
          },
          {
            path: 'custom/area',
            parentPath: 'custom',
            purposeCategory: 'unknown',
            purpose: 'Purpose not inferred',
            confidence: 0,
            directFileCount: 1,
            totalFileCount: 1,
            legacyFileCount: 0,
            languageCounts: { Python: 1 },
            roleCounts: { module: 1 },
            evidencePaths: ['custom/area/service.py'],
          },
        ],
      },
      domainGlossary: {},
      businessFlowsCount: 2,
      verificationProfiles: [
        {
          scopeGlob: '**/*',
          moduleName: 'root',
          commands: {},
        },
      ],
      dependencyInventory: {
        manifestCount: 2,
        dependencyCount: 2,
        dependencies: [
          {
            name: 'react',
            declaredVersion: '^18.2.0',
            dependencyType: 'dependencies',
            manifestPath: 'package.json',
            workspaceName: 'root',
            specKind: 'semver',
          },
          {
            name: 'react',
            declaredVersion: '^19.0.0',
            dependencyType: 'dependencies',
            manifestPath: 'apps/web/package.json',
            workspaceName: 'web',
            specKind: 'semver',
          },
        ],
        packageManagers: ['npm'],
        lockfiles: ['package-lock.json'],
        warnings: [],
        truncated: false,
      },
    };

    const insights = builder.build(input);
    const byId = new Map(insights.map((insight) => [insight.id, insight]));

    expect(byId.get('unsupported-language:Python')).toMatchObject({
      category: 'analysis-coverage',
      evidencePaths: ['pyproject.toml'],
      confidence: 0.99,
    });
    expect(byId.get('unknown-directory:custom/area')).toMatchObject({
      category: 'structure',
      evidencePaths: ['custom/area/service.py'],
    });
    expect(byId.get('missing-verification-commands')).toMatchObject({
      category: 'verification',
      evidencePaths: [],
      confidence: 1,
    });
    expect(byId.get('missing-domain-glossary')).toMatchObject({
      category: 'documentation',
      evidencePaths: [],
      confidence: 1,
    });
    expect(byId.get('dependency-range-mismatch:react')).toMatchObject({
      category: 'dependency-health',
      evidencePaths: ['apps/web/package.json', 'package.json'],
      confidence: 0.9,
    });
  });

  it('returns no recommendations when the existing evidence shows no coverage gaps', () => {
    const insights = new ProjectInsightBuilder().build({
      technologyProfile: {
        detectedAt: '2026-11-30T00:00:00.000Z',
        sourceFilesCount: 2,
        parserSupportedFilesCount: 2,
        findings: [
          {
            category: 'language',
            name: 'TypeScript',
            confidence: 0.99,
            evidencePaths: ['src/index.ts'],
            fileCount: 2,
            parserSupported: true,
          },
        ],
        warnings: [],
      },
      directoryMap: {
        indexedFilesCount: 2,
        directoryCount: 2,
        directories: [
          {
            path: '.',
            parentPath: null,
            purposeCategory: 'project-root',
            purpose: 'Project root',
            confidence: 1,
            directFileCount: 0,
            totalFileCount: 2,
            legacyFileCount: 0,
            languageCounts: { TypeScript: 2 },
            roleCounts: { module: 2 },
            evidencePaths: ['src/index.ts'],
          },
          {
            path: 'src',
            parentPath: '.',
            purposeCategory: 'source',
            purpose: 'Project source',
            confidence: 0.9,
            directFileCount: 2,
            totalFileCount: 2,
            legacyFileCount: 0,
            languageCounts: { TypeScript: 2 },
            roleCounts: { module: 2 },
            evidencePaths: ['src/index.ts'],
          },
        ],
      },
      domainGlossary: { Account: 'A user account.' },
      businessFlowsCount: 1,
      verificationProfiles: [
        {
          scopeGlob: 'src/**',
          moduleName: 'src',
          commands: { test: 'bun test' },
        },
      ],
    });

    expect(insights).toEqual([]);
  });

  it('returns insights in stable order for identical input', () => {
    const builder = new ProjectInsightBuilder();
    const input: ProjectInsightInput = {
      technologyProfile: {
        detectedAt: '2026-11-30T00:00:00.000Z',
        sourceFilesCount: 2,
        parserSupportedFilesCount: 0,
        findings: [
          {
            category: 'language',
            name: 'Python',
            confidence: 0.9,
            evidencePaths: ['src/main.py'],
            parserSupported: false,
          },
          {
            category: 'language',
            name: 'Go',
            confidence: 0.9,
            evidencePaths: ['cmd/main.go'],
            parserSupported: false,
          },
        ],
        warnings: [],
      },
      directoryMap: {
        indexedFilesCount: 0,
        directoryCount: 1,
        directories: [
          {
            path: '.',
            parentPath: null,
            purposeCategory: 'project-root',
            purpose: 'Project root',
            confidence: 1,
            directFileCount: 0,
            totalFileCount: 0,
            legacyFileCount: 0,
            languageCounts: {},
            roleCounts: {},
            evidencePaths: [],
          },
        ],
      },
      domainGlossary: {},
      businessFlowsCount: 0,
      verificationProfiles: [],
    };

    const insights = builder.build(input);
    expect(insights.map((insight) => insight.id)).toEqual([
      'missing-verification-commands',
      'unsupported-language:Go',
      'unsupported-language:Python',
    ]);
    expect(insights).toEqual(builder.build(input));
  });
});

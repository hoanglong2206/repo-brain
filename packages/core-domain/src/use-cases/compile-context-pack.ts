import type { DirectoryMap } from '../entities/directory-map.js';
import type {
  ExemplarItem,
  GitRulesSummary,
  NamingConventionRule,
  ProjectConventionsSummary,
  VerificationProfileItem,
} from '../entities/knowledge.js';
import type { ContextPackInput } from '../entities/knowledge.js';
import { domainError, err, ok, type Result } from '../entities/result.js';
import type { CompileOutput, IContextCompiler, PreviewOutput } from '../ports/context-compiler.js';
import type { IGraphRepository } from '../ports/graph-repository.js';
import { autoResolveConflicts, buildArchitectureHygieneSummary } from './architecture-hygiene.js';

export interface CompileContextPackInput {
  repoId?: string;
  projectRoot: string;
  projectName: string;
  architectureOverview?: string;
  domainGlossary?: Record<string, string>;
  namingRules?: NamingConventionRule[];
  legacyIgnorePaths?: string[];
  gitRules?: GitRulesSummary;
  exemplars?: ExemplarItem[];
  verificationProfiles?: VerificationProfileItem[];
  directoryMap?: DirectoryMap | null;
  conventions?: ProjectConventionsSummary | null;
}

export class CompileContextPackUseCase {
  constructor(
    private readonly graphRepository: IGraphRepository,
    private readonly contextCompiler: IContextCompiler,
  ) {}

  private async buildCompilerInput(input: CompileContextPackInput): Promise<ContextPackInput> {
    const [
      files,
      symbols,
      edges,
      conflicts,
      approvedRules,
      businessFlows,
      dbEntities,
      stats,
      technologyProfile,
      latestSyncReport,
    ] = await Promise.all([
      this.graphRepository.getFiles(),
      this.graphRepository.getAllSymbols(),
      this.graphRepository.getAllEdges(),
      this.graphRepository.getConflicts(),
      this.graphRepository.getLearnedRules('approved'),
      this.graphRepository.getBusinessFlows(),
      this.graphRepository.getDbEntities(),
      this.graphRepository.getStats(),
      this.graphRepository.getTechnologyProfile(),
      input.repoId && this.graphRepository.getLatestSyncReport
        ? this.graphRepository.getLatestSyncReport(input.repoId)
        : Promise.resolve(null),
    ]);

    const strongCoChanges =
      files.length > 0
        ? await this.graphRepository.getStrongCoChanges(
            files.map((f) => f.path),
            0.5,
          )
        : [];

    const legacyIgnore = Array.from(
      new Set([
        ...files.filter((f) => f.isLegacy).map((f) => f.path),
        ...(input.legacyIgnorePaths ?? []),
      ]),
    ).sort();

    const resolvedConflicts = autoResolveConflicts(conflicts);
    const resolvedConflictsCount = resolvedConflicts.filter((c) => c.resolution !== 'pending').length;
    const architectureHygiene = buildArchitectureHygieneSummary({
      files,
      conflicts: resolvedConflicts,
    });

    return {
      projectRoot: input.projectRoot,
      projectName: input.projectName,
      architectureOverview:
        input.architectureOverview ??
        `Living architecture context compiled for ${input.projectName} (${stats.filesCount} files, ${stats.symbolsCount} symbols, ${businessFlows.length} business flows).`,
      domainGlossary: input.domainGlossary ?? {},
      namingRules: input.namingRules ?? [],
      legacyIgnore,
      conflictsResolved: resolvedConflictsCount,
      conflicts: resolvedConflicts,
      architectureHygiene,
      gitRules: input.gitRules ?? {
        branchPatterns: ['feat/<name>', 'fix/<name>', 'refactor/<name>', 'chore/<name>'],
        commitMessageRegex: '^(feat|fix|refactor|docs|test|chore|perf|build)(\\([a-z0-9-]+\\))?: .+$',
        commitTypes: ['feat', 'fix', 'refactor', 'docs', 'test', 'chore'],
        prChecklist: [
          'Ensure typecheck, lint, and tests pass cleanly.',
          'Verify no legacy_ignore files were copied or extended.',
        ],
      },
      exemplars: input.exemplars ?? [],
      verificationProfiles: input.verificationProfiles ?? [],
      approvedLearnedRules: approvedRules,
      businessFlows,
      dbEntitiesCount: dbEntities.length,
      dbEntities,
      files,
      symbols,
      edges,
      technologyProfile,
      directoryMap: input.directoryMap ?? null,
      conventions: input.conventions ?? null,
      latestSyncReport,
      strongCoChanges,
      filesCount: stats.filesCount,
      symbolsCount: stats.symbolsCount,
    };
  }

  async preview(input: CompileContextPackInput): Promise<Result<PreviewOutput>> {
    if (!input.projectRoot.trim()) {
      return err(domainError('INVALID_INPUT', 'projectRoot must not be empty.'));
    }

    try {
      const compilerInput = await this.buildCompilerInput(input);
      const output = await this.contextCompiler.preview(compilerInput);
      return ok(output);
    } catch (cause) {
      return err(
        domainError(
          'COMPILE_ERROR',
          cause instanceof Error ? cause.message : 'Failed to preview Context Pack.',
          cause,
        ),
      );
    }
  }

  async execute(input: CompileContextPackInput): Promise<Result<CompileOutput>> {
    if (!input.projectRoot.trim()) {
      return err(domainError('INVALID_INPUT', 'projectRoot must not be empty.'));
    }

    try {
      if (input.legacyIgnorePaths && input.legacyIgnorePaths.length > 0) {
        await this.graphRepository.markFilesLegacy(input.legacyIgnorePaths, true);
      }

      const compilerInput = await this.buildCompilerInput(input);
      const output = await this.contextCompiler.compile(compilerInput);

      return ok(output);
    } catch (cause) {
      return err(
        domainError(
          'COMPILE_ERROR',
          cause instanceof Error ? cause.message : 'Failed to compile Context Pack.',
          cause,
        ),
      );
    }
  }
}

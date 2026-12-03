import type { DirectoryMap } from '../entities/directory-map.js';
import type {
  ExemplarItem,
  GitRulesSummary,
  NamingConventionRule,
  ProjectConventionsSummary,
  VerificationProfileItem,
} from '../entities/knowledge.js';
import { domainError, err, ok, type Result } from '../entities/result.js';
import type { CompileOutput, IContextCompiler } from '../ports/context-compiler.js';
import type { IGraphRepository } from '../ports/graph-repository.js';

export interface CompileContextPackInput {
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

  async execute(input: CompileContextPackInput): Promise<Result<CompileOutput>> {
    if (!input.projectRoot.trim()) {
      return err(domainError('INVALID_INPUT', 'projectRoot must not be empty.'));
    }

    try {
      if (input.legacyIgnorePaths && input.legacyIgnorePaths.length > 0) {
        await this.graphRepository.markFilesLegacy(input.legacyIgnorePaths, true);
      }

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
      ]);

      const legacyIgnore = Array.from(
        new Set([
          ...files.filter((f) => f.isLegacy).map((f) => f.path),
          ...(input.legacyIgnorePaths ?? []),
        ]),
      ).sort();

      const resolvedConflictsCount = conflicts.filter((c) => c.resolution !== 'pending').length;

      const output = await this.contextCompiler.compile({
        projectRoot: input.projectRoot,
        projectName: input.projectName,
        architectureOverview:
          input.architectureOverview ??
          `Living architecture context compiled for ${input.projectName} (${stats.filesCount} files, ${stats.symbolsCount} symbols, ${businessFlows.length} business flows).`,
        domainGlossary: input.domainGlossary ?? {},
        namingRules: input.namingRules ?? [],
        legacyIgnore,
        conflictsResolved: resolvedConflictsCount,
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
        filesCount: stats.filesCount,
        symbolsCount: stats.symbolsCount,
      });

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

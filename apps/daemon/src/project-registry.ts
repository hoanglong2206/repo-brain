import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { createDefaultLanguageRegistry } from '@repo-brain/analyzer-ast';
import { DbSchemaExtractor } from '@repo-brain/analyzer-db';
import { GitIntelligenceMiner } from '@repo-brain/analyzer-git';
import { SharedContextCompiler } from '@repo-brain/context-compiler';
import {
  CompileContextPackUseCase,
  ProposeLearnedRuleUseCase,
  QueryImpactSubgraphUseCase,
  RunFullScanUseCase,
  RunIncrementalSyncUseCase,
  type ExemplarItem,
  type GitRulesSummary,
  type LlmMode,
  type NamingConventionRule,
  type VerificationProfileItem,
} from '@repo-brain/core-domain';
import { VercelLlmSynthesizer } from '@repo-brain/llm-synthesizer';
import { SqliteGraphRepository } from '@repo-brain/storage-sqlite';
import { NodeWorkspaceReader } from './workspace-reader.js';

export interface ProjectCachedMetadata {
  namingRules: NamingConventionRule[];
  gitRules?: GitRulesSummary;
  exemplars: ExemplarItem[];
  verificationProfiles: VerificationProfileItem[];
  architectureSummary?: string;
  domainGlossary: Record<string, string>;
  compiledAt: string | null;
}

export interface ManagedProject {
  id: string;
  name: string;
  rootPath: string;
  repository: SqliteGraphRepository;
  workspaceReader: NodeWorkspaceReader;
  runFullScan: RunFullScanUseCase;
  runIncrementalSync: RunIncrementalSyncUseCase;
  queryImpactSubgraph: QueryImpactSubgraphUseCase;
  compileContextPack: CompileContextPackUseCase;
  proposeLearnedRule: ProposeLearnedRuleUseCase;
  metadata: ProjectCachedMetadata;
}

export class ProjectRegistry {
  private readonly projects = new Map<string, ManagedProject>();

  constructor(private readonly defaultLlmMode: LlmMode = 'deterministic-only') {}

  getDefaultLlmMode(): LlmMode {
    return this.defaultLlmMode;
  }

  computeProjectId(projectRoot: string): string {
    const normalized = resolve(projectRoot).replace(/\\/g, '/').toLowerCase();
    return `proj_${createHash('sha256').update(normalized).digest('hex').slice(0, 12)}`;
  }

  getOrCreateProject(projectRoot: string): ManagedProject {
    const resolvedRoot = resolve(projectRoot);
    const id = this.computeProjectId(resolvedRoot);
    const existing = this.projects.get(id);
    if (existing) return existing;

    const localDir = join(resolvedRoot, '.repo-brain', 'local');
    mkdirSync(localDir, { recursive: true });
    const sqlitePath = join(localDir, 'graph.sqlite');

    const repository = new SqliteGraphRepository(sqlitePath);
    const workspaceReader = new NodeWorkspaceReader();
    const languageRegistry = createDefaultLanguageRegistry();
    const dbExtractor = new DbSchemaExtractor();
    const gitMiner = new GitIntelligenceMiner();
    const llmSynthesizer = new VercelLlmSynthesizer();
    const contextCompiler = new SharedContextCompiler();

    const managed: ManagedProject = {
      id,
      name: basename(resolvedRoot) || 'repo',
      rootPath: resolvedRoot,
      repository,
      workspaceReader,
      runFullScan: new RunFullScanUseCase(
        workspaceReader,
        repository,
        languageRegistry.getAll(),
        [dbExtractor],
        gitMiner,
        llmSynthesizer,
      ),
      runIncrementalSync: new RunIncrementalSyncUseCase(
        workspaceReader,
        repository,
        languageRegistry.getAll(),
        [dbExtractor],
        gitMiner,
        llmSynthesizer,
      ),
      queryImpactSubgraph: new QueryImpactSubgraphUseCase(repository),
      compileContextPack: new CompileContextPackUseCase(repository, contextCompiler),
      proposeLearnedRule: new ProposeLearnedRuleUseCase(repository),
      metadata: loadExistingCompiledMetadata(resolvedRoot),
    };

    this.projects.set(id, managed);
    return managed;
  }

  getProjectById(id: string): ManagedProject | undefined {
    return this.projects.get(id);
  }

  listProjects(): ManagedProject[] {
    return [...this.projects.values()];
  }

  resolveProjectForMcp(explicitRoot?: string): ManagedProject {
    const candidate =
      explicitRoot?.trim() ||
      process.env.REPO_BRAIN_PROJECT_ROOT?.trim() ||
      this.projects.values().next().value?.rootPath ||
      process.cwd();
    return this.getOrCreateProject(candidate);
  }

  closeAll(): void {
    for (const proj of this.projects.values()) {
      proj.repository.close();
    }
    this.projects.clear();
  }
}

function loadExistingCompiledMetadata(projectRoot: string): ProjectCachedMetadata {
  const sharedDir = join(projectRoot, '.repo-brain', 'shared');
  const metadata: ProjectCachedMetadata = {
    namingRules: [],
    exemplars: [],
    verificationProfiles: [],
    domainGlossary: {},
    compiledAt: null,
  };

  try {
    const convPath = join(sharedDir, 'CONVENTIONS.json');
    if (existsSync(convPath)) {
      const parsed = JSON.parse(readFileSync(convPath, 'utf8')) as {
        generatedAt?: string;
        activeNamingRules?: NamingConventionRule[];
      };
      metadata.namingRules = parsed.activeNamingRules ?? [];
      metadata.compiledAt = parsed.generatedAt ?? null;
    }

    const exPath = join(sharedDir, 'EXEMPLARS.json');
    if (existsSync(exPath)) {
      const parsed = JSON.parse(readFileSync(exPath, 'utf8')) as { exemplars?: ExemplarItem[] };
      metadata.exemplars = parsed.exemplars ?? [];
    }

    const verPath = join(sharedDir, 'VERIFICATION.json');
    if (existsSync(verPath)) {
      const parsed = JSON.parse(readFileSync(verPath, 'utf8')) as {
        profiles?: VerificationProfileItem[];
      };
      metadata.verificationProfiles = parsed.profiles ?? [];
    }

    const gitPath = join(sharedDir, 'GIT_RULES.json');
    if (existsSync(gitPath)) {
      metadata.gitRules = JSON.parse(readFileSync(gitPath, 'utf8')) as GitRulesSummary;
    }
  } catch {
    // Non-fatal if shared artifacts do not exist yet
  }

  return metadata;
}

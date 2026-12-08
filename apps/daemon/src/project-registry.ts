import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createDefaultLanguageRegistry } from '@repo-brain/analyzer-ast';
import { DbSchemaExtractor } from '@repo-brain/analyzer-db';
import { GitIntelligenceMiner } from '@repo-brain/analyzer-git';
import {
  DirectoryMapBuilder,
  ProjectProfiler,
  createBusinessCapabilitiesBuilder,
} from '@repo-brain/analyzer-project';
import { SharedContextCompiler } from '@repo-brain/context-compiler';
import {
  CompileContextPackUseCase,
  QueryImpactSubgraphUseCase,
  RunFullScanUseCase,
  RunIncrementalSyncUseCase,
  type DirectoryMap,
  type ExemplarItem,
  type GitRulesSummary,
  type LlmMode,
  type NamingConventionRule,
  type ProjectConventionsSummary,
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
  cachedOverview?: {
    cacheKey: string;
    directoryMap: DirectoryMap;
    conventions: ProjectConventionsSummary;
  };
}

export interface ManagedProject {
  id: string;
  name: string;
  rootPath: string;
  repository: SqliteGraphRepository;
  workspaceReader: NodeWorkspaceReader;
  directoryMapBuilder: DirectoryMapBuilder;
  runFullScan: RunFullScanUseCase;
  runIncrementalSync: RunIncrementalSyncUseCase;
  queryImpactSubgraph: QueryImpactSubgraphUseCase;
  compileContextPack: CompileContextPackUseCase;
  metadata: ProjectCachedMetadata;
}

interface PersistedRegistryEntry {
  id: string;
  name: string;
  rootPath: string;
  lastOpenedAt: string;
}

interface PersistedRegistryFile {
  version: number;
  projects: PersistedRegistryEntry[];
}

export interface ProjectRegistryOptions {
  registryPath?: string | null;
}

export class ProjectRegistry {
  private readonly projects = new Map<string, ManagedProject>();
  private readonly operationQueues = new Map<string, Promise<unknown>>();
  private readonly registryPath: string | null;

  constructor(
    private readonly defaultLlmMode: LlmMode = 'deterministic-only',
    options?: ProjectRegistryOptions,
  ) {
    if (options && 'registryPath' in options) {
      this.registryPath = options.registryPath ?? null;
    } else {
      const home = process.env.REPO_BRAIN_HOME?.trim() || join(homedir(), '.repo-brain');
      this.registryPath = join(home, 'registry.json');
    }

    this.restorePersistedProjects();
  }

  /** Serialize concurrent scan/sync/compile operations per projectId to prevent SQLite write contention. */
  async runExclusive<T>(projectId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.operationQueues.get(projectId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    const tracked = next.finally(() => {
      if (this.operationQueues.get(projectId) === tracked) {
        this.operationQueues.delete(projectId);
      }
    });
    this.operationQueues.set(projectId, tracked);
    return next;
  }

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
    const projectProfiler = new ProjectProfiler();
    const directoryMapBuilder = new DirectoryMapBuilder();
    const llmSynthesizer = new VercelLlmSynthesizer();
    const contextCompiler = new SharedContextCompiler();

    const managed: ManagedProject = {
      id,
      name: basename(resolvedRoot) || 'repo',
      rootPath: resolvedRoot,
      repository,
      workspaceReader,
      directoryMapBuilder,
      runFullScan: new RunFullScanUseCase(
        workspaceReader,
        repository,
        languageRegistry.getAll(),
        [dbExtractor],
        gitMiner,
        llmSynthesizer,
        projectProfiler,
        createBusinessCapabilitiesBuilder(),
      ),
      runIncrementalSync: new RunIncrementalSyncUseCase(
        workspaceReader,
        repository,
        languageRegistry.getAll(),
        [dbExtractor],
        gitMiner,
        llmSynthesizer,
        projectProfiler,
        createBusinessCapabilitiesBuilder(),
      ),
      queryImpactSubgraph: new QueryImpactSubgraphUseCase(repository),
      compileContextPack: new CompileContextPackUseCase(repository, contextCompiler),
      metadata: loadExistingCompiledMetadata(resolvedRoot),
    };

    this.projects.set(id, managed);
    this.persistRegistry();
    return managed;
  }

  getProjectById(id: string): ManagedProject | undefined {
    return this.projects.get(id);
  }

  listProjects(): ManagedProject[] {
    return [...this.projects.values()];
  }

  removeProject(projectId: string, options?: { deleteArtifacts?: boolean }): boolean {
    const existing = this.projects.get(projectId);
    if (!existing) return false;
    existing.repository.close();
    this.projects.delete(projectId);
    this.persistRegistry();

    if (options?.deleteArtifacts) {
      const repoBrainDir = join(existing.rootPath, '.repo-brain');
      if (existsSync(repoBrainDir)) {
        try {
          rmSync(repoBrainDir, {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 50,
          });
        } catch {
          // Non-fatal if OS still holds a transient lock on a SQLite WAL file
        }
      }
    }
    return true;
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

  private restorePersistedProjects(): void {
    if (!this.registryPath || !existsSync(this.registryPath)) return;
    try {
      const raw = readFileSync(this.registryPath, 'utf8');
      const parsed = JSON.parse(raw) as PersistedRegistryFile;
      for (const entry of parsed.projects ?? []) {
        if (entry.rootPath && existsSync(entry.rootPath)) {
          this.getOrCreateProject(entry.rootPath);
        }
      }
    } catch {
      // Ignore corrupted registry file on startup
    }
  }

  private persistRegistry(): void {
    if (!this.registryPath) return;
    try {
      mkdirSync(dirname(this.registryPath), { recursive: true });
      const payload: PersistedRegistryFile = {
        version: 1,
        projects: [...this.projects.values()].map((p) => ({
          id: p.id,
          name: p.name,
          rootPath: p.rootPath,
          lastOpenedAt: new Date().toISOString(),
        })),
      };
      writeFileSync(this.registryPath, JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      // Non-fatal if registry path is read-only
    }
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
    const specPath = join(sharedDir, 'PROJECT_SPEC.json');
    if (existsSync(specPath)) {
      const parsed = JSON.parse(readFileSync(specPath, 'utf8')) as {
        generatedAt?: string;
        architectureOverview?: string;
        activeNamingRules?: NamingConventionRule[];
        exemplars?: ExemplarItem[];
        verificationProfiles?: VerificationProfileItem[];
        gitRules?: GitRulesSummary;
      };
      metadata.compiledAt = parsed.generatedAt ?? null;
      metadata.architectureSummary = parsed.architectureOverview;
      metadata.namingRules = parsed.activeNamingRules ?? [];
      metadata.exemplars = parsed.exemplars ?? [];
      metadata.verificationProfiles = parsed.verificationProfiles ?? [];
      if (parsed.gitRules) metadata.gitRules = parsed.gitRules;
    }

    const convPath = join(sharedDir, 'CONVENTIONS.json');
    if (!existsSync(specPath) && existsSync(convPath)) {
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

    const playbookPath = join(sharedDir, 'PLAYBOOK.md');
    if (existsSync(playbookPath)) {
      const playbook = readFileSync(playbookPath, 'utf8').replace(/\r\n/g, '\n');
      const architectureSection = extractMarkdownSection(
        playbook,
        '## 1. Architecture Overview',
        '## 2. Domain Glossary',
      );
      if (architectureSection) {
        metadata.architectureSummary =
          architectureSection.split('\n- **Active Files Indexed:**')[0]?.trim() ||
          architectureSection.trim();
      }

      const glossarySection = extractMarkdownSection(
        playbook,
        '## 2. Domain Glossary',
        '## 3. Verified & Synthesized Business Flows',
      );
      for (const match of glossarySection.matchAll(/^- \*\*(.+?)\*\*:\s*(.*)$/gm)) {
        const [, term, definition] = match;
        if (term && definition) metadata.domainGlossary[term] = definition;
      }
    }
  } catch {
    // Non-fatal if shared artifacts do not exist yet
  }

  return metadata;
}

function extractMarkdownSection(markdown: string, heading: string, nextHeading: string): string {
  const headingIndex = markdown.indexOf(`${heading}\n`);
  if (headingIndex < 0) return '';

  const contentStart = headingIndex + heading.length + 1;
  const nextHeadingIndex = markdown.indexOf(nextHeading, contentStart);
  return markdown.slice(contentStart, nextHeadingIndex < 0 ? undefined : nextHeadingIndex).trim();
}

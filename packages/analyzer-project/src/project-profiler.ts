import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, extname, join, relative } from 'node:path';
import type {
  IProjectProfiler,
  ProjectArchetype,
  ProjectClassification,
  ProjectSubRole,
  TechnologyCategory,
  TechnologyFinding,
  TechnologyProfile,
} from '@repo-brain/core-domain';

const LANGUAGE_BY_EXTENSION: Record<string, { name: string; parserSupported: boolean }> = {
  '.ts': { name: 'TypeScript', parserSupported: true },
  '.tsx': { name: 'TypeScript', parserSupported: true },
  '.mts': { name: 'TypeScript', parserSupported: true },
  '.cts': { name: 'TypeScript', parserSupported: true },
  '.js': { name: 'JavaScript', parserSupported: true },
  '.jsx': { name: 'JavaScript', parserSupported: true },
  '.mjs': { name: 'JavaScript', parserSupported: true },
  '.cjs': { name: 'JavaScript', parserSupported: true },
  '.java': { name: 'Java', parserSupported: true },
  '.py': { name: 'Python', parserSupported: true },
  '.go': { name: 'Go', parserSupported: true },
  '.rs': { name: 'Rust', parserSupported: false },
  '.cs': { name: 'C#', parserSupported: false },
  '.c': { name: 'C', parserSupported: false },
  '.h': { name: 'C/C++', parserSupported: false },
  '.cc': { name: 'C++', parserSupported: false },
  '.cpp': { name: 'C++', parserSupported: false },
  '.hpp': { name: 'C++', parserSupported: false },
  '.php': { name: 'PHP', parserSupported: false },
  '.rb': { name: 'Ruby', parserSupported: false },
  '.kt': { name: 'Kotlin', parserSupported: false },
  '.kts': { name: 'Kotlin', parserSupported: false },
  '.swift': { name: 'Swift', parserSupported: false },
  '.scala': { name: 'Scala', parserSupported: false },
  '.dart': { name: 'Dart', parserSupported: false },
  '.ex': { name: 'Elixir', parserSupported: false },
  '.exs': { name: 'Elixir', parserSupported: false },
  '.prisma': { name: 'Prisma Schema', parserSupported: false },
  '.sql': { name: 'SQL', parserSupported: false },
};

const MANIFEST_NAMES = new Set([
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'settings.gradle',
  'settings.gradle.kts',
  'pyproject.toml',
  'requirements.txt',
  'poetry.lock',
  'uv.lock',
  'go.mod',
  'go.sum',
  'cargo.toml',
  'cargo.lock',
  'composer.json',
  'composer.lock',
  'gemfile',
  'gemfile.lock',
  'application.yml',
  'application.yaml',
  'application.properties',
  '.env.example',
]);

const EXCLUDED_DIRECTORY_NAMES = new Set([
  'node_modules',
  '.git',
  '.repo-brain',
  '.turbo',
  'build',
  'dist',
  'dist-electron',
  'coverage',
  'target',
  'vendor',
  'obj',
  '__pycache__',
  '.venv',
  'venv',
]);

const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_EVIDENCE_PATHS = 12;
const LOCKFILE_NAMES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'poetry.lock',
  'uv.lock',
  'go.sum',
  'cargo.lock',
  'composer.lock',
  'gemfile.lock',
]);

interface ManifestDocument {
  path: string;
  name: string;
  content: string;
}

interface PackageSignalSummary {
  hasBinEntry: boolean;
  descriptions: string[];
}

export class ProjectProfiler implements IProjectProfiler {
  async analyzeProject(
    projectRoot: string,
    excludeDirs: string[],
    preWalkedPaths?: string[],
  ): Promise<TechnologyProfile> {
    const warnings: string[] = [];
    const excludedDirectories = new Set([...EXCLUDED_DIRECTORY_NAMES, ...excludeDirs]);
    const languageCounts = new Map<
      string,
      { count: number; paths: string[]; parserSupported: boolean }
    >();
    const manifests: ManifestDocument[] = [];
    const readmeDocs: Array<{ path: string; content: string }> = [];

    const hasPreWalked = Array.isArray(preWalkedPaths) && preWalkedPaths.length > 0;
    if (hasPreWalked) {
      for (const relPath of preWalkedPaths) {
        recordLanguageExtension(relPath, languageCounts);
      }
    }

    await walkProject(
      projectRoot,
      projectRoot,
      excludedDirectories,
      hasPreWalked ? null : languageCounts,
      manifests,
      readmeDocs,
      warnings,
    );

    const findings = new Map<string, TechnologyFinding>();
    const addFinding = (
      category: TechnologyCategory,
      name: string,
      evidencePath: string,
      confidence: number,
      options?: { fileCount?: number; parserSupported?: boolean },
    ): void => {
      const key = `${category}:${name}`;
      const existing = findings.get(key);
      if (existing) {
        if (!existing.evidencePaths.includes(evidencePath)) {
          existing.evidencePaths.push(evidencePath);
        }
        existing.confidence = Math.max(existing.confidence, confidence);
        if (options?.fileCount !== undefined) {
          existing.fileCount = (existing.fileCount ?? 0) + options.fileCount;
        }
        return;
      }

      findings.set(key, {
        category,
        name,
        confidence,
        evidencePaths: [evidencePath],
        ...(options?.fileCount !== undefined ? { fileCount: options.fileCount } : {}),
        ...(options?.parserSupported !== undefined
          ? { parserSupported: options.parserSupported }
          : {}),
      });
    };

    for (const [language, details] of languageCounts) {
      const evidencePaths = details.paths.slice(0, MAX_EVIDENCE_PATHS);
      addFinding('language', language, evidencePaths[0] ?? 'source files', 0.99, {
        fileCount: details.count,
        parserSupported: details.parserSupported,
      });
      const finding = findings.get(`language:${language}`);
      if (finding) {
        finding.evidencePaths = evidencePaths;
      }
    }

    const pkgSignals: PackageSignalSummary = { hasBinEntry: false, descriptions: [] };
    let hasMonorepoWorkspace = false;

    for (const manifest of manifests) {
      const lowerName = manifest.name;
      const lowerContent = manifest.content.toLowerCase();

      if (lowerName === 'package.json') {
        const nodeMeta = detectNodeTechnologies(manifest, lowerContent, addFinding, warnings);
        if (nodeMeta.hasWorkspace) hasMonorepoWorkspace = true;
        if (nodeMeta.hasBin) pkgSignals.hasBinEntry = true;
        if (nodeMeta.description && manifest.path === 'package.json') {
          pkgSignals.descriptions.push(nodeMeta.description);
        }
      } else if (lowerName === 'pom.xml' || lowerName.startsWith('build.gradle')) {
        addFinding('build-tool', lowerName === 'pom.xml' ? 'Maven' : 'Gradle', manifest.path, 0.99);
        if (lowerContent.includes('spring-boot')) {
          addFinding('framework', 'Spring Boot', manifest.path, 0.99);
        }
        detectTextSignature(
          lowerContent,
          manifest.path,
          [
            ['spring-boot-starter-web', 'Spring Web', 'framework'],
            ['spring-boot-starter-webflux', 'Spring WebFlux', 'framework'],
            ['spring-boot-starter-data-jpa', 'JPA / Hibernate', 'orm'],
            ['hibernate', 'JPA / Hibernate', 'orm'],
            ['postgresql', 'PostgreSQL', 'database'],
            ['mysql', 'MySQL', 'database'],
            ['mariadb', 'MariaDB', 'database'],
            ['ojdbc', 'Oracle DB', 'database'],
            ['com.h2database', 'H2 Database', 'database'],
            ['spring-boot-starter-data-mongodb', 'MongoDB', 'database'],
            ['spring-boot-starter-data-redis', 'Redis', 'database'],
            ['junit', 'JUnit', 'testing'],
          ],
          addFinding,
        );
        const xmlDesc = extractXmlTag(manifest.content, 'description');
        if (xmlDesc && manifest.path === 'pom.xml') pkgSignals.descriptions.push(xmlDesc);
      } else if (
        lowerName === 'pyproject.toml' ||
        lowerName === 'requirements.txt' ||
        lowerName === 'poetry.lock' ||
        lowerName === 'uv.lock'
      ) {
        detectTextSignature(
          lowerContent,
          manifest.path,
          [
            ['fastapi', 'FastAPI', 'framework'],
            ['django', 'Django', 'framework'],
            ['flask', 'Flask', 'framework'],
            ['sqlalchemy', 'SQLAlchemy', 'orm'],
            ['psycopg', 'PostgreSQL', 'database'],
            ['pymongo', 'MongoDB', 'database'],
            ['pytest', 'pytest', 'testing'],
          ],
          addFinding,
        );
        if (lowerName === 'poetry.lock') {
          addFinding('package-manager', 'Poetry', manifest.path, 0.99);
        } else if (lowerName === 'uv.lock') {
          addFinding('package-manager', 'uv', manifest.path, 0.99);
        } else if (lowerName === 'requirements.txt') {
          addFinding('package-manager', 'pip', manifest.path, 0.85);
        }
      } else if (lowerName === 'go.mod') {
        addFinding('package-manager', 'Go Modules', manifest.path, 0.99);
        detectTextSignature(
          lowerContent,
          manifest.path,
          [
            ['github.com/gin-gonic/gin', 'Gin', 'framework'],
            ['github.com/labstack/echo', 'Echo', 'framework'],
            ['github.com/gofiber/fiber', 'Fiber', 'framework'],
            ['gorm.io/gorm', 'GORM', 'orm'],
          ],
          addFinding,
        );
      } else if (lowerName === 'cargo.toml') {
        addFinding('build-tool', 'Cargo', manifest.path, 0.99);
        detectTextSignature(
          lowerContent,
          manifest.path,
          [
            ['axum', 'Axum', 'framework'],
            ['actix-web', 'Actix Web', 'framework'],
            ['tauri', 'Tauri', 'framework'],
            ['sqlx', 'SQLx', 'orm'],
            ['diesel', 'Diesel', 'orm'],
          ],
          addFinding,
        );
      } else if (lowerName.endsWith('.csproj')) {
        addFinding('build-tool', 'MSBuild', manifest.path, 0.99);
        if (lowerContent.includes('microsoft.aspnetcore')) {
          addFinding('framework', 'ASP.NET Core', manifest.path, 0.99);
        }
        if (lowerContent.includes('microsoft.entityframeworkcore')) {
          addFinding('database', 'Entity Framework Core', manifest.path, 0.99);
        }
      } else if (lowerName === 'composer.json') {
        detectTextSignature(
          lowerContent,
          manifest.path,
          [
            ['laravel/framework', 'Laravel', 'framework'],
            ['symfony/framework-bundle', 'Symfony', 'framework'],
          ],
          addFinding,
        );
      } else if (lowerName === 'gemfile') {
        detectTextSignature(
          lowerContent,
          manifest.path,
          [['rails', 'Ruby on Rails', 'framework']],
          addFinding,
        );
      } else if (
        lowerName === 'application.yml' ||
        lowerName === 'application.yaml' ||
        lowerName === 'application.properties' ||
        lowerName === '.env.example'
      ) {
        detectConfigDatabaseHints(lowerContent, manifest.path, addFinding);
      } else if (lowerName === 'composer.lock') {
        addFinding('package-manager', 'Composer', manifest.path, 0.99);
      } else if (lowerName === 'gemfile.lock') {
        addFinding('package-manager', 'Bundler', manifest.path, 0.99);
      } else if (lowerName === 'cargo.lock') {
        addFinding('package-manager', 'Cargo', manifest.path, 0.99);
      } else if (lowerName === 'package-lock.json') {
        addFinding('package-manager', 'npm', manifest.path, 0.99);
      } else if (lowerName === 'pnpm-lock.yaml') {
        addFinding('package-manager', 'pnpm', manifest.path, 0.99);
      } else if (lowerName === 'yarn.lock') {
        addFinding('package-manager', 'Yarn', manifest.path, 0.99);
      } else if (lowerName === 'bun.lock' || lowerName === 'bun.lockb') {
        addFinding('package-manager', 'Bun', manifest.path, 0.99);
      } else if (lowerName === 'schema.prisma') {
        addFinding('database', 'Prisma', manifest.path, 0.99);
      }
    }

    for (const [language, details] of languageCounts) {
      if (language === 'SQL') {
        addFinding('database', 'SQL schema/migrations', details.paths[0] ?? 'source files', 0.95);
      }
      if (language === 'Prisma Schema') {
        addFinding('database', 'Prisma', details.paths[0] ?? 'source files', 0.99);
      }
    }

    const findingList = [...findings.values()].map((finding) => ({
      ...finding,
      evidencePaths: finding.evidencePaths.slice(0, MAX_EVIDENCE_PATHS),
    }));

    const languageFindingEntries = findingList.filter((finding) => finding.category === 'language');
    const sourceFilesCount = languageFindingEntries.reduce(
      (total, finding) => total + (finding.fileCount ?? 0),
      0,
    );
    const parserSupportedFilesCount = languageFindingEntries
      .filter((finding) => finding.parserSupported)
      .reduce((total, finding) => total + (finding.fileCount ?? 0), 0);

    const classification = buildProjectClassification({
      findings: findingList,
      manifests,
      readmeDocs,
      descriptions: pkgSignals.descriptions,
      hasBinEntry: pkgSignals.hasBinEntry,
      hasMonorepoWorkspace,
      sourceFilesCount,
    });

    return {
      detectedAt: new Date().toISOString(),
      sourceFilesCount,
      parserSupportedFilesCount,
      findings: findingList,
      warnings,
      classification,
      readmeHighlights: extractReadmeInsights(readmeDocs[0]?.content).highlights,
    };
  }
}

function recordLanguageExtension(
  relativePath: string,
  languages: Map<string, { count: number; paths: string[]; parserSupported: boolean }>,
): void {
  const extension = extname(relativePath).toLowerCase();
  const language = LANGUAGE_BY_EXTENSION[extension];
  if (!language) return;
  const current = languages.get(language.name) ?? {
    count: 0,
    paths: [],
    parserSupported: language.parserSupported,
  };
  current.count += 1;
  if (current.paths.length < MAX_EVIDENCE_PATHS) {
    current.paths.push(relativePath);
  }
  languages.set(language.name, current);
}

async function walkProject(
  root: string,
  directory: string,
  excludedDirectories: Set<string>,
  languages: Map<string, { count: number; paths: string[]; parserSupported: boolean }> | null,
  manifests: ManifestDocument[],
  readmeDocs: Array<{ path: string; content: string }>,
  warnings: string[],
): Promise<void> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    warnings.push(
      `Could not inspect directory "${relative(root, directory) || '.'}": ${errorMessage(error)}`,
    );
    return;
  }

  const subDirs: string[] = [];
  for (const entry of entries) {
    const absolutePath = join(directory, entry.name);
    const relativePath = relative(root, absolutePath).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (
        excludedDirectories.has(entry.name) ||
        (entry.name.startsWith('.') && entry.name !== '.github')
      ) {
        continue;
      }
      subDirs.push(absolutePath);
      continue;
    }

    if (!entry.isFile()) continue;

    if (languages) {
      recordLanguageExtension(relativePath, languages);
    }

    const lowerName = basename(entry.name).toLowerCase();
    if (lowerName === 'readme.md' && !relativePath.includes('/')) {
      try {
        const info = await stat(absolutePath);
        if (info.size <= 64 * 1024) {
          readmeDocs.push({
            path: relativePath,
            content: await readFile(absolutePath, 'utf8'),
          });
        }
      } catch {
        // Ignore unreadable README
      }
      continue;
    }

    if (!isManifest(lowerName)) continue;

    try {
      const contentRequired = !LOCKFILE_NAMES.has(lowerName);
      const fileInfo = contentRequired ? await stat(absolutePath) : null;
      if (fileInfo && fileInfo.size > MAX_MANIFEST_BYTES) {
        warnings.push(`Skipped oversized manifest "${relativePath}".`);
        continue;
      }
      manifests.push({
        path: relativePath,
        name: lowerName,
        content: contentRequired ? await readFile(absolutePath, 'utf8') : '',
      });
    } catch (error) {
      warnings.push(`Could not read manifest "${relativePath}": ${errorMessage(error)}`);
    }
  }

  const DIR_CONCURRENCY = 8;
  for (let i = 0; i < subDirs.length; i += DIR_CONCURRENCY) {
    const slice = subDirs.slice(i, i + DIR_CONCURRENCY);
    await Promise.all(
      slice.map((subDir) =>
        walkProject(root, subDir, excludedDirectories, languages, manifests, readmeDocs, warnings),
      ),
    );
  }
}

function isManifest(path: string): boolean {
  return MANIFEST_NAMES.has(path) || path.endsWith('.csproj') || path === 'schema.prisma';
}

function detectNodeTechnologies(
  manifest: ManifestDocument,
  lowerContent: string,
  addFinding: (
    category: TechnologyCategory,
    name: string,
    evidencePath: string,
    confidence: number,
  ) => void,
  warnings: string[],
): { hasWorkspace: boolean; hasBin: boolean; description?: string } {
  let parsed: {
    description?: string;
    bin?: unknown;
    workspaces?: unknown;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    packageManager?: string;
  };
  try {
    parsed = JSON.parse(manifest.content) as typeof parsed;
  } catch (error) {
    warnings.push(`Could not parse "${manifest.path}": ${errorMessage(error)}`);
    return { hasWorkspace: false, hasBin: false };
  }

  const dependencies = {
    ...parsed.dependencies,
    ...parsed.devDependencies,
  };
  const signatures: Array<[string, string, TechnologyCategory]> = [
    ['next', 'Next.js', 'framework'],
    ['react', 'React', 'framework'],
    ['vue', 'Vue', 'framework'],
    ['nuxt', 'Nuxt', 'framework'],
    ['@angular/core', 'Angular', 'framework'],
    ['svelte', 'Svelte', 'framework'],
    ['@nestjs/core', 'NestJS', 'framework'],
    ['express', 'Express', 'framework'],
    ['fastify', 'Fastify', 'framework'],
    ['hono', 'Hono', 'framework'],
    ['electron', 'Electron', 'framework'],
    ['tailwindcss', 'Tailwind CSS', 'ui-library'],
    ['@xyflow/react', 'React Flow', 'ui-library'],
    ['@mui/material', 'Material UI', 'ui-library'],
    ['antd', 'Ant Design', 'ui-library'],
    ['lucide-react', 'Lucide Icons', 'ui-library'],
    ['prisma', 'Prisma', 'database'],
    ['@prisma/client', 'Prisma', 'database'],
    ['drizzle-orm', 'Drizzle ORM', 'orm'],
    ['typeorm', 'TypeORM', 'orm'],
    ['mongoose', 'MongoDB (Mongoose)', 'database'],
    ['pg', 'PostgreSQL', 'database'],
    ['mysql2', 'MySQL', 'database'],
    ['better-sqlite3', 'SQLite', 'database'],
    ['sqlite3', 'SQLite', 'database'],
    ['ioredis', 'Redis', 'database'],
    ['redis', 'Redis', 'database'],
    ['vite', 'Vite', 'build-tool'],
    ['webpack', 'Webpack', 'build-tool'],
    ['turbo', 'Turborepo', 'build-tool'],
    ['vitest', 'Vitest', 'testing'],
    ['jest', 'Jest', 'testing'],
    ['@playwright/test', 'Playwright', 'testing'],
  ];

  for (const [dependency, name, category] of signatures) {
    if (dependencies[dependency]) {
      addFinding(category, name, manifest.path, 0.99);
    }
  }

  if (Object.keys(dependencies).some((dep) => dep.startsWith('@radix-ui/'))) {
    addFinding('ui-library', 'Radix UI / shadcn', manifest.path, 0.95);
  }

  if (parsed.packageManager) {
    const manager = parsed.packageManager.split('@')[0];
    if (manager) {
      addFinding('package-manager', manager, manifest.path, 0.99);
    }
  } else if (lowerContent.includes('"workspaces"')) {
    addFinding('build-tool', 'npm-compatible workspaces', manifest.path, 0.8);
  }

  return {
    hasWorkspace: Boolean(parsed.workspaces) || lowerContent.includes('"workspaces"'),
    hasBin: Boolean(parsed.bin),
    description: typeof parsed.description === 'string' ? parsed.description.trim() : undefined,
  };
}

function detectTextSignature(
  content: string,
  evidencePath: string,
  signatures: Array<[string, string, TechnologyCategory]>,
  addFinding: (
    category: TechnologyCategory,
    name: string,
    evidencePath: string,
    confidence: number,
  ) => void,
): void {
  for (const [signature, name, category] of signatures) {
    if (content.includes(signature)) {
      addFinding(category, name, evidencePath, 0.95);
    }
  }
}

function detectConfigDatabaseHints(
  lowerContent: string,
  evidencePath: string,
  addFinding: (
    category: TechnologyCategory,
    name: string,
    evidencePath: string,
    confidence: number,
  ) => void,
): void {
  const hints: Array<[RegExp, string]> = [
    [/jdbc:postgresql|postgres(ql)?:\/\//i, 'PostgreSQL'],
    [/jdbc:mysql|mysql:\/\//i, 'MySQL'],
    [/jdbc:oracle|oracle:/i, 'Oracle DB'],
    [/jdbc:sqlite|\.sqlite/i, 'SQLite'],
    [/mongodb(\+srv)?:\/\//i, 'MongoDB'],
    [/redis:\/\//i, 'Redis'],
  ];
  for (const [pattern, name] of hints) {
    if (pattern.test(lowerContent)) {
      addFinding('database', name, evidencePath, 0.9);
    }
  }
}

const FRONTEND_FRAMEWORKS = new Set([
  'React',
  'Next.js',
  'Vue',
  'Nuxt',
  'Angular',
  'Svelte',
  'Tailwind CSS',
  'React Flow',
  'Material UI',
  'Ant Design',
  'Radix UI / shadcn',
]);

const BACKEND_FRAMEWORKS = new Set([
  'Express',
  'Fastify',
  'NestJS',
  'Hono',
  'Spring Boot',
  'Spring Web',
  'Spring WebFlux',
  'FastAPI',
  'Django',
  'Flask',
  'Gin',
  'Echo',
  'Fiber',
  'Axum',
  'Actix Web',
  'ASP.NET Core',
  'Laravel',
  'Ruby on Rails',
]);

const DESKTOP_FRAMEWORKS = new Set(['Electron', 'Tauri']);

function buildProjectClassification(params: {
  findings: TechnologyFinding[];
  manifests: ManifestDocument[];
  readmeDocs: Array<{ path: string; content: string }>;
  descriptions: string[];
  hasBinEntry: boolean;
  hasMonorepoWorkspace: boolean;
  sourceFilesCount: number;
}): ProjectClassification {
  const namesByCategory = new Map<TechnologyCategory, string[]>();
  for (const f of params.findings) {
    const list = namesByCategory.get(f.category) ?? [];
    list.push(f.name);
    namesByCategory.set(f.category, list);
  }

  const frameworks = namesByCategory.get('framework') ?? [];
  const uiLibs = namesByCategory.get('ui-library') ?? [];
  const databases = namesByCategory.get('database') ?? [];
  const orms = namesByCategory.get('orm') ?? [];
  const languages = namesByCategory.get('language') ?? [];

  const hasFrontend =
    frameworks.some((name) => FRONTEND_FRAMEWORKS.has(name)) || uiLibs.length > 0;
  const hasBackend = frameworks.some((name) => BACKEND_FRAMEWORKS.has(name));
  const hasDesktop = frameworks.some((name) => DESKTOP_FRAMEWORKS.has(name));
  const hasDatabase = databases.length > 0 || orms.length > 0;
  const hasCli =
    params.hasBinEntry || params.manifests.some((m) => m.path.startsWith('apps/cli/'));
  const hasPackages = params.manifests.some((m) => m.path.startsWith('packages/'));

  const subRoles: ProjectSubRole[] = [];
  if (hasFrontend) subRoles.push('frontend');
  if (hasBackend) subRoles.push('backend');
  if (hasDesktop) subRoles.push('desktop');
  if (hasCli) subRoles.push('cli');
  if (hasDatabase) subRoles.push('database');
  if (hasPackages || (subRoles.length === 0 && params.sourceFilesCount > 0)) {
    subRoles.push('library');
  }

  const evidence: string[] = [];
  let archetype: ProjectArchetype = 'unknown';
  let archetypeLabel = 'Unclassified Repository';
  let confidence = 0.6;

  if (params.hasMonorepoWorkspace || params.manifests.filter((m) => m.name === 'package.json').length > 2) {
    archetype = 'monorepo';
    if (hasFrontend && hasBackend && hasDesktop) {
      archetypeLabel = 'Monorepo (Desktop + Frontend + Backend)';
    } else if (hasFrontend && hasBackend) {
      archetypeLabel = 'Fullstack Monorepo (Frontend + Backend)';
    } else if (hasBackend) {
      archetypeLabel = 'Backend Monorepo';
    } else if (hasFrontend) {
      archetypeLabel = 'Frontend Monorepo';
    } else {
      archetypeLabel = 'Multi-Package Monorepo';
    }
    confidence = 0.95;
    evidence.push('Multiple workspaces/manifests detected across repo');
  } else if (hasFrontend && hasBackend) {
    archetype = 'fullstack';
    archetypeLabel = 'Fullstack Application (Frontend + Backend)';
    confidence = 0.93;
    evidence.push('Both Frontend UI and Backend server frameworks detected');
  } else if (hasDesktop) {
    archetype = 'desktop';
    archetypeLabel = hasFrontend ? 'Desktop Application (Electron/Web UI)' : 'Desktop Application';
    confidence = 0.95;
    evidence.push('Desktop runtime framework detected');
  } else if (hasBackend) {
    archetype = 'backend';
    archetypeLabel = 'Backend API / Service';
    confidence = 0.94;
    evidence.push('Server-side framework detected');
  } else if (hasFrontend) {
    archetype = 'frontend';
    archetypeLabel = 'Frontend Web Application';
    confidence = 0.94;
    evidence.push('Client-side UI framework detected');
  } else if (hasCli) {
    archetype = 'cli';
    archetypeLabel = 'CLI / Developer Tooling';
    confidence = 0.9;
    evidence.push('Binary/CLI entrypoint detected');
  } else if (params.sourceFilesCount > 0) {
    archetype = 'library';
    archetypeLabel = 'Library / Shared Module';
    confidence = 0.78;
    evidence.push(`${languages[0] ?? 'Source'} modules without web/server app entrypoint`);
  }

  const primaryStack = Array.from(
    new Set([
      ...frameworks.slice(0, 3),
      ...languages.filter((l) => l !== 'SQL' && l !== 'Prisma Schema').slice(0, 2),
      ...orms.slice(0, 1),
      ...databases.slice(0, 2),
    ]),
  ).slice(0, 6);

  const readmeSummary = extractReadmeInsights(params.readmeDocs[0]?.content).summary;
  const manifestSummary = params.descriptions[0];
  let purposeSummary = manifestSummary || readmeSummary;
  if (!purposeSummary) {
    purposeSummary =
      primaryStack.length > 0
        ? `${archetypeLabel} using ${primaryStack.join(', ')} (${params.sourceFilesCount} source files indexed).`
        : `${archetypeLabel} (${params.sourceFilesCount} source files indexed).`;
  } else if (readmeSummary && manifestSummary && readmeSummary !== manifestSummary) {
    purposeSummary = `${manifestSummary}. ${readmeSummary}`;
  }

  return {
    archetype,
    archetypeLabel,
    subRoles,
    confidence,
    purposeSummary: purposeSummary.slice(0, 400),
    primaryStack,
    evidence,
  };
}

const README_BOILERPLATE_PATTERNS: RegExp[] = [
  /this template provides a minimal setup/i,
  /react \+ vite/i,
  /bootstrapped with create react app/i,
  /create[- ]react[- ]app/i,
  /this is a \[?next\.js\]?.*project bootstrapped/i,
  /create-next-app/i,
  /spring initializr/i,
  /getting started/i,
  /^(npm|yarn|pnpm|bun) (install|run|start|dev)/i,
  /^docker (build|run|compose)/i,
  /^you can (start|edit) /i,
  /currently,? two official plugins/i,
  /expanding the eslint configuration/i,
];

const README_FEATURE_HEADING =
  /^#{1,4}\s*(features?|key features|capabilities|overview|about|highlights|chức năng|tính năng|giới thiệu|tổng quan)\b/i;

function isReadmeBoilerplate(text: string): boolean {
  return README_BOILERPLATE_PATTERNS.some((pattern) => pattern.test(text));
}

function cleanReadmeLine(line: string): string {
  return line
    .replace(/^>\s*/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^\d+\.\s+/, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`]/g, '')
    .trim();
}

export function extractReadmeInsights(readmeContent?: string): {
  summary: string | undefined;
  highlights: string[];
} {
  if (!readmeContent) return { summary: undefined, highlights: [] };
  const highlights: string[] = [];
  let inFeatureSection = false;
  for (const rawLine of readmeContent.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('#')) {
      inFeatureSection = README_FEATURE_HEADING.test(line);
      continue;
    }
    if (!inFeatureSection || highlights.length >= 5) continue;
    if (!/^([-*+]|\d+\.)\s+/.test(line)) continue;
    const cleaned = cleanReadmeLine(line);
    if (cleaned.length >= 8 && !isReadmeBoilerplate(cleaned)) {
      highlights.push(cleaned.slice(0, 160));
    }
  }
  return { summary: extractReadmeSummary(readmeContent), highlights };
}

function extractReadmeSummary(readmeContent?: string): string | undefined {
  if (!readmeContent) return undefined;
  const paragraphs: string[] = [];
  let buffer: string[] = [];

  for (const rawLine of readmeContent.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      if (buffer.length > 0) {
        paragraphs.push(buffer.join(' '));
        buffer = [];
      }
      continue;
    }
    if (
      line.startsWith('#') ||
      line.startsWith('[![') ||
      line.startsWith('![') ||
      line.startsWith('<img') ||
      line.startsWith('<div') ||
      line.startsWith('---') ||
      line.startsWith('```') ||
      /^([-*+]|\d+\.)\s+/.test(line)
    ) {
      continue;
    }
    const cleaned = line
      .replace(/^>\s*/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`]/g, '')
      .trim();
    if (cleaned.length >= 24) {
      buffer.push(cleaned);
    }
  }
  if (buffer.length > 0) paragraphs.push(buffer.join(' '));

  return paragraphs.find((p) => p.length >= 30 && !isReadmeBoilerplate(p))?.slice(0, 280);
}

function extractXmlTag(xml: string, tagName: string): string | undefined {
  const match = new RegExp(`<${tagName}>([\\s\\S]*?)</${tagName}>`, 'i').exec(xml);
  const cleaned = match?.[1]?.trim().replace(/\s+/g, ' ');
  return cleaned && cleaned.length > 3 ? cleaned : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

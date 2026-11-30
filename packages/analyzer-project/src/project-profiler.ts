import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, extname, join, relative } from 'node:path';
import type {
  IProjectProfiler,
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
  '.py': { name: 'Python', parserSupported: false },
  '.go': { name: 'Go', parserSupported: false },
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

export class ProjectProfiler implements IProjectProfiler {
  async analyzeProject(projectRoot: string, excludeDirs: string[]): Promise<TechnologyProfile> {
    const warnings: string[] = [];
    const excludedDirectories = new Set([...EXCLUDED_DIRECTORY_NAMES, ...excludeDirs]);
    const languageCounts = new Map<
      string,
      { count: number; paths: string[]; parserSupported: boolean }
    >();
    const manifests: ManifestDocument[] = [];

    await walkProject(
      projectRoot,
      projectRoot,
      excludedDirectories,
      languageCounts,
      manifests,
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

    for (const manifest of manifests) {
      const lowerName = manifest.name;
      const lowerContent = manifest.content.toLowerCase();

      if (lowerName === 'package.json') {
        detectNodeTechnologies(manifest, lowerContent, addFinding, warnings);
      } else if (lowerName === 'pom.xml' || lowerName.startsWith('build.gradle')) {
        addFinding('build-tool', lowerName === 'pom.xml' ? 'Maven' : 'Gradle', manifest.path, 0.99);
        if (lowerContent.includes('spring-boot')) {
          addFinding('framework', 'Spring Boot', manifest.path, 0.99);
        }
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
            ['fastapi', 'FastAPI'],
            ['django', 'Django'],
            ['flask', 'Flask'],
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
            ['github.com/gin-gonic/gin', 'Gin'],
            ['github.com/labstack/echo', 'Echo'],
            ['github.com/gofiber/fiber', 'Fiber'],
          ],
          addFinding,
        );
      } else if (lowerName === 'cargo.toml') {
        addFinding('build-tool', 'Cargo', manifest.path, 0.99);
        detectTextSignature(
          lowerContent,
          manifest.path,
          [
            ['axum', 'Axum'],
            ['actix-web', 'Actix Web'],
            ['tauri', 'Tauri'],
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
            ['laravel/framework', 'Laravel'],
            ['symfony/framework-bundle', 'Symfony'],
          ],
          addFinding,
        );
      } else if (lowerName === 'gemfile') {
        detectTextSignature(lowerContent, manifest.path, [['rails', 'Ruby on Rails']], addFinding);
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

    const languageFindingEntries = [...findings.values()].filter(
      (finding) => finding.category === 'language',
    );
    const sourceFilesCount = languageFindingEntries.reduce(
      (total, finding) => total + (finding.fileCount ?? 0),
      0,
    );
    const parserSupportedFilesCount = languageFindingEntries
      .filter((finding) => finding.parserSupported)
      .reduce((total, finding) => total + (finding.fileCount ?? 0), 0);

    return {
      detectedAt: new Date().toISOString(),
      sourceFilesCount,
      parserSupportedFilesCount,
      findings: [...findings.values()].map((finding) => ({
        ...finding,
        evidencePaths: finding.evidencePaths.slice(0, MAX_EVIDENCE_PATHS),
      })),
      warnings,
    };
  }
}

async function walkProject(
  root: string,
  directory: string,
  excludedDirectories: Set<string>,
  languages: Map<string, { count: number; paths: string[]; parserSupported: boolean }>,
  manifests: ManifestDocument[],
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
      await walkProject(root, absolutePath, excludedDirectories, languages, manifests, warnings);
      continue;
    }

    if (!entry.isFile()) continue;

    const extension = extname(entry.name).toLowerCase();
    const language = LANGUAGE_BY_EXTENSION[extension];
    if (language) {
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

    const lowerName = basename(entry.name).toLowerCase();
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
): void {
  let parsed: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    packageManager?: string;
  };
  try {
    parsed = JSON.parse(manifest.content) as typeof parsed;
  } catch (error) {
    warnings.push(`Could not parse "${manifest.path}": ${errorMessage(error)}`);
    return;
  }

  const dependencies = {
    ...parsed.dependencies,
    ...parsed.devDependencies,
  };
  const signatures: Array<[string, string, TechnologyCategory]> = [
    ['next', 'Next.js', 'framework'],
    ['react', 'React', 'framework'],
    ['vue', 'Vue', 'framework'],
    ['@angular/core', 'Angular', 'framework'],
    ['svelte', 'Svelte', 'framework'],
    ['@nestjs/core', 'NestJS', 'framework'],
    ['express', 'Express', 'framework'],
    ['fastify', 'Fastify', 'framework'],
    ['electron', 'Electron', 'framework'],
    ['vite', 'Vite', 'build-tool'],
    ['webpack', 'Webpack', 'build-tool'],
    ['turbo', 'Turborepo', 'build-tool'],
  ];

  for (const [dependency, name, category] of signatures) {
    if (dependencies[dependency]) {
      addFinding(category, name, manifest.path, 0.99);
    }
  }

  if (parsed.packageManager) {
    const manager = parsed.packageManager.split('@')[0];
    if (manager) {
      addFinding('package-manager', manager, manifest.path, 0.99);
    }
  } else if (lowerContent.includes('"workspaces"')) {
    addFinding('build-tool', 'npm-compatible workspaces', manifest.path, 0.8);
  }
}

function detectTextSignature(
  content: string,
  evidencePath: string,
  signatures: Array<[string, string]>,
  addFinding: (
    category: TechnologyCategory,
    name: string,
    evidencePath: string,
    confidence: number,
  ) => void,
): void {
  for (const [signature, name] of signatures) {
    if (content.includes(signature)) {
      addFinding('framework', name, evidencePath, 0.95);
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

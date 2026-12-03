import { createHash } from 'node:crypto';
import { access, readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type {
  IWorkspaceReader,
  VerificationProfileItem,
  WorkspaceFileEntry,
} from '@repo-brain/core-domain';

const MAX_SCAN_FILE_BYTES = 512 * 1024;
const ALLOWED_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mts',
  '.cts',
  '.mjs',
  '.cjs',
  '.java',
  '.py',
  '.go',
  '.rs',
  '.cs',
  '.c',
  '.h',
  '.cc',
  '.cpp',
  '.hpp',
  '.php',
  '.rb',
  '.kt',
  '.kts',
  '.swift',
  '.scala',
  '.dart',
  '.ex',
  '.exs',
  '.prisma',
  '.sql',
]);

export class NodeWorkspaceReader implements IWorkspaceReader {
  async exists(targetPath: string): Promise<boolean> {
    try {
      await access(targetPath);
      return true;
    } catch {
      return false;
    }
  }

  async listFiles(rootDir: string, excludeDirs: string[]): Promise<WorkspaceFileEntry[]> {
    const excluded = new Set(excludeDirs);
    const results: WorkspaceFileEntry[] = [];

    const walk = async (dir: string): Promise<void> => {
      const dirents = await readdir(dir, { withFileTypes: true });
      for (const dirent of dirents) {
        if (dirent.isDirectory()) {
          if (excluded.has(dirent.name) || dirent.name.startsWith('.')) {
            if (dirent.name !== '.github') continue;
          }
          await walk(join(dir, dirent.name));
          continue;
        }

        if (!dirent.isFile()) continue;
        const abs = join(dir, dirent.name);
        const rel = relative(rootDir, abs).replace(/\\/g, '/');
        const dotIdx = dirent.name.lastIndexOf('.');
        const ext = dotIdx >= 0 ? dirent.name.slice(dotIdx).toLowerCase() : '';
        const isLiquibaseCandidate =
          (ext === '.xml' || ext === '.yaml' || ext === '.yml') &&
          /(?:^|\/)(?:db|migration|migrations|liquibase|changelog)(?:\/|$)/i.test(rel);
        if (!ALLOWED_EXTENSIONS.has(ext) && !isLiquibaseCandidate) continue;

        results.push({ relativePath: rel, absolutePath: abs });
      }
    };

    await walk(rootDir);
    results.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    return results;
  }

  async readFile(rootDir: string, relativePath: string): Promise<string> {
    const absPath = join(rootDir, relativePath);
    const content = await readFile(absPath, 'utf8');
    if (content.length > MAX_SCAN_FILE_BYTES) {
      return content.slice(0, MAX_SCAN_FILE_BYTES);
    }
    return content;
  }

  hashContent(content: string): string {
    return createHash('sha256').update(content).digest('hex');
  }

  async readPathAliases(rootDir: string): Promise<Record<string, string[]>> {
    const aliases: Record<string, string[]> = {};

    const parseTsconfigPaths = async (tsconfigDir: string, fileName: string): Promise<void> => {
      try {
        const raw = await readFile(join(tsconfigDir, fileName), 'utf8');
        const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        const parsed = JSON.parse(stripped) as {
          compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> };
        };
        const pathsObj = parsed.compilerOptions?.paths;
        if (!pathsObj) return;
        const baseRel = relative(
          rootDir,
          join(tsconfigDir, parsed.compilerOptions?.baseUrl ?? '.'),
        ).replace(/\\/g, '/');

        for (const [aliasKey, targets] of Object.entries(pathsObj)) {
          aliases[aliasKey] = targets.map((t) => {
            const cleaned = t.replace(/^\.\//, '').replace(/\\/g, '/');
            return baseRel && baseRel !== '.' ? `${baseRel}/${cleaned}` : cleaned;
          });
        }
      } catch {
        // Ignore missing or unparseable tsconfig
      }
    };

    await parseTsconfigPaths(rootDir, 'tsconfig.json');
    await parseTsconfigPaths(rootDir, 'tsconfig.base.json');

    for (const parent of ['apps', 'packages']) {
      try {
        const dirs = await readdir(join(rootDir, parent), { withFileTypes: true });
        for (const dir of dirs) {
          if (!dir.isDirectory()) continue;
          const wsDir = join(rootDir, parent, dir.name);
          await parseTsconfigPaths(wsDir, 'tsconfig.json');
          try {
            const pkgRaw = await readFile(join(wsDir, 'package.json'), 'utf8');
            const pkg = JSON.parse(pkgRaw) as { name?: string };
            if (pkg.name) {
              const relBase = `${parent}/${dir.name}`;
              aliases[pkg.name] = [
                `${relBase}/src/index.ts`,
                `${relBase}/src/main.ts`,
                `${relBase}/src/index.tsx`,
              ];
              aliases[`${pkg.name}/*`] = [`${relBase}/src/*`];
            }
          } catch {
            // Skip packages without package.json
          }
        }
      } catch {
        // Optional workspace directory
      }
    }

    return aliases;
  }

  async detectVerificationProfiles(rootDir: string): Promise<VerificationProfileItem[]> {
    const profiles: VerificationProfileItem[] = [];

    const readPackageScripts = async (
      pkgDir: string,
      scopeGlob: string,
      fallbackName: string,
    ): Promise<void> => {
      try {
        const raw = await readFile(join(pkgDir, 'package.json'), 'utf8');
        const pkg = JSON.parse(raw) as {
          name?: string;
          scripts?: Record<string, string>;
        };
        const scripts = pkg.scripts ?? {};
        const commands: VerificationProfileItem['commands'] = {};
        if (scripts.lint) commands.lint = `bun run --filter ${pkg.name ?? fallbackName} lint`;
        if (scripts.typecheck) {
          commands.typecheck = `bun run --filter ${pkg.name ?? fallbackName} typecheck`;
        }
        if (scripts.test) commands.test = `bun run --filter ${pkg.name ?? fallbackName} test`;
        if (scripts.build) commands.build = `bun run --filter ${pkg.name ?? fallbackName} build`;

        if (Object.keys(commands).length > 0) {
          profiles.push({
            scopeGlob,
            moduleName: pkg.name ?? fallbackName,
            commands,
          });
        }
      } catch {
        // Skip directories without package.json
      }
    };

    try {
      const rootPkgRaw = await readFile(join(rootDir, 'package.json'), 'utf8');
      const rootPkg = JSON.parse(rootPkgRaw) as {
        name?: string;
        scripts?: Record<string, string>;
      };
      const scripts = rootPkg.scripts ?? {};
      const rootCommands: VerificationProfileItem['commands'] = {};
      if (scripts.lint) rootCommands.lint = 'bun run lint';
      if (scripts.typecheck) rootCommands.typecheck = 'bun run typecheck';
      if (scripts.test) rootCommands.test = 'bun run test';
      if (scripts.build) rootCommands.build = 'bun run build';

      if (Object.keys(rootCommands).length > 0) {
        profiles.push({
          scopeGlob: '**/*',
          moduleName: rootPkg.name ?? 'root',
          commands: rootCommands,
        });
      }
    } catch {
      // Non-Node repo
    }

    for (const parent of ['apps', 'packages']) {
      try {
        const entries = await readdir(join(rootDir, parent), { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory()) {
            await readPackageScripts(
              join(rootDir, parent, entry.name),
              `${parent}/${entry.name}/**`,
              entry.name,
            );
          }
        }
      } catch {
        // Optional workspace directory
      }
    }

    if (await this.exists(join(rootDir, 'pom.xml'))) {
      profiles.push({
        scopeGlob: '**/*.java',
        moduleName: 'maven-java',
        commands: {
          test: 'mvn test',
          build: 'mvn package -DskipTests',
        },
      });
    }

    return profiles;
  }
}

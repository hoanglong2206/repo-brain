import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';

export type DependencyType =
  'dependencies' | 'devDependencies' | 'peerDependencies' | 'optionalDependencies';
export type DependencySpecKind =
  'semver' | 'workspace' | 'local' | 'git' | 'alias' | 'tag' | 'unknown';

export interface DependencyInventoryEntry {
  name: string;
  declaredVersion: string;
  dependencyType: DependencyType;
  manifestPath: string;
  workspaceName: string | null;
  specKind: DependencySpecKind;
}

export interface DependencyInventory {
  manifestCount: number;
  dependencyCount: number;
  dependencies: DependencyInventoryEntry[];
  packageManagers: string[];
  lockfiles: string[];
  warnings: string[];
  truncated: boolean;
}

interface PackageManifest {
  name?: unknown;
  packageManager?: unknown;
  dependencies?: unknown;
  devDependencies?: unknown;
  peerDependencies?: unknown;
  optionalDependencies?: unknown;
}

const DEPENDENCY_TYPES: DependencyType[] = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];
const EXCLUDED_DIRECTORIES = new Set([
  'node_modules',
  '.git',
  '.repo-brain',
  '.turbo',
  'build',
  'dist',
  'dist-electron',
  'coverage',
  'vendor',
  'target',
  'obj',
  '__pycache__',
  '.venv',
  'venv',
]);
const LOCKFILE_PACKAGE_MANAGERS: Record<string, string> = {
  'package-lock.json': 'npm',
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
};
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_MANIFESTS = 500;
const MAX_DEPENDENCY_ENTRIES = 5000;
const MAX_VISITED_DIRECTORIES = 10000;
const MAX_DEPENDENCY_FIELD_LENGTH = 256;

export class DependencyInventoryAnalyzer {
  async analyzeProject(projectRoot: string): Promise<DependencyInventory> {
    const inventory: DependencyInventory = {
      manifestCount: 0,
      dependencyCount: 0,
      dependencies: [],
      packageManagers: [],
      lockfiles: [],
      warnings: [],
      truncated: false,
    };
    const packageManagers = new Set<string>();
    const lockfiles: string[] = [];
    let visitedDirectories = 0;

    const visit = async (directory: string): Promise<void> => {
      if (inventory.truncated) return;
      visitedDirectories += 1;
      if (visitedDirectories > MAX_VISITED_DIRECTORIES) {
        inventory.truncated = true;
        inventory.warnings.push(
          'Stopped dependency inventory after reaching the directory scan limit.',
        );
        return;
      }

      let entries;
      try {
        entries = await readdir(directory, { withFileTypes: true });
      } catch {
        inventory.warnings.push(
          `Could not inspect directory "${relative(projectRoot, directory).replace(/\\/g, '/') || '.'}".`,
        );
        return;
      }

      entries.sort((left, right) => left.name.localeCompare(right.name));
      for (const entry of entries) {
        const absolutePath = join(directory, entry.name);
        const relativePath = relative(projectRoot, absolutePath).replace(/\\/g, '/');

        if (entry.isDirectory()) {
          if (
            EXCLUDED_DIRECTORIES.has(entry.name) ||
            (entry.name.startsWith('.') && entry.name !== '.github')
          ) {
            continue;
          }
          await visit(absolutePath);
          if (inventory.truncated) return;
          continue;
        }

        if (!entry.isFile()) continue;

        const lowerName = basename(entry.name).toLowerCase();
        const inferredPackageManager = LOCKFILE_PACKAGE_MANAGERS[lowerName];
        if (inferredPackageManager) {
          lockfiles.push(relativePath);
          packageManagers.add(inferredPackageManager);
          continue;
        }
        if (lowerName !== 'package.json') continue;

        inventory.manifestCount += 1;
        if (inventory.manifestCount > MAX_MANIFESTS) {
          inventory.manifestCount -= 1;
          inventory.truncated = true;
          inventory.warnings.push(
            `Stopped dependency inventory after ${MAX_MANIFESTS} package manifests.`,
          );
          return;
        }

        let content: string;
        try {
          const fileInfo = await stat(absolutePath);
          if (fileInfo.size > MAX_MANIFEST_BYTES) {
            inventory.warnings.push(`Skipped oversized manifest "${relativePath}".`);
            continue;
          }
          content = await readFile(absolutePath, 'utf8');
        } catch {
          inventory.warnings.push(`Could not read manifest "${relativePath}".`);
          continue;
        }

        let manifest: PackageManifest;
        try {
          const parsed: unknown = JSON.parse(content);
          if (!isRecord(parsed)) throw new Error('Invalid package manifest shape');
          manifest = parsed;
        } catch {
          inventory.warnings.push(`Could not parse "${relativePath}".`);
          continue;
        }

        if (typeof manifest.packageManager === 'string') {
          const name = manifest.packageManager.split('@')[0]?.trim().toLowerCase();
          if (name && /^[a-z0-9._-]{1,64}$/.test(name)) packageManagers.add(name);
        }

        for (const dependencyType of DEPENDENCY_TYPES) {
          const declared = manifest[dependencyType];
          if (!isRecord(declared)) continue;

          for (const [name, rawVersion] of Object.entries(declared).sort(([left], [right]) =>
            left.localeCompare(right),
          )) {
            if (
              name.length > MAX_DEPENDENCY_FIELD_LENGTH ||
              typeof rawVersion !== 'string' ||
              rawVersion.trim().length === 0 ||
              rawVersion.length > MAX_DEPENDENCY_FIELD_LENGTH
            ) {
              inventory.warnings.push(
                `Skipped dependency with an invalid version declaration in "${relativePath}".`,
              );
              continue;
            }

            inventory.dependencyCount += 1;
            if (inventory.dependencies.length >= MAX_DEPENDENCY_ENTRIES) {
              continue;
            }
            inventory.dependencies.push({
              name,
              declaredVersion: rawVersion,
              dependencyType,
              manifestPath: relativePath,
              workspaceName: typeof manifest.name === 'string' ? manifest.name : null,
              specKind: classifySpec(rawVersion),
            });
          }
        }
      }
    };

    await visit(projectRoot);
    inventory.packageManagers = [...packageManagers].sort((left, right) =>
      left.localeCompare(right),
    );
    inventory.lockfiles = lockfiles.sort((left, right) => left.localeCompare(right));
    if (inventory.dependencyCount > inventory.dependencies.length) {
      inventory.truncated = true;
      inventory.warnings.push(
        'Dependency entries were capped; the reported count includes undisplayed entries.',
      );
    }

    return inventory;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function classifySpec(spec: string): DependencySpecKind {
  const normalized = spec.trim().toLowerCase();
  if (normalized.startsWith('workspace:')) return 'workspace';
  if (normalized.startsWith('file:') || normalized.startsWith('link:')) return 'local';
  if (normalized.startsWith('npm:')) return 'alias';
  if (
    normalized.startsWith('git+') ||
    normalized.startsWith('git://') ||
    normalized.startsWith('github:') ||
    normalized.startsWith('gitlab:') ||
    normalized.startsWith('bitbucket:') ||
    normalized.startsWith('git@') ||
    normalized.startsWith('http://') ||
    normalized.startsWith('https://') ||
    normalized.startsWith('ssh://')
  ) {
    return 'git';
  }
  if (normalized === 'latest' || /^[a-z][a-z0-9._-]*$/.test(normalized)) return 'tag';
  if (/^(?:\^|~|[<>=*xv0-9])/.test(normalized)) return 'semver';
  return 'unknown';
}

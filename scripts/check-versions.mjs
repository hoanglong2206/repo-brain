import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEPENDENCY_SECTIONS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

function tryExec(command, args) {
  try {
    return (
      execFileSync(command, args, {
        cwd: rootDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim() || 'unavailable'
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return `unavailable (${detail})`;
  }
}

function readJson(filePath) {
  const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
  if (!isRecord(parsed)) throw new Error('Manifest must contain a JSON object.');
  return parsed;
}

export function listWorkspacePackages(workspaceRoot) {
  const packages = [];
  const warnings = [];

  for (const group of ['apps', 'packages']) {
    const groupDir = join(workspaceRoot, group);
    if (!existsSync(groupDir)) continue;

    const entries = readdirSync(groupDir, { withFileTypes: true }).sort((left, right) =>
      left.name.localeCompare(right.name),
    );
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const pkgPath = join(groupDir, entry.name, 'package.json');
      if (!existsSync(pkgPath)) continue;

      try {
        const pkg = readJson(pkgPath);
        packages.push({
          workspace: `${group}/${entry.name}`,
          name: typeof pkg.name === 'string' ? pkg.name : entry.name,
          version: typeof pkg.version === 'string' ? pkg.version : '—',
          manifest: pkg,
        });
      } catch (error) {
        warnings.push(
          `Could not read workspace manifest "${group}/${entry.name}/package.json": ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  packages.sort((left, right) => left.workspace.localeCompare(right.workspace));
  return { packages, warnings };
}

export function collectDependencyRows(rootPackage, workspacePackages) {
  const rows = [];
  const warnings = [];
  const manifests = [
    { workspace: 'root', name: rootPackage.name ?? 'repo root', manifest: rootPackage },
    ...workspacePackages,
  ];

  for (const workspace of manifests) {
    for (const section of DEPENDENCY_SECTIONS) {
      const dependencies = workspace.manifest[section];
      if (dependencies === undefined) continue;
      if (!isRecord(dependencies)) {
        warnings.push(
          `Ignored invalid "${section}" in ${workspace.workspace}/package.json; expected an object.`,
        );
        continue;
      }

      for (const [name, declared] of Object.entries(dependencies)) {
        if (typeof declared !== 'string') {
          warnings.push(
            `Ignored non-string version for "${name}" in ${workspace.workspace}/package.json.`,
          );
          continue;
        }

        rows.push({
          Workspace: `${workspace.workspace} (${section})`,
          Package: name,
          Declared: declared,
        });
      }
    }
  }

  rows.sort(
    (left, right) =>
      left.Workspace.localeCompare(right.Workspace) || left.Package.localeCompare(right.Package),
  );
  return { rows, warnings };
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function runOutdatedCheck() {
  console.log('\n=== Checking Latest Available Versions (bun outdated --recursive) ===');
  try {
    execFileSync('bun', ['outdated', '--recursive'], {
      cwd: rootDir,
      stdio: 'inherit',
    });
    return true;
  } catch (error) {
    const status = error?.status;
    const code = error?.code;
    const detail = Number.isInteger(status)
      ? `exit code ${status}`
      : typeof code === 'string'
        ? code
        : 'unknown error';
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Dependency version check failed (${detail}): ${message}`);
    return false;
  }
}

function main() {
  try {
    console.log('=== Runtime Toolchain ===');
    console.log(`Bun:   ${tryExec('bun', ['-v'])}`);
    console.log(`Node:  ${tryExec('node', ['-v'])}`);
    console.log(`Git:   ${tryExec('git', ['--version'])}`);
    console.log(`Turbo: ${tryExec('bunx', ['turbo', '--version'])}`);

    const rootPackage = readJson(join(rootDir, 'package.json'));
    const { packages, warnings: workspaceWarnings } = listWorkspacePackages(rootDir);
    const { rows, warnings: dependencyWarnings } = collectDependencyRows(rootPackage, packages);

    console.log('\n=== Monorepo Workspaces ===');
    console.table([
      {
        Workspace: 'root',
        Package: rootPackage.name ?? 'repo root',
        Version: rootPackage.version ?? '—',
      },
      ...packages.map((pkg) => ({
        Workspace: pkg.workspace,
        Package: pkg.name,
        Version: pkg.version,
      })),
    ]);

    console.log('=== Declared Dependency Versions ===');
    console.table(rows);
    for (const warning of [...workspaceWarnings, ...dependencyWarnings]) {
      console.warn(`Warning: ${warning}`);
    }

    if (!runOutdatedCheck()) process.exitCode = 1;
  } catch (error) {
    console.error(
      `Could not generate dependency report: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main();
}

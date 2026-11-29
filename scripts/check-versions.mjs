import { execSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const rootDir = resolve('.');

function tryExec(cmd) {
  try {
    return execSync(cmd, { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unavailable';
  }
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function listWorkspacePackages() {
  const results = [];
  for (const group of ['apps', 'packages']) {
    const groupDir = join(rootDir, group);
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pkgPath = join(groupDir, entry.name, 'package.json');
      try {
        const pkg = readJson(pkgPath);
        results.push({
          workspace: `${group}/${entry.name}`,
          name: pkg.name,
          version: pkg.version,
          dependencies: pkg.dependencies ?? {},
          devDependencies: pkg.devDependencies ?? {},
        });
      } catch {
        // Ignore directories without package.json
      }
    }
  }
  return results;
}

console.log('=== Runtime Toolchain ===');
console.log(`Bun:   ${tryExec('bun -v')}`);
console.log(`Node:  ${tryExec('node -v')}`);
console.log(`Git:   ${tryExec('git --version')}`);
console.log(`Turbo: ${tryExec('bunx turbo --version')}`);

const rootPkg = readJson(join(rootDir, 'package.json'));
const workspaces = listWorkspacePackages();

console.log('\n=== Monorepo Workspaces ===');
console.table(
  workspaces.map((w) => ({
    Workspace: w.workspace,
    Package: w.name,
    Version: w.version,
  })),
);

console.log('=== Declared Dependency Versions ===');
const depRows = [];
for (const [pkg, spec] of Object.entries(rootPkg.devDependencies ?? {})) {
  depRows.push({ Workspace: 'root (dev)', Package: pkg, Declared: spec });
}
for (const w of workspaces) {
  for (const [pkg, spec] of Object.entries(w.dependencies)) {
    if (String(spec).startsWith('workspace:')) continue;
    depRows.push({ Workspace: w.name, Package: pkg, Declared: spec });
  }
  for (const [pkg, spec] of Object.entries(w.devDependencies)) {
    depRows.push({ Workspace: `${w.name} (dev)`, Package: pkg, Declared: spec });
  }
}
console.table(depRows);

console.log('=== Checking Latest Available Versions (bun outdated -r) ===');
try {
  execSync('bun outdated --recursive', { cwd: rootDir, stdio: 'inherit' });
} catch {
  // bun outdated exits cleanly or non-zero depending on state
}

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(__dirname, '..');
const devUrl = 'http://127.0.0.1:5173';

function runStep(cmd, args, cwd) {
  const res = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) {
    throw new Error(`Command "${cmd} ${args.join(' ')}" failed with code ${res.status ?? 1}`);
  }
}

function resolveElectronBinary() {
  const electronPkgDir = join(desktopDir, 'node_modules', 'electron');
  const pathTxt = join(electronPkgDir, 'path.txt');

  if (existsSync(pathTxt)) {
    const rel = readFileSync(pathTxt, 'utf8').trim();
    const bin = join(electronPkgDir, 'dist', rel);
    if (existsSync(bin)) return bin;
  }

  console.log('[desktop] Electron binary missing, running installer...');
  runStep('bun', [join(electronPkgDir, 'install.js')], electronPkgDir);

  if (existsSync(pathTxt)) {
    const rel = readFileSync(pathTxt, 'utf8').trim();
    const bin = join(electronPkgDir, 'dist', rel);
    if (existsSync(bin)) return bin;
  }

  throw new Error('Could not locate Electron binary after installation.');
}

async function isServerReady(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForServer(url, timeoutMs = 30000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await isServerReady(url)) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for Vite dev server at ${url}`);
}

async function main() {
  console.log('[desktop] Compiling Electron main & preload...');
  runStep('bunx', ['tsc', '-p', 'tsconfig.electron.json'], desktopDir);

  const electronBin = resolveElectronBinary();
  let viteProc = null;

  if (!(await isServerReady(devUrl))) {
    console.log(`[desktop] Starting Vite UI server at ${devUrl}...`);
    viteProc = spawn('bunx', ['vite', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], {
      cwd: desktopDir,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    await waitForServer(devUrl);
  } else {
    console.log(`[desktop] Reusing running Vite UI server at ${devUrl}`);
  }

  console.log('[desktop] Launching Electron desktop window...');
  const electronEnv = { ...process.env, VITE_DEV_SERVER_URL: devUrl };
  delete electronEnv.ELECTRON_RUN_AS_NODE;

  const electronProc = spawn(electronBin, ['.'], {
    cwd: desktopDir,
    stdio: 'inherit',
    env: electronEnv,
  });

  const cleanup = () => {
    if (viteProc && !viteProc.killed) {
      viteProc.kill();
    }
  };

  process.on('SIGINT', () => {
    cleanup();
    electronProc.kill();
    process.exit(0);
  });

  electronProc.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[desktop] Failed to start:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});

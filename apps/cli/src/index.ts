#!/usr/bin/env node
import { Command } from 'commander';
import { runInitCommand } from './commands/init.js';
import { runInstallHooksCommand } from './commands/install-hooks.js';
import { runNotifySyncCommand } from './commands/notify-sync.js';
import { runStatusCommand } from './commands/status.js';

const program = new Command();

program
  .name('repo-brain')
  .description('Thin CLI for repo-brain Git Hooks and Daemon sync triggers')
  .version('0.1.0');

program
  .command('init')
  .description('Initialize .repo-brain dual storage directories and .gitignore rules')
  .option('-p, --path <dir>', 'Target repository path', '.')
  .action(async (opts: { path: string }) => {
    await runInitCommand(opts.path);
  });

program
  .command('install-hooks')
  .description('Install non-blocking Git hooks (post-commit, post-merge, post-checkout)')
  .option('-p, --path <dir>', 'Target repository path', '.')
  .option('-d, --daemon <url>', 'Daemon base URL', 'http://127.0.0.1:7432')
  .action(async (opts: { path: string; daemon: string }) => {
    await runInstallHooksCommand(opts.path, opts.daemon);
  });

program
  .command('notify-sync')
  .description('Notify Daemon to execute incremental git-diff sync (<50ms timeout)')
  .option('-p, --path <dir>', 'Target repository path', '.')
  .option('-d, --daemon <url>', 'Daemon base URL', 'http://127.0.0.1:7432')
  .option('-t, --timeout <ms>', 'Request timeout in milliseconds', '45')
  .option('-q, --quiet', 'Suppress errors so Git hooks never fail', false)
  .action(async (opts: { path: string; daemon: string; timeout: string; quiet: boolean }) => {
    await runNotifySyncCommand({
      path: opts.path,
      daemon: opts.daemon,
      timeoutMs: Number(opts.timeout),
      quiet: opts.quiet,
    });
  });

program
  .command('status')
  .description('Check local .repo-brain state and Daemon health')
  .option('-p, --path <dir>', 'Target repository path', '.')
  .option('-d, --daemon <url>', 'Daemon base URL', 'http://127.0.0.1:7432')
  .action(async (opts: { path: string; daemon: string }) => {
    await runStatusCommand(opts.path, opts.daemon);
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

import { Eye, GitBranch, Plug } from 'lucide-react';
import type { IntegrationStatusDto } from '@repo-brain/contracts';
import { CodePreviewPanel, StatusBanner } from '@/component/shared';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';

export interface IntegrationPanelCardProps {
  projectRoot: string;
  status: IntegrationStatusDto | null;
  isInstallingHooks: boolean;
  hooksError: string | null;
  onInstallHooks: () => void;
  isTogglingWatcher?: boolean;
  onToggleWatcher?: (enabled: boolean) => void;
}

export function IntegrationPanelCard({
  projectRoot,
  status,
  isInstallingHooks,
  hooksError,
  onInstallHooks,
  isTogglingWatcher = false,
  onToggleWatcher,
}: IntegrationPanelCardProps) {
  if (!status) return null;

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'repo-brain': {
          command: 'node',
          args: status.mcpConfig.stdioEntryArgs,
          env: {
            REPO_BRAIN_PROJECT_ROOT: projectRoot.replace(/\\/g, '/'),
            REPO_BRAIN_LLM_MODE: 'deterministic-only',
          },
        },
      },
      streamableHttp: status.mcpConfig.streamableHttpUrl,
    },
    null,
    2,
  );

  const allHooksInstalled =
    status.hooksInstalled.postCommit &&
    status.hooksInstalled.postMerge &&
    status.hooksInstalled.postCheckout;

  return (
    <Card className="py-5 gap-3">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Plug className="h-4 w-4 text-indigo-400" />
          Git Hooks, Live Watcher &amp; App 2 MCP Integration
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          {onToggleWatcher ? (
            <Button
              size="sm"
              variant={status.watcherActive ? 'default' : 'outline'}
              disabled={isTogglingWatcher}
              onClick={() => onToggleWatcher(!status.watcherActive)}
            >
              <Eye className="h-3.5 w-3.5" />
              {status.watcherActive ? 'Live Watcher: ON' : 'Enable Live Watcher'}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant={allHooksInstalled ? 'secondary' : 'default'}
            disabled={!status.gitRepoDetected || isInstallingHooks}
            onClick={onInstallHooks}
          >
            <GitBranch className="h-3.5 w-3.5" />
            {isInstallingHooks
              ? 'Installing...'
              : allHooksInstalled
                ? 'Reinstall Git Hooks'
                : 'Install Git Hooks'}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge variant={status.gitRepoDetected ? 'secondary' : 'destructive'}>
            Git Repo: {status.gitRepoDetected ? 'Detected' : 'Not Found'}
          </Badge>
          <Badge variant={status.watcherActive ? 'default' : 'outline'}>
            Live Watcher: {status.watcherActive ? 'Active' : 'Off'}
          </Badge>
          <Badge variant={status.hooksInstalled.postCommit ? 'default' : 'outline'}>
            post-commit: {status.hooksInstalled.postCommit ? 'Active' : 'Missing'}
          </Badge>
          <Badge variant={status.hooksInstalled.postMerge ? 'default' : 'outline'}>
            post-merge: {status.hooksInstalled.postMerge ? 'Active' : 'Missing'}
          </Badge>
          <Badge variant={status.hooksInstalled.postCheckout ? 'default' : 'outline'}>
            post-checkout: {status.hooksInstalled.postCheckout ? 'Active' : 'Missing'}
          </Badge>
          <Badge variant="outline">Shared Pack Files: {status.compiledFilesCount}/3</Badge>
        </div>

        {hooksError ? <StatusBanner tone="danger">{hooksError}</StatusBanner> : null}

        <CodePreviewPanel
          title="App 2 MCP Configuration (Stdio & Streamable HTTP)"
          content={mcpSnippet}
          maxHeightClassName="max-h-52"
        />
      </CardContent>
    </Card>
  );
}

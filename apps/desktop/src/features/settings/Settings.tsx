import { useState } from 'react';
import { CheckCircle2, Cpu, Plug, Server } from 'lucide-react';
import type { LlmMode } from '@repo-brain/contracts';
import { CodePreviewPanel, PageHeader } from '@/component/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/component/ui';
import { DEFAULT_DAEMON_URL } from '@/constant';
import { useDaemonHealth } from '@/hooks';
import { toast, useDesktopStore } from '@/stores';

export function Settings() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const setDaemonUrl = useDesktopStore((state) => state.setDaemonUrl);
  const defaultLlmMode = useDesktopStore((state) => state.defaultLlmMode);
  const setDefaultLlmMode = useDesktopStore((state) => state.setDefaultLlmMode);
  const wsConnected = useDesktopStore((state) => state.wsConnected);

  const [urlDraft, setUrlDraft] = useState(daemonUrl);
  const healthQuery = useDaemonHealth();

  const handleSaveDaemonUrl = () => {
    const cleaned = urlDraft.trim().replace(/\/+$/, '') || DEFAULT_DAEMON_URL;
    setDaemonUrl(cleaned);
    setUrlDraft(cleaned);
    toast.success('Daemon endpoint updated', cleaned);
  };

  const handleResetDaemonUrl = () => {
    setDaemonUrl(DEFAULT_DAEMON_URL);
    setUrlDraft(DEFAULT_DAEMON_URL);
    toast.info('Reset to default Daemon URL', DEFAULT_DAEMON_URL);
  };

  const streamableMcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'repo-brain': {
          url: `${daemonUrl}/mcp`,
          headers: {
            'x-repo-brain-project': 'D:/path/to/target-repo',
          },
        },
      },
    },
    null,
    2,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Engine &"
        highlight="Settings"
        description="Configure Local Daemon connection, default synthesis mode, and App 2 MCP endpoints."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="py-5 gap-3">
          <CardHeader className="pb-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Server className="h-4 w-4 text-indigo-400" />
              Local Daemon Connection
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge
                variant={healthQuery.isSuccess ? 'default' : 'destructive'}
                className={
                  healthQuery.isSuccess
                    ? 'border-emerald-800 bg-emerald-950/70 text-emerald-300'
                    : undefined
                }
              >
                Daemon: {healthQuery.isSuccess ? 'Connected' : 'Offline'}
              </Badge>
              <Badge variant="outline">
                WebSocket: {wsConnected ? 'Live' : 'Reconnecting'}
              </Badge>
              {healthQuery.data ? (
                <Badge variant="secondary">v{healthQuery.data.version}</Badge>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Daemon HTTP Base URL
              </label>
              <div className="flex gap-2">
                <Input
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  placeholder={DEFAULT_DAEMON_URL}
                />
                <Button size="sm" onClick={handleSaveDaemonUrl}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Apply
                </Button>
                <Button size="sm" variant="ghost" onClick={handleResetDaemonUrl}>
                  Reset
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="py-5 gap-3">
          <CardHeader className="pb-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Cpu className="h-4 w-4 text-emerald-400" />
              Default Synthesis Mode
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Used as the pre-selected mode when opening the Scan Repository modal.
            </p>
            <Select
              value={defaultLlmMode}
              onValueChange={(value) => {
                setDefaultLlmMode(value as LlmMode);
                toast.success('Default LLM mode updated', value);
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="deterministic-only">
                  deterministic-only (100% Offline)
                </SelectItem>
                <SelectItem value="ollama-local">ollama-local (Local Ollama)</SelectItem>
                <SelectItem value="cloud">cloud (Vercel AI SDK)</SelectItem>
              </SelectContent>
            </Select>
          </CardContent>
        </Card>
      </div>

      <Card className="py-5 gap-3">
        <CardHeader className="pb-1">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Plug className="h-4 w-4 text-indigo-400" />
            Streamable HTTP MCP Endpoint
          </CardTitle>
        </CardHeader>
        <CardContent>
          <CodePreviewPanel
            title="MCP Streamable HTTP Config Template"
            content={streamableMcpSnippet}
            maxHeightClassName="max-h-52"
          />
        </CardContent>
      </Card>
    </div>
  );
}

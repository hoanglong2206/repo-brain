import { CheckCircle2, RefreshCw, RotateCcw, Server } from 'lucide-react';
import type { HealthResponseDto } from '@repo-brain/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from '@/component/ui';
import { DEFAULT_DAEMON_URL } from '@/constant';

export interface DaemonConnectionCardProps {
  urlDraft: string;
  onUrlDraftChange: (value: string) => void;
  wsConnected: boolean;
  health: HealthResponseDto | null;
  isHealthSuccess: boolean;
  isHealthFetching: boolean;
  onRefreshHealth: () => void;
  onApplyUrl: () => void;
  onResetUrl: () => void;
}

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  return `${hours}h ${mins % 60}m`;
}

export function DaemonConnectionCard({
  urlDraft,
  onUrlDraftChange,
  wsConnected,
  health,
  isHealthSuccess,
  isHealthFetching,
  onRefreshHealth,
  onApplyUrl,
  onResetUrl,
}: DaemonConnectionCardProps) {
  return (
    <Card className="h-full gap-4 py-5">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-1">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Server className="h-4 w-4 text-indigo-400" />
          Local Daemon Connection
        </CardTitle>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={onRefreshHealth}
          title="Check daemon health"
          aria-label="Check daemon health"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isHealthFetching ? 'animate-spin' : ''}`} />
        </Button>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge
            variant={isHealthSuccess ? 'default' : 'destructive'}
            className={
              isHealthSuccess
                ? 'border-emerald-800 bg-emerald-950/70 text-emerald-300'
                : undefined
            }
          >
            Daemon: {isHealthSuccess ? 'Connected' : 'Offline'}
          </Badge>
          <Badge variant="outline">WebSocket: {wsConnected ? 'Live' : 'Reconnecting'}</Badge>
          {health ? (
            <>
              <Badge variant="secondary">v{health.version}</Badge>
              <Badge variant="outline">{health.activeProjects} repos</Badge>
              <Badge variant="outline">Uptime {formatUptime(health.uptimeSeconds)}</Badge>
            </>
          ) : null}
        </div>

        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            onApplyUrl();
          }}
        >
          <label
            htmlFor="daemon-http-url"
            className="text-xs font-medium text-muted-foreground"
          >
            Daemon HTTP Base URL
          </label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="daemon-http-url"
              value={urlDraft}
              onChange={(e) => onUrlDraftChange(e.target.value)}
              placeholder={DEFAULT_DAEMON_URL}
              className="min-w-48 flex-1 font-mono text-xs"
            />
            <Button type="submit" size="sm">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Apply
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onResetUrl}
              title="Reset to http://127.0.0.1:7432"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Saved locally and used by both REST calls and WebSocket live scan events.
          </p>
        </form>
      </CardContent>
    </Card>
  );
}

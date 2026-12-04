import { Activity } from 'lucide-react';
import { Badge, Tooltip, TooltipContent, TooltipTrigger } from '@/component/ui';
import { useDaemonHealth } from '@/hooks';
import { useDesktopStore } from '@/stores';

export interface DaemonStatusPanelProps {
  collapsed?: boolean;
}

export function DaemonStatusPanel({ collapsed = false }: DaemonStatusPanelProps) {
  const wsConnected = useDesktopStore((state) => state.wsConnected);
  const healthQuery = useDaemonHealth();

  if (collapsed) {
    const isConnected = healthQuery.isSuccess;
    return (
      <div className="flex w-full justify-center border-t border-border/60 pt-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <div
              aria-label={`Daemon ${isConnected ? 'Connected' : 'Offline'}`}
              className={`relative flex h-9 w-9 cursor-default items-center justify-center rounded-xl border transition ${
                isConnected
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-400'
                  : 'border-rose-500/35 bg-rose-500/10 text-rose-400'
              }`}
            >
              <Activity className="h-4 w-4" />
              <span
                className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-background ${
                  wsConnected ? 'bg-indigo-400' : 'animate-pulse bg-amber-400'
                }`}
              />
            </div>
          </TooltipTrigger>
          <TooltipContent side="right" className="space-y-1">
            <div className="font-semibold">
              Daemon: {isConnected ? 'Connected' : 'Offline'}
            </div>
            <div className="text-muted-foreground">
              WebSocket: {wsConnected ? 'Live' : 'Reconnecting'}
            </div>
            {healthQuery.data ? (
              <div className="text-muted-foreground">Mode: {healthQuery.data.llmMode}</div>
            ) : null}
          </TooltipContent>
        </Tooltip>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-card/60 p-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground">Daemon</span>
        <Badge
          variant={healthQuery.isSuccess ? 'default' : 'destructive'}
          className={
            healthQuery.isSuccess
              ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800'
              : undefined
          }
        >
          {healthQuery.isSuccess ? 'Connected' : 'Offline'}
        </Badge>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground">WebSocket</span>
        <Badge
          variant="outline"
          className={
            wsConnected
              ? 'bg-indigo-950/70 text-indigo-300 border-indigo-800'
              : 'text-muted-foreground'
          }
        >
          {wsConnected ? 'Live' : 'Reconnecting'}
        </Badge>
      </div>
      {healthQuery.data ? (
        <div className="border-t border-border pt-1.5 text-[11px] text-muted-foreground">
          Mode: <span className="text-foreground">{healthQuery.data.llmMode}</span>
        </div>
      ) : null}
    </div>
  );
}

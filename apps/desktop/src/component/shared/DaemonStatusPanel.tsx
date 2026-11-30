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
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="flex w-full cursor-default flex-col items-center gap-1.5 rounded-lg border border-border bg-card/60 p-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                isConnected
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                  : 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.7)]'
              }`}
            />
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                wsConnected ? 'bg-indigo-400' : 'bg-amber-400 animate-pulse'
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

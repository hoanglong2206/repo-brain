import { Badge } from '@/component/ui';
import { useDaemonHealth } from '@/hooks';
import { useDesktopStore } from '@/stores';

export function DaemonStatusPanel() {
  const wsConnected = useDesktopStore((state) => state.wsConnected);
  const healthQuery = useDaemonHealth();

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

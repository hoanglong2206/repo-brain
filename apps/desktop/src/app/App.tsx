import { QueryClientProvider } from '@tanstack/react-query';
import {
  Activity,
  Brain,
  GitMerge,
  Network,
  Radar,
  ShieldAlert,
  type LucideIcon,
} from 'lucide-react';
import { DaemonStatusPanel } from '@/component/shared';
import { DESKTOP_ROUTES, type DesktopRouteId } from '@/constant';
import { useDaemonEvents } from '@/hooks';
import { appQueryClient } from '@/lib/react-query';
import {
  ConventionReviewScreen,
  FlowExplorerScreen,
  ImpactSimulatorScreen,
  LearnedRulesScreen,
  ScanDashboardScreen,
} from '@/screens';
import { useDesktopStore } from '@/stores';

const ROUTE_ICONS: Record<DesktopRouteId, LucideIcon> = {
  scan: Radar,
  conventions: ShieldAlert,
  flows: Network,
  impact: GitMerge,
  rules: Activity,
};

function DesktopShell() {
  const activeRoute = useDesktopStore((state) => state.activeRoute);
  const setActiveRoute = useDesktopStore((state) => state.setActiveRoute);

  useDaemonEvents();

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <aside className="flex w-64 shrink-0 flex-col justify-between border-r border-border bg-background/95 p-4">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Brain className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-foreground">repo-brain</div>
              <div className="text-[11px] text-muted-foreground">Codebase Intelligence</div>
            </div>
          </div>

          <nav className="space-y-1">
            {DESKTOP_ROUTES.map((route) => {
              const Icon = ROUTE_ICONS[route.id];
              const isActive = activeRoute === route.id;
              return (
                <button
                  key={route.id}
                  onClick={() => setActiveRoute(route.id)}
                  className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'border-indigo-500/40 bg-indigo-600/20 text-indigo-300'
                      : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {route.label}
                </button>
              );
            })}
          </nav>
        </div>

        <DaemonStatusPanel />
      </aside>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-6xl">
          {activeRoute === 'scan' && <ScanDashboardScreen />}
          {activeRoute === 'conventions' && <ConventionReviewScreen />}
          {activeRoute === 'flows' && <FlowExplorerScreen />}
          {activeRoute === 'impact' && <ImpactSimulatorScreen />}
          {activeRoute === 'rules' && <LearnedRulesScreen />}
        </div>
      </main>
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={appQueryClient}>
      <DesktopShell />
    </QueryClientProvider>
  );
}

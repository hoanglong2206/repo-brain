import {
  Brain,
  FolderGit2,
  LayoutDashboard,
  Plus,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { DaemonStatusPanel } from '@/component/shared';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/component/ui';
import type { DesktopRouteId, DesktopRouteMeta } from '@/constant';

const ROUTE_ICONS: Record<DesktopRouteId, LucideIcon> = {
  dashboard: LayoutDashboard,
  projects: FolderGit2,
  settings: Settings,
  project: FolderGit2,
};

export interface SidebarProps {
  routes: readonly DesktopRouteMeta[];
  activeRoute: DesktopRouteId;
  collapsed: boolean;
  onSelectRoute: (routeId: DesktopRouteId) => void;
  onOpenScanModal: () => void;
}

export function Sidebar({
  routes,
  activeRoute,
  collapsed,
  onSelectRoute,
  onOpenScanModal,
}: SidebarProps) {
  const scanButton = (
    <button
      type="button"
      onClick={onOpenScanModal}
      aria-label="Scan Repository"
      className={`flex cursor-pointer items-center bg-primary text-sm font-medium text-primary-foreground shadow-[0_2px_12px_rgba(99,102,241,0.35)] transition hover:bg-primary/90 active:scale-[0.97] ${
        collapsed
          ? 'mx-auto h-9 w-9 justify-center rounded-xl'
          : 'w-full gap-2 rounded-lg px-3 py-2'
      }`}
    >
      <Plus className="h-4 w-4 shrink-0" />
      {!collapsed ? <span className="truncate">Scan Repository</span> : null}
    </button>
  );

  return (
    <aside
      className={`flex h-full shrink-0 flex-col justify-between border-r border-border bg-background/95 transition-[width,padding] duration-200 ${
        collapsed ? 'w-[64px] items-center px-2 py-3.5' : 'w-64 p-4'
      }`}
    >
      <div className={`w-full ${collapsed ? 'space-y-3.5' : 'space-y-5'}`}>
        <div className={`flex items-center gap-2.5 ${collapsed ? 'justify-center' : 'px-1'}`}>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_2px_14px_rgba(99,102,241,0.35)]">
            <Brain className="h-5 w-5" />
          </div>
          {!collapsed ? (
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-foreground">repo-brain</div>
              <div className="truncate text-[11px] text-muted-foreground">
                Codebase Intelligence
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex justify-center">
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>{scanButton}</TooltipTrigger>
              <TooltipContent side="right">Scan Repository</TooltipContent>
            </Tooltip>
          ) : (
            scanButton
          )}
        </div>

        <nav
          className={
            collapsed
              ? 'mx-auto flex w-full flex-col items-center space-y-1.5 border-t border-border/60 pt-3.5'
              : 'w-full space-y-1.5 border-t border-border/70 pt-4'
          }
        >
          {routes.map((route) => {
            const Icon = ROUTE_ICONS[route.id];
            const isActive =
              activeRoute === route.id || (route.id === 'projects' && activeRoute === 'project');
            const navButton = (
              <button
                key={route.id}
                type="button"
                aria-label={route.label}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectRoute(route.id)}
                className={`relative flex cursor-pointer items-center border text-sm font-medium transition ${
                  collapsed
                    ? 'mx-auto h-9 w-9 justify-center rounded-xl'
                    : 'w-full gap-2.5 rounded-lg px-3 py-2'
                } ${
                  isActive
                    ? 'border-indigo-500/45 bg-indigo-500/15 text-indigo-300 shadow-[inset_0_1px_0_rgba(129,140,248,0.18)]'
                    : 'border-transparent text-muted-foreground hover:bg-accent/80 hover:text-foreground'
                }`}
              >
                {collapsed && isActive ? (
                  <span className="absolute -left-2 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-r-full bg-indigo-400" />
                ) : null}
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed ? <span className="truncate">{route.label}</span> : null}
              </button>
            );

            if (!collapsed) {
              return navButton;
            }

            return (
              <Tooltip key={route.id}>
                <TooltipTrigger asChild>{navButton}</TooltipTrigger>
                <TooltipContent side="right">{route.label}</TooltipContent>
              </Tooltip>
            );
          })}
        </nav>
      </div>

      <DaemonStatusPanel collapsed={collapsed} />
    </aside>
  );
}

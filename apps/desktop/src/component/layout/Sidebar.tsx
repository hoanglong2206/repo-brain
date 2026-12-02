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
      className={`flex w-full cursor-pointer items-center rounded-lg bg-primary text-sm font-medium text-primary-foreground shadow-sm transition hover:bg-primary/90 active:scale-[0.98] ${
        collapsed ? 'justify-center p-2.5' : 'gap-2 px-3 py-2'
      }`}
    >
      <Plus className="h-4 w-4 shrink-0" />
      {!collapsed ? <span className="truncate">Scan Repository</span> : null}
    </button>
  );

  return (
    <aside
      className={`flex h-full shrink-0 flex-col justify-between border-r border-border bg-background/95 transition-[width,padding] duration-200 ${
        collapsed ? 'w-[68px] items-center px-2.5 py-4' : 'w-64 p-4'
      }`}
    >
      <div className="w-full space-y-5">
        <div className={`flex items-center gap-2.5 ${collapsed ? 'justify-center' : 'px-1'}`}>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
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

        <div>
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>{scanButton}</TooltipTrigger>
              <TooltipContent side="right">Scan Repository</TooltipContent>
            </Tooltip>
          ) : (
            scanButton
          )}
        </div>

        <nav className="w-full space-y-1.5 border-t border-border/70 pt-4">
          {routes.map((route) => {
            const Icon = ROUTE_ICONS[route.id];
            const isActive =
              activeRoute === route.id || (route.id === 'projects' && activeRoute === 'project');
            const navButton = (
              <button
                key={route.id}
                type="button"
                onClick={() => onSelectRoute(route.id)}
                className={`flex w-full cursor-pointer items-center rounded-lg border text-sm font-medium transition ${
                  collapsed ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2'
                } ${
                  isActive
                    ? 'border-indigo-500/40 bg-indigo-600/20 text-indigo-300'
                    : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground'
                }`}
              >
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

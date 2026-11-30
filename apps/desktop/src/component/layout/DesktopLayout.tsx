import type { ReactNode } from 'react';
import type { ProjectSummaryDto } from '@repo-brain/contracts';
import type { DesktopRouteId, DesktopRouteMeta } from '@/constant';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

export interface DesktopLayoutProps {
  routes: readonly DesktopRouteMeta[];
  activeRoute: DesktopRouteId;
  activeProject: ProjectSummaryDto | null;
  sidebarCollapsed: boolean;
  onSelectRoute: (routeId: DesktopRouteId) => void;
  onToggleSidebar: () => void;
  children: ReactNode;
}

export function DesktopLayout({
  routes,
  activeRoute,
  activeProject,
  sidebarCollapsed,
  onSelectRoute,
  onToggleSidebar,
  children,
}: DesktopLayoutProps) {
  const activeRouteMeta = routes.find((r) => r.id === activeRoute);

  return (
    <div className="flex h-screen overflow-hidden bg-background text-foreground">
      <Sidebar
        routes={routes}
        activeRoute={activeRoute}
        collapsed={sidebarCollapsed}
        onSelectRoute={onSelectRoute}
      />

      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <Header
          activeRouteMeta={activeRouteMeta}
          activeProject={activeProject}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={onToggleSidebar}
        />

        <main className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-6">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>
    </div>
  );
}

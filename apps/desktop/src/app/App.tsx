import { QueryClientProvider } from '@tanstack/react-query';
import { DesktopLayout } from '@/component/layout';
import { TooltipProvider } from '@/component/ui';
import { DESKTOP_ROUTES } from '@/constant';
import { useDaemonEvents, useProjects } from '@/hooks';
import { appQueryClient } from '@/lib/react-query';
import {
  ConventionReviewScreen,
  FlowExplorerScreen,
  ImpactSimulatorScreen,
  ProjectOverviewScreen,
  ScanDashboardScreen,
} from '@/screens';
import { useDesktopStore } from '@/stores';

function DesktopShell() {
  const activeRoute = useDesktopStore((state) => state.activeRoute);
  const setActiveRoute = useDesktopStore((state) => state.setActiveRoute);
  const sidebarCollapsed = useDesktopStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useDesktopStore((state) => state.toggleSidebar);

  useDaemonEvents();
  const { activeProject } = useProjects();

  return (
    <DesktopLayout
      routes={DESKTOP_ROUTES}
      activeRoute={activeRoute}
      activeProject={activeProject}
      sidebarCollapsed={sidebarCollapsed}
      onSelectRoute={setActiveRoute}
      onToggleSidebar={toggleSidebar}
    >
      {activeRoute === 'overview' && <ProjectOverviewScreen />}
      {activeRoute === 'scan' && <ScanDashboardScreen />}
      {activeRoute === 'conventions' && <ConventionReviewScreen />}
      {activeRoute === 'flows' && <FlowExplorerScreen />}
      {activeRoute === 'impact' && <ImpactSimulatorScreen />}
    </DesktopLayout>
  );
}

export function App() {
  return (
    <QueryClientProvider client={appQueryClient}>
      <TooltipProvider delayDuration={120}>
        <DesktopShell />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

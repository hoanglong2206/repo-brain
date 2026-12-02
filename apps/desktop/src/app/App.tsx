import { QueryClientProvider } from '@tanstack/react-query';
import { DesktopLayout } from '@/component/layout';
import { Toaster, TooltipProvider } from '@/component/ui';
import { DESKTOP_ROUTES, SIDEBAR_NAV_ROUTES } from '@/constant';
import { ScanModal } from '@/features/scan-modal';
import { useDaemonEvents } from '@/hooks';
import { appQueryClient } from '@/lib/react-query';
import {
  DashboardScreen,
  ProjectListScreen,
  ProjectWorkspaceScreen,
  SettingsScreen,
} from '@/screens';
import { useDesktopStore } from '@/stores';

function DesktopShell() {
  const activeRoute = useDesktopStore((state) => state.activeRoute);
  const setActiveRoute = useDesktopStore((state) => state.setActiveRoute);
  const sidebarCollapsed = useDesktopStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useDesktopStore((state) => state.toggleSidebar);
  const openScanModal = useDesktopStore((state) => state.openScanModal);

  useDaemonEvents();

  return (
    <>
      <DesktopLayout
        routes={SIDEBAR_NAV_ROUTES}
        allRoutes={DESKTOP_ROUTES}
        activeRoute={activeRoute}
        sidebarCollapsed={sidebarCollapsed}
        onSelectRoute={setActiveRoute}
        onToggleSidebar={toggleSidebar}
        onOpenScanModal={openScanModal}
      >
        {activeRoute === 'dashboard' && <DashboardScreen />}
        {activeRoute === 'projects' && <ProjectListScreen />}
        {activeRoute === 'settings' && <SettingsScreen />}
        {activeRoute === 'project' && <ProjectWorkspaceScreen />}
      </DesktopLayout>

      <ScanModal />
      <Toaster />
    </>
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

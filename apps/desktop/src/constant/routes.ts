export type DesktopRouteId = 'dashboard' | 'projects' | 'settings' | 'project';

export interface DesktopRouteMeta {
  id: DesktopRouteId;
  path: string;
  label: string;
  description: string;
  showInSidebar?: boolean;
}

export const DESKTOP_ROUTES: readonly DesktopRouteMeta[] = [
  {
    id: 'dashboard',
    path: '/dashboard',
    label: 'Dashboard',
    description: 'Recent scans, scan performance metrics, and system overview.',
    showInSidebar: true,
  },
  {
    id: 'projects',
    path: '/projects',
    label: 'Repositories',
    description: 'Manage all scanned repository paths and sync status.',
    showInSidebar: true,
  },
  {
    id: 'settings',
    path: '/settings',
    label: 'Settings',
    description: 'Configure Daemon endpoint, default LLM mode, and MCP integration.',
    showInSidebar: true,
  },
  {
    id: 'project',
    path: '/project',
    label: 'Project Workspace',
    description: 'Inspect conventions, flows, impact trace, and compile Context Pack.',
    showInSidebar: false,
  },
] as const;

export const SIDEBAR_NAV_ROUTES = DESKTOP_ROUTES.filter((r) => r.showInSidebar !== false);

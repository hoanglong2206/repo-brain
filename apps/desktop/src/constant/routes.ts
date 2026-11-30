export type DesktopRouteId = 'overview' | 'scan' | 'conventions' | 'flows' | 'impact';

export interface DesktopRouteMeta {
  id: DesktopRouteId;
  path: string;
  label: string;
  description: string;
}

export const DESKTOP_ROUTES: readonly DesktopRouteMeta[] = [
  {
    id: 'overview',
    path: '/overview',
    label: 'Project Overview',
    description: 'Review repository technology, architecture, glossary, and directory structure.',
  },
  {
    id: 'scan',
    path: '/scan',
    label: 'Scan Dashboard',
    description: 'Validate repo path, select LLM mode, run Full Scan, and compile Context Pack.',
  },
  {
    id: 'conventions',
    path: '/conventions',
    label: 'Convention Resolver',
    description: 'Resolve competing conventions and manage legacy_ignore file flags.',
  },
  {
    id: 'flows',
    path: '/flows',
    label: 'Flow Explorer',
    description: 'Inspect and verify synthesized end-to-end flows and DB entities.',
  },
  {
    id: 'impact',
    path: '/impact',
    label: 'Impact Simulator',
    description: 'Trace impacted files, symbols, DB entities, and risks from a task or query.',
  },
] as const;

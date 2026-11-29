export type DesktopRouteId = 'scan' | 'conventions' | 'flows' | 'impact' | 'rules';

export interface DesktopRouteMeta {
  id: DesktopRouteId;
  path: string;
  label: string;
  description: string;
}

export const DESKTOP_ROUTES: readonly DesktopRouteMeta[] = [
  {
    id: 'scan',
    path: '/scan',
    label: 'Scan Dashboard',
    description: 'Scan repositories, monitor live Worker progress, and compile Context Pack.',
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
    description: 'Simulate MCP query_impact_subgraph with Token Budget Guard.',
  },
  {
    id: 'rules',
    path: '/rules',
    label: 'Learned Rules',
    description: 'Review PR learnings queued by App 2 before compiling LEARNED_RULES.md.',
  },
] as const;

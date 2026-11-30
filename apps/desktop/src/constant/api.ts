export const DEFAULT_DAEMON_URL = 'http://127.0.0.1:7432';
export const WS_EVENTS_PATH = '/ws/events';

export const API_ENDPOINTS = {
  HEALTH: '/health',
  PROJECTS: '/projects',
  PROJECT_VALIDATE_PATH: '/projects/validate-path',
  PROJECT_SCAN: '/projects/scan',
  PROJECT_SYNC: '/projects/sync',
  projectOverview: (projectId: string) => `/projects/${projectId}/overview`,
  projectDirectoryMap: (projectId: string) => `/projects/${projectId}/directory-map`,
  projectConflicts: (projectId: string) => `/projects/${projectId}/conflicts`,
  projectResolveConflict: (projectId: string) => `/projects/${projectId}/conflicts/resolve`,
  projectLegacyIgnore: (projectId: string) => `/projects/${projectId}/legacy-ignore`,
  projectCompile: (projectId: string) => `/projects/${projectId}/compile`,
  projectFlows: (projectId: string) => `/projects/${projectId}/flows`,
  projectFlowById: (projectId: string, flowId: string) => `/projects/${projectId}/flows/${flowId}`,
  projectSimulateImpact: (projectId: string) => `/projects/${projectId}/simulate-impact`,
  projectSymbols: (projectId: string) => `/projects/${projectId}/symbols`,
  projectIntegrationStatus: (projectId: string) => `/projects/${projectId}/integration-status`,
  projectInstallHooks: (projectId: string) => `/projects/${projectId}/install-hooks`,
  projectContextPack: (projectId: string) => `/projects/${projectId}/context-pack`,
} as const;

export const POLLING_INTERVALS = {
  HEALTH_MS: 8000,
  PROJECTS_MS: 5000,
  WS_RECONNECT_MS: 2500,
} as const;

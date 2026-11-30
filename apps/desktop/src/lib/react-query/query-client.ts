import { QueryClient } from '@tanstack/react-query';

export const appQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export const queryKeys = {
  health: (daemonUrl: string) => ['health', daemonUrl] as const,
  projects: (daemonUrl: string) => ['projects', daemonUrl] as const,
  directoryMaps: (daemonUrl: string) => ['directory-map', daemonUrl] as const,
  directoryMap: (daemonUrl: string, projectId: string | null) =>
    ['directory-map', daemonUrl, projectId] as const,
  projectOverview: (daemonUrl: string, projectId: string | null) =>
    ['project-overview', daemonUrl, projectId] as const,
  validatePath: (daemonUrl: string, path: string) => ['validate-path', daemonUrl, path] as const,
  conflicts: (daemonUrl: string, projectId: string | null) =>
    ['conflicts', daemonUrl, projectId] as const,
  flows: (daemonUrl: string, projectId: string | null) => ['flows', daemonUrl, projectId] as const,
  integrationStatus: (daemonUrl: string, projectId: string | null) =>
    ['integration-status', daemonUrl, projectId] as const,
  contextPack: (daemonUrl: string, projectId: string | null) =>
    ['context-pack', daemonUrl, projectId] as const,
  fileSymbols: (daemonUrl: string, projectId: string | null, filePath: string | null) =>
    ['file-symbols', daemonUrl, projectId, filePath] as const,
};

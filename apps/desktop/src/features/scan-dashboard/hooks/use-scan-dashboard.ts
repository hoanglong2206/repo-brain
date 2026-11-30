import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useProjects } from '@/hooks';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';
import { scanDashboardService } from '../services/scan-dashboard.service';
import { useScanFormStore } from '../stores/scan-form.store';

export type PathValidationStatus = 'idle' | 'validating' | 'valid' | 'invalid';

export function useScanDashboard() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const scanProgress = useDesktopStore((state) => state.scanProgress);
  const { projects, activeProject, setActiveProjectId } = useProjects();
  const { projectRootInput, llmMode, setProjectRootInput, setLlmMode } = useScanFormStore();

  const activeProjectId = activeProject?.id ?? null;
  const effectiveProjectRoot = (projectRootInput || activeProject?.rootPath || '').trim();

  const [debouncedPath, setDebouncedPath] = useState(effectiveProjectRoot);

  useEffect(() => {
    if (!effectiveProjectRoot) return;
    const timer = setTimeout(() => {
      setDebouncedPath(effectiveProjectRoot);
    }, 300);
    return () => clearTimeout(timer);
  }, [effectiveProjectRoot]);

  const activeDebouncedPath = effectiveProjectRoot ? debouncedPath : '';

  const validatePathQuery = useQuery({
    queryKey: queryKeys.validatePath(daemonUrl, activeDebouncedPath),
    queryFn: () => scanDashboardService.validatePath(activeDebouncedPath),
    enabled: Boolean(activeDebouncedPath),
    retry: false,
  });

  const isDebouncing =
    Boolean(effectiveProjectRoot) && effectiveProjectRoot !== activeDebouncedPath;
  const pathValidationStatus: PathValidationStatus = !effectiveProjectRoot
    ? 'idle'
    : isDebouncing || validatePathQuery.isFetching
      ? 'validating'
      : validatePathQuery.isError
        ? 'invalid'
        : validatePathQuery.data?.valid
          ? 'valid'
          : 'invalid';

  const integrationQuery = useQuery({
    queryKey: queryKeys.integrationStatus(daemonUrl, activeProjectId),
    queryFn: () => scanDashboardService.getIntegrationStatus(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const contextPackQuery = useQuery({
    queryKey: queryKeys.contextPack(daemonUrl, activeProjectId),
    queryFn: () => scanDashboardService.getContextPack(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const directoryMapQuery = useQuery({
    queryKey: queryKeys.directoryMap(daemonUrl, activeProjectId),
    queryFn: () => scanDashboardService.getDirectoryMap(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const scanMutation = useMutation({
    mutationFn: () => {
      if (pathValidationStatus !== 'valid') {
        throw new Error('Please enter a valid repository directory before scanning.');
      }
      return scanDashboardService.triggerScan({
        projectRoot: validatePathQuery.data?.resolvedPath || effectiveProjectRoot,
        llmMode,
      });
    },
    onSuccess: (data) => {
      setActiveProjectId(data.project.id);
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.integrationStatus(daemonUrl, data.project.id),
      });
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.directoryMap(daemonUrl, data.project.id),
      });
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.projectOverview(daemonUrl, data.project.id),
      });
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.validatePath(daemonUrl, activeDebouncedPath),
      });
    },
  });

  const syncMutation = useMutation({
    mutationFn: () => scanDashboardService.triggerSync(effectiveProjectRoot),
    onSuccess: (data) => {
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.directoryMaps(daemonUrl),
      });
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.projectOverview(daemonUrl, data.projectId),
      });
    },
  });

  const compileMutation = useMutation({
    mutationFn: () => {
      if (!activeProject) throw new Error('No active project');
      return scanDashboardService.compileContextPack(activeProject.id);
    },
    onSuccess: () => {
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.contextPack(daemonUrl, activeProjectId),
      });
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.integrationStatus(daemonUrl, activeProjectId),
      });
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.projectOverview(daemonUrl, activeProjectId),
      });
    },
  });

  const installHooksMutation = useMutation({
    mutationFn: () => {
      if (!activeProject) throw new Error('No active project');
      return scanDashboardService.installHooks(activeProject.id);
    },
    onSuccess: () => {
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.integrationStatus(daemonUrl, activeProjectId),
      });
    },
  });

  const handleBrowseDirectory = async (): Promise<void> => {
    const selected = await window.repoBrainDesktop?.selectDirectory();
    if (selected) {
      setProjectRootInput(selected);
      setDebouncedPath(selected);
    }
  };

  const handleSelectProject = (projectId: string, rootPath: string): void => {
    setActiveProjectId(projectId);
    setProjectRootInput(rootPath);
    setDebouncedPath(rootPath);
  };

  return {
    projects,
    activeProject,
    projectRootInput,
    effectiveProjectRoot,
    llmMode,
    scanProgress,
    canBrowseDirectory: Boolean(window.repoBrainDesktop),
    pathValidationStatus,
    pathValidation: validatePathQuery.data ?? null,
    pathValidationError: validatePathQuery.isError ? validatePathQuery.error.message : null,
    integrationStatus: integrationQuery.data ?? null,
    contextPack: contextPackQuery.data ?? null,
    directoryMap: directoryMapQuery.data ?? null,
    directoryMapIsLoading: directoryMapQuery.isLoading,
    directoryMapError: directoryMapQuery.isError ? directoryMapQuery.error.message : null,
    scanMutation,
    syncMutation,
    compileMutation,
    installHooksMutation,
    setProjectRootInput,
    setLlmMode,
    handleBrowseDirectory,
    handleSelectProject,
  };
}

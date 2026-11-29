import { useMutation, useQuery } from '@tanstack/react-query';
import { useProjects } from '@/hooks';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';
import { scanDashboardService } from '../services/scan-dashboard.service';
import { useScanFormStore } from '../stores/scan-form.store';

export function useScanDashboard() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const scanProgress = useDesktopStore((state) => state.scanProgress);
  const { projects, activeProject, setActiveProjectId } = useProjects();
  const { projectRootInput, llmMode, setProjectRootInput, setLlmMode } = useScanFormStore();

  const activeProjectId = activeProject?.id ?? null;
  const effectiveProjectRoot = projectRootInput.trim() || activeProject?.rootPath || '';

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

  const scanMutation = useMutation({
    mutationFn: () =>
      scanDashboardService.triggerScan({
        projectRoot: effectiveProjectRoot,
        llmMode,
      }),
    onSuccess: (data) => {
      setActiveProjectId(data.project.id);
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.integrationStatus(daemonUrl, data.project.id),
      });
    },
  });

  const syncMutation = useMutation({
    mutationFn: () => scanDashboardService.triggerSync(effectiveProjectRoot),
    onSuccess: () => {
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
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
    }
  };

  const handleSelectProject = (projectId: string, rootPath: string): void => {
    setActiveProjectId(projectId);
    setProjectRootInput(rootPath);
  };

  return {
    projects,
    activeProject,
    projectRootInput,
    effectiveProjectRoot,
    llmMode,
    scanProgress,
    canBrowseDirectory: Boolean(window.repoBrainDesktop),
    integrationStatus: integrationQuery.data ?? null,
    contextPack: contextPackQuery.data ?? null,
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

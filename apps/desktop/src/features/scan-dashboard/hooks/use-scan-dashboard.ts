import { useMutation } from '@tanstack/react-query';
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

  const effectiveProjectRoot = projectRootInput.trim() || activeProject?.rootPath || '';

  const scanMutation = useMutation({
    mutationFn: () =>
      scanDashboardService.triggerScan({
        projectRoot: effectiveProjectRoot,
        llmMode,
      }),
    onSuccess: (data) => {
      setActiveProjectId(data.project.id);
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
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
    scanMutation,
    syncMutation,
    compileMutation,
    setProjectRootInput,
    setLlmMode,
    handleBrowseDirectory,
    handleSelectProject,
  };
}

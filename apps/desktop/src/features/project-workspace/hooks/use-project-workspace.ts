import { useMutation, useQuery } from '@tanstack/react-query';
import { useProjects } from '@/hooks';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { toast, useDesktopStore } from '@/stores';
import { projectWorkspaceService } from '../services/project-workspace.service';

export function useProjectWorkspace() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const setActiveRoute = useDesktopStore((state) => state.setActiveRoute);
  const openScanModal = useDesktopStore((state) => state.openScanModal);
  const { activeProject } = useProjects();

  const activeProjectId = activeProject?.id ?? null;

  const integrationQuery = useQuery({
    queryKey: queryKeys.integrationStatus(daemonUrl, activeProjectId),
    queryFn: () => projectWorkspaceService.getIntegrationStatus(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const contextPackQuery = useQuery({
    queryKey: queryKeys.contextPack(daemonUrl, activeProjectId),
    queryFn: () => projectWorkspaceService.getContextPack(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const syncMutation = useMutation({
    mutationFn: () => {
      if (!activeProject) throw new Error('No active project');
      return projectWorkspaceService.triggerSync(activeProject.rootPath);
    },
    onSuccess: (res) => {
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
      toast.success(
        res.synced ? 'Changes Synced' : `Sync ${res.reason}`,
        res.changeReport?.headline
          ? res.changeReport.headline
          : `${res.changedFilesCount} changed file(s) • ${res.durationMs}ms`,
      );
    },
    onError: (err) => {
      toast.error('Sync changes failed', err instanceof Error ? err.message : 'Unknown error');
    },
  });

  const rescanMutation = useMutation({
    mutationFn: () => {
      if (!activeProject) throw new Error('No active project');
      return projectWorkspaceService.triggerFullRescan(activeProject.rootPath);
    },
    onSuccess: (res) => {
      void Promise.all([
        appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) }),
        appQueryClient.invalidateQueries({
          queryKey: queryKeys.projectOverview(daemonUrl, activeProjectId),
        }),
        appQueryClient.invalidateQueries({
          queryKey: queryKeys.directoryMap(daemonUrl, activeProjectId),
        }),
        appQueryClient.invalidateQueries({
          queryKey: queryKeys.flows(daemonUrl, activeProjectId),
        }),
        appQueryClient.invalidateQueries({
          queryKey: queryKeys.contextPack(daemonUrl, activeProjectId),
        }),
        appQueryClient.invalidateQueries({
          queryKey: queryKeys.integrationStatus(daemonUrl, activeProjectId),
        }),
      ]);
      toast.success(
        'Full Rescan Complete',
        `${res.project.filesCount.toLocaleString()} files · ${res.project.symbolsCount.toLocaleString()} symbols indexed`,
      );
    },
    onError: (err) => {
      toast.error('Full rescan failed', err instanceof Error ? err.message : 'Unknown error');
    },
  });

  const compileMutation = useMutation({
    mutationFn: () => {
      if (!activeProject) throw new Error('No active project');
      return projectWorkspaceService.compileContextPack(activeProject.id);
    },
    onSuccess: (res) => {
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.contextPack(daemonUrl, activeProjectId),
      });
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.integrationStatus(daemonUrl, activeProjectId),
      });
      toast.success(
        'Context Pack Compiled',
        `Generated ${res.generatedFiles.length} file(s) in .repo-brain/shared/`,
      );
    },
    onError: (err) => {
      toast.error('Compile failed', err instanceof Error ? err.message : 'Unknown error');
    },
  });

  const installHooksMutation = useMutation({
    mutationFn: () => {
      if (!activeProject) throw new Error('No active project');
      return projectWorkspaceService.installHooks(activeProject.id);
    },
    onSuccess: (res) => {
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.integrationStatus(daemonUrl, activeProjectId),
      });
      toast.success('Git Hooks Installed', res.installedHooks.join(', '));
    },
    onError: (err) => {
      toast.error('Hook installation failed', err instanceof Error ? err.message : 'Unknown error');
    },
  });

  const watcherMutation = useMutation({
    mutationFn: (enabled: boolean) => {
      if (!activeProject) throw new Error('No active project');
      return projectWorkspaceService.toggleWatcher(activeProject.id, enabled);
    },
    onSuccess: (res) => {
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.integrationStatus(daemonUrl, activeProjectId),
      });
      toast.success(
        res.watcherActive ? 'Live Watcher Enabled' : 'Live Watcher Stopped',
        res.watcherActive
          ? 'File edits sync automatically after 1.5s debounce.'
          : 'Stopped watching workspace files.',
      );
    },
    onError: (err) => {
      toast.error('Watcher toggle failed', err instanceof Error ? err.message : 'Unknown error');
    },
  });

  const taskBundleMutation = useMutation({
    mutationFn: (task: string) => {
      if (!activeProject) throw new Error('No active project');
      return projectWorkspaceService.planTaskBundle(activeProject.id, task);
    },
    onError: (err) => {
      toast.error(
        'Failed to generate Task Bundle',
        err instanceof Error ? err.message : 'Unknown error',
      );
    },
  });

  return {
    activeProject,
    integrationStatus: integrationQuery.data ?? null,
    contextPack: contextPackQuery.data ?? null,
    syncMutation,
    rescanMutation,
    compileMutation,
    installHooksMutation,
    watcherMutation,
    taskBundleMutation,
    goBackToRepositories: () => setActiveRoute('projects'),
    openScanModal,
  };
}

import { useQuery } from '@tanstack/react-query';
import { useProjects } from '@/hooks';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';
import { projectOverviewService } from '../services/project-overview.service';

export function useProjectOverview() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const { activeProject } = useProjects();
  const projectId = activeProject?.id ?? null;

  const overviewQuery = useQuery({
    queryKey: queryKeys.projectOverview(daemonUrl, projectId),
    queryFn: () => projectOverviewService.getOverview(projectId!),
    enabled: Boolean(projectId),
  });

  const directoryMapQuery = useQuery({
    queryKey: queryKeys.directoryMap(daemonUrl, projectId),
    queryFn: () => projectOverviewService.getDirectoryMap(projectId!),
    enabled: Boolean(projectId),
  });

  const refresh = async (): Promise<void> => {
    await Promise.all([
      overviewQuery.refetch(),
      directoryMapQuery.refetch(),
      appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) }),
    ]);
  };

  return {
    activeProject,
    overview: overviewQuery.data ?? null,
    overviewIsLoading: overviewQuery.isLoading,
    overviewError: overviewQuery.isError ? overviewQuery.error.message : null,
    directoryMap: directoryMapQuery.data ?? null,
    directoryMapIsLoading: directoryMapQuery.isLoading,
    directoryMapError: directoryMapQuery.isError ? directoryMapQuery.error.message : null,
    isRefreshing: overviewQuery.isFetching || directoryMapQuery.isFetching,
    refresh,
  };
}

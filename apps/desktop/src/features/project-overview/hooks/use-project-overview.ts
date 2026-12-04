import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ProjectOverviewDto } from '@repo-brain/contracts';
import { useProjects } from '@/hooks';
import { projectAnalysisService } from '@/lib/api/project-analysis.service';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';
import { projectOverviewService } from '../services/project-overview.service';

export function useProjectOverview() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const { activeProject } = useProjects();
  const projectId = activeProject?.id ?? null;
  const [isRefreshingDirectory, setIsRefreshingDirectory] = useState(false);

  const overviewQuery = useQuery({
    queryKey: queryKeys.projectOverview(daemonUrl, projectId),
    queryFn: () => projectOverviewService.getOverview(projectId!),
    enabled: Boolean(projectId),
  });

  const refreshDirectoryMap = async (): Promise<void> => {
    if (!projectId) return;
    setIsRefreshingDirectory(true);
    try {
      const freshDirectoryMap = await projectAnalysisService.getDirectoryMap(projectId, true);
      appQueryClient.setQueryData<ProjectOverviewDto | undefined>(
        queryKeys.projectOverview(daemonUrl, projectId),
        (prev) => (prev ? { ...prev, directoryMap: freshDirectoryMap } : prev),
      );
      if (!overviewQuery.data) {
        const freshOverview = await projectOverviewService.getOverview(projectId, true);
        appQueryClient.setQueryData(
          queryKeys.projectOverview(daemonUrl, projectId),
          freshOverview,
        );
      }
    } finally {
      setIsRefreshingDirectory(false);
    }
  };

  return {
    activeProject,
    overview: overviewQuery.data ?? null,
    overviewIsLoading: overviewQuery.isLoading,
    overviewError: overviewQuery.isError ? overviewQuery.error.message : null,
    directoryMap: overviewQuery.data?.directoryMap ?? null,
    directoryMapIsLoading: overviewQuery.isLoading,
    directoryMapError: overviewQuery.isError ? overviewQuery.error.message : null,
    isRefreshingDirectory,
    refreshDirectoryMap,
  };
}

import { useQuery } from '@tanstack/react-query';
import type { ProjectsListResponseDto, ProjectSummaryDto } from '@repo-brain/contracts';
import { API_ENDPOINTS, POLLING_INTERVALS } from '@/constant';
import { daemonAxios } from '@/lib/axios';
import { queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';

export function useProjects() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const activeProjectId = useDesktopStore((state) => state.activeProjectId);
  const setActiveProjectId = useDesktopStore((state) => state.setActiveProjectId);

  const query = useQuery({
    queryKey: queryKeys.projects(daemonUrl),
    queryFn: async (): Promise<ProjectsListResponseDto> => {
      const { data } = await daemonAxios.get<ProjectsListResponseDto>(API_ENDPOINTS.PROJECTS);
      return data;
    },
    refetchInterval: POLLING_INTERVALS.PROJECTS_MS,
  });

  const projects: ProjectSummaryDto[] = query.data?.projects ?? [];
  const activeProject =
    projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;

  return {
    ...query,
    projects,
    activeProject,
    activeProjectId: activeProject?.id ?? activeProjectId,
    setActiveProjectId,
  };
}

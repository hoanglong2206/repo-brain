import type { DirectoryMapDto, ProjectOverviewDto } from '@repo-brain/contracts';
import { API_ENDPOINTS } from '@/constant';
import { daemonAxios } from '@/lib/axios';

export const projectAnalysisService = {
  async getOverview(projectId: string, forceRefresh = false): Promise<ProjectOverviewDto> {
    const { data } = await daemonAxios.get<ProjectOverviewDto>(
      API_ENDPOINTS.projectOverview(projectId),
      forceRefresh ? { params: { refresh: 'true' } } : undefined,
    );
    return data;
  },

  async getDirectoryMap(projectId: string, forceRefresh = false): Promise<DirectoryMapDto> {
    const { data } = await daemonAxios.get<DirectoryMapDto>(
      API_ENDPOINTS.projectDirectoryMap(projectId),
      forceRefresh ? { params: { refresh: 'true' } } : undefined,
    );
    return data;
  },
};

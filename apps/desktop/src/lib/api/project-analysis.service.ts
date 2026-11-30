import type { DirectoryMapDto, ProjectOverviewDto } from '@repo-brain/contracts';
import { API_ENDPOINTS } from '@/constant';
import { daemonAxios } from '@/lib/axios';

export const projectAnalysisService = {
  async getOverview(projectId: string): Promise<ProjectOverviewDto> {
    const { data } = await daemonAxios.get<ProjectOverviewDto>(
      API_ENDPOINTS.projectOverview(projectId),
    );
    return data;
  },

  async getDirectoryMap(projectId: string): Promise<DirectoryMapDto> {
    const { data } = await daemonAxios.get<DirectoryMapDto>(
      API_ENDPOINTS.projectDirectoryMap(projectId),
    );
    return data;
  },
};

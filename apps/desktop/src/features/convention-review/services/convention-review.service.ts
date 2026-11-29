import type { ConflictItemDto } from '@repo-brain/contracts';
import { API_ENDPOINTS } from '@/constant';
import { daemonAxios } from '@/lib/axios';
import type { ProjectConflictsResponse, ResolveConflictPayload } from '../types';
export { matchesGlobPattern } from './glob-matcher';

export const conventionReviewService = {
  async getConflicts(projectId: string): Promise<ProjectConflictsResponse> {
    const { data } = await daemonAxios.get<ProjectConflictsResponse>(
      API_ENDPOINTS.projectConflicts(projectId),
    );
    return data;
  },

  async resolveConflict(
    projectId: string,
    payload: ResolveConflictPayload,
  ): Promise<{ conflict: ConflictItemDto }> {
    const { data } = await daemonAxios.post<{ conflict: ConflictItemDto }>(
      API_ENDPOINTS.projectResolveConflict(projectId),
      payload,
    );
    return data;
  },

  async toggleLegacyIgnore(
    projectId: string,
    paths: string[],
    isLegacy: boolean,
  ): Promise<{ updated: number; isLegacy: boolean }> {
    const { data } = await daemonAxios.post<{ updated: number; isLegacy: boolean }>(
      API_ENDPOINTS.projectLegacyIgnore(projectId),
      { paths, isLegacy },
    );
    return data;
  },
};

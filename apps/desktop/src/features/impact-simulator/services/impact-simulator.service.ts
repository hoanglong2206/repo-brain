import type { QueryImpactSubgraphOutput } from '@repo-brain/contracts';
import { API_ENDPOINTS } from '@/constant';
import { daemonAxios } from '@/lib/axios';
import type { ImpactQueryPayload } from '../types';
import { buildImpactSubgraphLayout } from './subgraph-layout';

export { buildImpactSubgraphLayout, type ImpactSubgraphLayout } from './subgraph-layout';

export const impactSimulatorService = {
  async simulateImpact(
    projectId: string,
    payload: ImpactQueryPayload,
  ): Promise<QueryImpactSubgraphOutput> {
    const { data } = await daemonAxios.post<QueryImpactSubgraphOutput>(
      API_ENDPOINTS.projectSimulateImpact(projectId),
      payload,
    );
    return data;
  },

  buildImpactSubgraphLayout,
};

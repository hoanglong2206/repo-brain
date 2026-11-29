import type { BusinessFlowDto } from '@repo-brain/contracts';
import { API_ENDPOINTS } from '@/constant';
import { daemonAxios } from '@/lib/axios';
import type { ProjectFlowsResponse, ProjectSymbolsResponse, UpdateFlowPayload } from '../types';
import { buildFlowDagreLayout, buildModuleGraphLayout, resolveInspectedNode } from './graph-layout';

export { buildModuleGraphLayout, resolveInspectedNode } from './graph-layout';

export const flowExplorerService = {
  async getFlows(projectId: string): Promise<ProjectFlowsResponse> {
    const { data } = await daemonAxios.get<ProjectFlowsResponse>(
      API_ENDPOINTS.projectFlows(projectId),
    );
    return data;
  },

  async getFileSymbols(projectId: string, filePath: string): Promise<ProjectSymbolsResponse> {
    const { data } = await daemonAxios.get<ProjectSymbolsResponse>(
      API_ENDPOINTS.projectSymbols(projectId),
      { params: { filePath } },
    );
    return data;
  },

  async updateFlow(
    projectId: string,
    flowId: string,
    patch: UpdateFlowPayload,
  ): Promise<{ flow: BusinessFlowDto }> {
    const { data } = await daemonAxios.patch<{ flow: BusinessFlowDto }>(
      API_ENDPOINTS.projectFlowById(projectId, flowId),
      patch,
    );
    return data;
  },

  buildDagreLayout: buildFlowDagreLayout,
  buildModuleGraphLayout,
  resolveInspectedNode,
};

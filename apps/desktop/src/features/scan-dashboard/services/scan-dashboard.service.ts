import type { CompileResultDto, ProjectSummaryDto, SyncResultDto } from '@repo-brain/contracts';
import { API_ENDPOINTS } from '@/constant';
import { daemonAxios } from '@/lib/axios';
import type { ScanTriggerPayload } from '../types';

export const scanDashboardService = {
  async triggerScan(payload: ScanTriggerPayload): Promise<{ project: ProjectSummaryDto }> {
    const { data } = await daemonAxios.post<{ project: ProjectSummaryDto }>(
      API_ENDPOINTS.PROJECT_SCAN,
      payload,
    );
    return data;
  },

  async triggerSync(projectRoot: string): Promise<SyncResultDto> {
    const { data } = await daemonAxios.post<SyncResultDto>(API_ENDPOINTS.PROJECT_SYNC, {
      projectRoot,
      triggerSource: 'manual',
    });
    return data;
  },

  async compileContextPack(projectId: string): Promise<CompileResultDto> {
    const { data } = await daemonAxios.post<CompileResultDto>(
      API_ENDPOINTS.projectCompile(projectId),
      {},
    );
    return data;
  },
};

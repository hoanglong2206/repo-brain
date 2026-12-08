import type {
  CompileResultDto,
  ContextPackPreviewDto,
  InstallHooksResponseDto,
  IntegrationStatusDto,
  PlanTaskContextOutput,
  ProjectSummaryDto,
  SyncResultDto,
  WatcherStatusDto,
} from '@repo-brain/contracts';
import { API_ENDPOINTS } from '@/constant';
import { daemonAxios } from '@/lib/axios';
import { useDesktopStore } from '@/stores';

export const projectWorkspaceService = {
  async triggerSync(projectRoot: string): Promise<SyncResultDto> {
    const { data } = await daemonAxios.post<SyncResultDto>(API_ENDPOINTS.PROJECT_SYNC, {
      projectRoot,
      triggerSource: 'manual',
    });
    return data;
  },

  async triggerFullRescan(projectRoot: string): Promise<{ project: ProjectSummaryDto }> {
    const { data } = await daemonAxios.post<{ project: ProjectSummaryDto }>(
      API_ENDPOINTS.PROJECT_SCAN,
      {
        projectRoot,
        forceFull: true,
        autoCompile: useDesktopStore.getState().autoCompileAfterScan,
      },
    );
    return data;
  },

  async compileContextPack(projectId: string): Promise<CompileResultDto> {
    const { data } = await daemonAxios.post<CompileResultDto>(
      API_ENDPOINTS.projectCompile(projectId),
      {},
    );
    return data;
  },

  async getIntegrationStatus(projectId: string): Promise<IntegrationStatusDto> {
    const { data } = await daemonAxios.get<IntegrationStatusDto>(
      API_ENDPOINTS.projectIntegrationStatus(projectId),
    );
    return data;
  },

  async installHooks(projectId: string): Promise<InstallHooksResponseDto> {
    const { data } = await daemonAxios.post<InstallHooksResponseDto>(
      API_ENDPOINTS.projectInstallHooks(projectId),
    );
    return data;
  },

  async getContextPack(projectId: string): Promise<ContextPackPreviewDto> {
    const { data } = await daemonAxios.get<ContextPackPreviewDto>(
      API_ENDPOINTS.projectContextPack(projectId),
    );
    return data;
  },

  async toggleWatcher(projectId: string, enabled: boolean): Promise<WatcherStatusDto> {
    const { data } = await daemonAxios.post<WatcherStatusDto>(
      API_ENDPOINTS.projectWatcher(projectId),
      { enabled },
    );
    return data;
  },

  async planTaskBundle(projectId: string, task: string): Promise<PlanTaskContextOutput> {
    const { data } = await daemonAxios.post<PlanTaskContextOutput>(
      API_ENDPOINTS.projectTaskBundle(projectId),
      { task, maxTokens: useDesktopStore.getState().taskBundleMaxTokens },
    );
    return data;
  },
};

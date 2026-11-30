import type {
  CompileResultDto,
  ContextPackPreviewDto,
  DirectoryMapDto,
  InstallHooksResponseDto,
  IntegrationStatusDto,
  ProjectSummaryDto,
  SyncResultDto,
  ValidatePathResponseDto,
} from '@repo-brain/contracts';
import { API_ENDPOINTS } from '@/constant';
import { daemonAxios } from '@/lib/axios';
import { projectAnalysisService } from '@/lib/api/project-analysis.service';
import type { ScanTriggerPayload } from '../types';

export const scanDashboardService = {
  async validatePath(projectRoot: string): Promise<ValidatePathResponseDto> {
    const { data } = await daemonAxios.post<ValidatePathResponseDto>(
      API_ENDPOINTS.PROJECT_VALIDATE_PATH,
      { projectRoot },
    );
    return data;
  },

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

  async getDirectoryMap(projectId: string): Promise<DirectoryMapDto> {
    return projectAnalysisService.getDirectoryMap(projectId);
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
};

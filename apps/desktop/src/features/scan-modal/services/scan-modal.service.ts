import type { LlmMode, ProjectSummaryDto, ValidatePathResponseDto } from '@repo-brain/contracts';
import { API_ENDPOINTS } from '@/constant';
import { daemonAxios } from '@/lib/axios';
import { useDesktopStore } from '@/stores';

export const scanModalService = {
  async validatePath(projectRoot: string): Promise<ValidatePathResponseDto> {
    const { data } = await daemonAxios.post<ValidatePathResponseDto>(
      API_ENDPOINTS.PROJECT_VALIDATE_PATH,
      { projectRoot },
    );
    return data;
  },

  async triggerScan(payload: {
    projectRoot: string;
    llmMode: LlmMode;
  }): Promise<{ project: ProjectSummaryDto; scan?: { durationMs?: number } }> {
    const { data } = await daemonAxios.post<{
      project: ProjectSummaryDto;
      scan?: { durationMs?: number };
    }>(
      API_ENDPOINTS.PROJECT_SCAN,
      { ...payload, autoCompile: useDesktopStore.getState().autoCompileAfterScan },
      { timeout: 600_000 },
    );
    return data;
  },
};

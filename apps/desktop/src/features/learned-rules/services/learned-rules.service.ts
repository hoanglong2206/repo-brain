import type { ContextPackPreviewDto, LearnedRuleDto } from '@repo-brain/contracts';
import { API_ENDPOINTS } from '@/constant';
import { daemonAxios } from '@/lib/axios';
import type { CompiledRulesPreview, ProposeRulePayload, ReviewRulePayload } from '../types';

export const learnedRulesService = {
  async getLearnedRules(projectId: string): Promise<{ rules: LearnedRuleDto[] }> {
    const { data } = await daemonAxios.get<{ rules: LearnedRuleDto[] }>(
      API_ENDPOINTS.projectLearnedRules(projectId),
    );
    return data;
  },

  async proposeLearnedRule(
    projectId: string,
    payload: ProposeRulePayload,
  ): Promise<{ rule: LearnedRuleDto }> {
    const { data } = await daemonAxios.post<{ rule: LearnedRuleDto }>(
      API_ENDPOINTS.projectLearnedRules(projectId),
      payload,
    );
    return data;
  },

  async reviewLearnedRule(
    projectId: string,
    payload: ReviewRulePayload,
  ): Promise<{ rule: LearnedRuleDto }> {
    const { data } = await daemonAxios.patch<{ rule: LearnedRuleDto }>(
      API_ENDPOINTS.projectLearnedRuleById(projectId, payload.ruleId),
      {
        status: payload.status,
        scopeGlob: payload.scopeGlob,
        title: payload.title,
        ruleText: payload.ruleText,
      },
    );
    return data;
  },

  async getCompiledRulesPreview(projectId: string): Promise<CompiledRulesPreview> {
    const { data } = await daemonAxios.get<ContextPackPreviewDto>(
      API_ENDPOINTS.projectContextPack(projectId),
    );
    const file = data.files.find((entry) => entry.fileName === 'LEARNED_RULES.md');
    return {
      content: file?.content ?? '',
      exists: file?.exists ?? false,
      updatedAt: data.compiledAt ?? null,
    };
  },
};

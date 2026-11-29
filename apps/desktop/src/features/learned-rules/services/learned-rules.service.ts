import type { LearnedRuleDto } from '@repo-brain/contracts';
import { API_ENDPOINTS } from '@/constant';
import { daemonAxios } from '@/lib/axios';
import type { ProposeRulePayload, ReviewRulePayload } from '../types';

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
      { status: payload.status, scopeGlob: payload.scopeGlob },
    );
    return data;
  },
};

import type { LearnedRuleStatus } from '@repo-brain/contracts';

export type LearnedRuleFilterStatus = 'all' | LearnedRuleStatus;

export interface ProposeRulePayload {
  prContext: string;
  reviewComment: string;
  suggestedScope: string;
}

export interface ReviewRulePayload {
  ruleId: string;
  status: 'approved' | 'rejected';
  scopeGlob?: string;
  title?: string;
  ruleText?: string;
}

export interface CompiledRulesPreview {
  content: string;
  exists: boolean;
  updatedAt: string | null;
}

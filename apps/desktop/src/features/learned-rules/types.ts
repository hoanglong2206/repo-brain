export interface ProposeRulePayload {
  prContext: string;
  reviewComment: string;
  suggestedScope: string;
}

export interface ReviewRulePayload {
  ruleId: string;
  status: 'approved' | 'rejected';
  scopeGlob?: string;
}

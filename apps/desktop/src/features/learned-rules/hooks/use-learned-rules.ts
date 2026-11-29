import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useProjects } from '@/hooks';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';
import { learnedRulesService } from '../services/learned-rules.service';
import type { ReviewRulePayload } from '../types';

export function useLearnedRules() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const { activeProjectId } = useProjects();
  const [prContext, setPrContext] = useState('PR #101');
  const [suggestedScope, setSuggestedScope] = useState('packages/**');
  const [reviewComment, setReviewComment] = useState('');

  const rulesQuery = useQuery({
    queryKey: queryKeys.learnedRules(daemonUrl, activeProjectId),
    queryFn: () => learnedRulesService.getLearnedRules(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const proposeMutation = useMutation({
    mutationFn: () =>
      learnedRulesService.proposeLearnedRule(activeProjectId!, {
        prContext,
        reviewComment,
        suggestedScope,
      }),
    onSuccess: () => {
      setReviewComment('');
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.learnedRules(daemonUrl, activeProjectId),
      });
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: (payload: ReviewRulePayload) =>
      learnedRulesService.reviewLearnedRule(activeProjectId!, payload),
    onSuccess: () => {
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.learnedRules(daemonUrl, activeProjectId),
      });
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
    },
  });

  return {
    activeProjectId,
    rules: rulesQuery.data?.rules ?? [],
    prContext,
    suggestedScope,
    reviewComment,
    setPrContext,
    setSuggestedScope,
    setReviewComment,
    proposeMutation,
    reviewRule: reviewMutation.mutate,
  };
}

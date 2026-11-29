import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useProjects } from '@/hooks';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';
import { learnedRulesService } from '../services/learned-rules.service';
import type { LearnedRuleFilterStatus, ReviewRulePayload } from '../types';

export function useLearnedRules() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const { activeProjectId } = useProjects();
  const [prContext, setPrContext] = useState('PR #101');
  const [suggestedScope, setSuggestedScope] = useState('packages/**');
  const [reviewComment, setReviewComment] = useState('');
  const [statusFilter, setStatusFilter] = useState<LearnedRuleFilterStatus>('all');

  const rulesQuery = useQuery({
    queryKey: queryKeys.learnedRules(daemonUrl, activeProjectId),
    queryFn: () => learnedRulesService.getLearnedRules(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const compiledRulesQuery = useQuery({
    queryKey: queryKeys.contextPack(daemonUrl, activeProjectId),
    queryFn: () => learnedRulesService.getCompiledRulesPreview(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const invalidateRulesState = () => {
    void appQueryClient.invalidateQueries({
      queryKey: queryKeys.learnedRules(daemonUrl, activeProjectId),
    });
    void appQueryClient.invalidateQueries({
      queryKey: queryKeys.contextPack(daemonUrl, activeProjectId),
    });
    void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
  };

  const proposeMutation = useMutation({
    mutationFn: () =>
      learnedRulesService.proposeLearnedRule(activeProjectId!, {
        prContext,
        reviewComment,
        suggestedScope,
      }),
    onSuccess: () => {
      setReviewComment('');
      invalidateRulesState();
    },
  });

  const reviewMutation = useMutation({
    mutationFn: (payload: ReviewRulePayload) =>
      learnedRulesService.reviewLearnedRule(activeProjectId!, payload),
    onSuccess: invalidateRulesState,
  });

  const allRules = useMemo(() => rulesQuery.data?.rules ?? [], [rulesQuery.data?.rules]);

  const statusCounts = useMemo<Record<LearnedRuleFilterStatus, number>>(() => {
    const counts: Record<LearnedRuleFilterStatus, number> = {
      all: allRules.length,
      pending: 0,
      approved: 0,
      rejected: 0,
    };
    for (const rule of allRules) {
      counts[rule.status] += 1;
    }
    return counts;
  }, [allRules]);

  const filteredRules = useMemo(
    () =>
      statusFilter === 'all' ? allRules : allRules.filter((rule) => rule.status === statusFilter),
    [allRules, statusFilter],
  );

  return {
    activeProjectId,
    totalRulesCount: allRules.length,
    rules: filteredRules,
    statusFilter,
    setStatusFilter,
    statusCounts,
    compiledPreview: compiledRulesQuery.data ?? { content: '', exists: false, updatedAt: null },
    prContext,
    suggestedScope,
    reviewComment,
    setPrContext,
    setSuggestedScope,
    setReviewComment,
    proposeMutation,
    isReviewing: reviewMutation.isPending,
    reviewRule: reviewMutation.mutate,
  };
}

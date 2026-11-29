import { EmptyProjectState, PageHeader } from '@/component/shared';
import { ProposeRuleCard } from './components/propose-form/ProposeRuleCard';
import { CompiledRulesPreviewCard } from './components/rules-preview/CompiledRulesPreviewCard';
import { LearnedRulesQueueList } from './components/rules-queue/LearnedRulesQueueList';
import { useLearnedRules } from './hooks/use-learned-rules';

export function LearnedRules() {
  const {
    activeProjectId,
    totalRulesCount,
    rules,
    statusFilter,
    setStatusFilter,
    statusCounts,
    compiledPreview,
    prContext,
    suggestedScope,
    reviewComment,
    setPrContext,
    setSuggestedScope,
    setReviewComment,
    proposeMutation,
    isReviewing,
    reviewRule,
  } = useLearnedRules();

  if (!activeProjectId) {
    return <EmptyProjectState />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Closed-Loop"
        highlight="Learned Rules Queue"
        description="Approve PR review learnings queued by App 2 to compile them into .repo-brain/shared/LEARNED_RULES.md."
      />

      <ProposeRuleCard
        prContext={prContext}
        suggestedScope={suggestedScope}
        reviewComment={reviewComment}
        isSubmitting={proposeMutation.isPending}
        onPrContextChange={setPrContext}
        onScopeChange={setSuggestedScope}
        onCommentChange={setReviewComment}
        onSubmit={() => proposeMutation.mutate()}
      />

      <LearnedRulesQueueList
        rules={rules}
        totalCount={totalRulesCount}
        statusFilter={statusFilter}
        statusCounts={statusCounts}
        isReviewing={isReviewing}
        onStatusFilterChange={setStatusFilter}
        onReview={reviewRule}
      />

      <CompiledRulesPreviewCard preview={compiledPreview} />
    </div>
  );
}

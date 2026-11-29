import { useState } from 'react';
import { Check, Pencil, ShieldCheck, X } from 'lucide-react';
import type { LearnedRuleDto } from '@repo-brain/contracts';
import { Badge, Button, Card, CardContent, Input, Textarea } from '@/component/ui';
import type { LearnedRuleFilterStatus, ReviewRulePayload } from '../../types';

const STATUS_TABS: Array<{ value: LearnedRuleFilterStatus; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

export interface LearnedRulesQueueListProps {
  rules: LearnedRuleDto[];
  totalCount: number;
  statusFilter: LearnedRuleFilterStatus;
  statusCounts: Record<LearnedRuleFilterStatus, number>;
  isReviewing: boolean;
  onStatusFilterChange: (status: LearnedRuleFilterStatus) => void;
  onReview: (payload: ReviewRulePayload) => void;
}

interface RuleQueueItemProps {
  rule: LearnedRuleDto;
  isReviewing: boolean;
  onReview: (payload: ReviewRulePayload) => void;
}

function RuleQueueItem({ rule, isReviewing, onReview }: RuleQueueItemProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState(rule.title);
  const [scopeGlob, setScopeGlob] = useState(rule.scopeGlob);
  const [ruleText, setRuleText] = useState(rule.ruleText);

  const buildPatch = (status: 'approved' | 'rejected'): ReviewRulePayload => ({
    ruleId: rule.id,
    status,
    title: title.trim() || rule.title,
    scopeGlob: scopeGlob.trim() || rule.scopeGlob,
    ruleText: ruleText.trim() || rule.ruleText,
  });

  return (
    <Card className="py-5">
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-indigo-400" />
              <h3 className="font-semibold text-foreground">{rule.title}</h3>
              <Badge
                variant={
                  rule.status === 'rejected'
                    ? 'destructive'
                    : rule.status === 'approved'
                      ? 'default'
                      : 'outline'
                }
                className={
                  rule.status === 'approved'
                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800'
                    : rule.status === 'pending'
                      ? 'border-amber-700 text-amber-300'
                      : undefined
                }
              >
                {rule.status}
              </Badge>
            </div>
            <p className="text-sm text-foreground/90">{rule.ruleText}</p>
            <div className="text-xs text-muted-foreground">
              Scope: <code className="text-indigo-300">{rule.scopeGlob}</code> • Source:{' '}
              {rule.sourcePr}
            </div>
          </div>

          {rule.status === 'pending' ? (
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setIsEditing((prev) => !prev)}>
                <Pencil className="h-3.5 w-3.5" />
                {isEditing ? 'Hide Edit' : 'Edit'}
              </Button>
              <Button
                size="sm"
                className="bg-emerald-600 text-white hover:bg-emerald-500"
                disabled={isReviewing}
                onClick={() => onReview(buildPatch('approved'))}
              >
                <Check className="h-3.5 w-3.5" />
                Approve
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={isReviewing}
                onClick={() => onReview(buildPatch('rejected'))}
              >
                <X className="h-3.5 w-3.5" />
                Reject
              </Button>
            </div>
          ) : null}
        </div>

        {rule.status === 'pending' && isEditing ? (
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-background/60 p-3 text-xs md:grid-cols-2">
            <div className="space-y-1">
              <label
                className="font-medium text-muted-foreground"
                htmlFor={`rule-title-${rule.id}`}
              >
                Title
              </label>
              <Input
                id={`rule-title-${rule.id}`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label
                className="font-medium text-muted-foreground"
                htmlFor={`rule-scope-${rule.id}`}
              >
                Scope Glob
              </label>
              <Input
                id={`rule-scope-${rule.id}`}
                className="font-mono"
                value={scopeGlob}
                onChange={(e) => setScopeGlob(e.target.value)}
              />
            </div>
            <div className="space-y-1 md:col-span-2">
              <label className="font-medium text-muted-foreground" htmlFor={`rule-text-${rule.id}`}>
                Rule Text
              </label>
              <Textarea
                id={`rule-text-${rule.id}`}
                rows={2}
                value={ruleText}
                onChange={(e) => setRuleText(e.target.value)}
              />
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function LearnedRulesQueueList({
  rules,
  totalCount,
  statusFilter,
  statusCounts,
  isReviewing,
  onStatusFilterChange,
  onReview,
}: LearnedRulesQueueListProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {STATUS_TABS.map((tab) => (
          <Button
            key={tab.value}
            size="sm"
            variant={statusFilter === tab.value ? 'default' : 'outline'}
            onClick={() => onStatusFilterChange(tab.value)}
          >
            {tab.label} ({statusCounts[tab.value]})
          </Button>
        ))}
      </div>

      {totalCount === 0 ? (
        <Card>
          <CardContent className="py-5 text-sm text-muted-foreground">
            No learned rules queued yet. App 2 can submit them via MCP tool{' '}
            <code>propose_learned_rule</code>.
          </CardContent>
        </Card>
      ) : rules.length === 0 ? (
        <Card>
          <CardContent className="py-5 text-sm text-muted-foreground">
            No rules with status <span className="font-medium text-foreground">{statusFilter}</span>
            .
          </CardContent>
        </Card>
      ) : (
        rules.map((rule) => (
          <RuleQueueItem key={rule.id} rule={rule} isReviewing={isReviewing} onReview={onReview} />
        ))
      )}
    </div>
  );
}

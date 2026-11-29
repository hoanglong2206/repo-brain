import { Check, ShieldCheck, X } from 'lucide-react';
import type { LearnedRuleDto } from '@repo-brain/contracts';
import { Badge, Button, Card, CardContent } from '@/component/ui';
import type { ReviewRulePayload } from '../../types';

export interface LearnedRulesQueueListProps {
  rules: LearnedRuleDto[];
  onReview: (payload: ReviewRulePayload) => void;
}

export function LearnedRulesQueueList({ rules, onReview }: LearnedRulesQueueListProps) {
  if (rules.length === 0) {
    return (
      <Card>
        <CardContent>
          <div className="text-sm text-muted-foreground">
            No learned rules queued yet. App 2 can submit them via MCP tool{' '}
            <code>propose_learned_rule</code>.
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {rules.map((rule) => (
        <Card key={rule.id} className="py-5">
          <CardContent className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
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
              <div className="flex shrink-0 gap-2">
                <Button
                  size="sm"
                  className="bg-emerald-600 text-white hover:bg-emerald-500"
                  onClick={() => onReview({ ruleId: rule.id, status: 'approved' })}
                >
                  <Check className="h-3.5 w-3.5" />
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => onReview({ ruleId: rule.id, status: 'rejected' })}
                >
                  <X className="h-3.5 w-3.5" />
                  Reject
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

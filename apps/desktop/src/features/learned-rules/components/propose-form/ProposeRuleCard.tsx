import { Plus } from 'lucide-react';
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Textarea } from '@/component/ui';

export interface ProposeRuleCardProps {
  prContext: string;
  suggestedScope: string;
  reviewComment: string;
  isSubmitting: boolean;
  onPrContextChange: (value: string) => void;
  onScopeChange: (value: string) => void;
  onCommentChange: (value: string) => void;
  onSubmit: () => void;
}

export function ProposeRuleCard({
  prContext,
  suggestedScope,
  reviewComment,
  isSubmitting,
  onPrContextChange,
  onScopeChange,
  onCommentChange,
  onSubmit,
}: ProposeRuleCardProps) {
  return (
    <Card className="py-5 gap-3">
      <CardHeader className="pb-1">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Plus className="h-4 w-4 text-indigo-400" />
          Propose Rule (Simulated PR Review)
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Input
            placeholder="PR Context (e.g. PR #101 - Fix SQLite FTS5 escaping)"
            value={prContext}
            onChange={(e) => onPrContextChange(e.target.value)}
          />
          <Input
            placeholder="Scope Glob (e.g. packages/storage-sqlite/**)"
            value={suggestedScope}
            onChange={(e) => onScopeChange(e.target.value)}
          />
        </div>
        <Textarea
          rows={2}
          placeholder="Review rule text..."
          value={reviewComment}
          onChange={(e) => onCommentChange(e.target.value)}
        />
        <Button size="sm" disabled={!reviewComment.trim() || isSubmitting} onClick={onSubmit}>
          Queue Pending Rule
        </Button>
      </CardContent>
    </Card>
  );
}

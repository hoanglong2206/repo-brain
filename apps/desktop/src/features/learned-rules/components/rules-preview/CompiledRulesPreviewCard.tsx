import { FileText } from 'lucide-react';
import { CodePreviewPanel } from '@/component/shared';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';
import type { CompiledRulesPreview } from '../../types';

export interface CompiledRulesPreviewCardProps {
  preview: CompiledRulesPreview;
}

export function CompiledRulesPreviewCard({ preview }: CompiledRulesPreviewCardProps) {
  return (
    <Card className="py-5 gap-3">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-1">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <FileText className="h-4 w-4 text-emerald-400" />
          Compiled Shared Rules (<code>.repo-brain/shared/LEARNED_RULES.md</code>)
        </CardTitle>
        <Badge
          variant={preview.exists ? 'default' : 'outline'}
          className={
            preview.exists ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800' : undefined
          }
        >
          {preview.exists ? 'Compiled' : 'Not compiled yet'}
        </Badge>
      </CardHeader>

      <CardContent className="space-y-2">
        {preview.updatedAt ? (
          <div className="text-xs text-muted-foreground">
            Last updated: {new Date(preview.updatedAt).toLocaleString()}
          </div>
        ) : null}
        <CodePreviewPanel
          title=".repo-brain/shared/LEARNED_RULES.md"
          content={preview.content}
          emptyText="Approve a pending rule or run Compile Shared Context Pack to generate LEARNED_RULES.md."
          maxHeightClassName="max-h-72"
        />
      </CardContent>
    </Card>
  );
}

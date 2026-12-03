import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { PlanTaskContextOutput } from '@repo-brain/contracts';
import { CodePreviewPanel } from '@/component/shared';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from '@/component/ui';

export interface TaskBundleCardProps {
  bundle: PlanTaskContextOutput | null;
  isGenerating?: boolean;
  onGenerate: (task: string) => void;
}

export function TaskBundleCard({
  bundle,
  isGenerating = false,
  onGenerate,
}: TaskBundleCardProps) {
  const [taskInput, setTaskInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = taskInput.trim();
    if (!trimmed || isGenerating) return;
    onGenerate(trimmed);
  };

  return (
    <Card className="gap-3 py-5">
      <CardHeader className="space-y-1 pb-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-indigo-400" />
          Pre-Plan Task Router Bundle (App 2 <code>plan_task_context</code>)
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Enter any sample engineering task to preview the token-budgeted context bundle (matched
          flows, signatures &amp; guards, DB impact, <code>whereToCreate</code>, and verification
          commands) served to App 2.
        </p>
      </CardHeader>

      <CardContent className="space-y-3">
        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
          <Input
            value={taskInput}
            onChange={(e) => setTaskInput(e.target.value)}
            placeholder="e.g. Add approvalNote column and API validation for consent workflows..."
            className="min-w-64 flex-1 text-xs"
          />
          <Button size="sm" type="submit" disabled={!taskInput.trim() || isGenerating}>
            <Sparkles className="h-3.5 w-3.5" />
            {isGenerating ? 'Routing...' : 'Generate Task Bundle'}
          </Button>
        </form>

        {bundle ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="secondary">~{bundle.estimatedTokens} tokens</Badge>
              <Badge variant="outline">Flows: {bundle.matchedFlows.length}</Badge>
              <Badge variant="outline">Files: {bundle.impactFiles.length}</Badge>
              <Badge variant="outline">Signatures: {bundle.keySignatures.length}</Badge>
              <Badge variant="outline">DB Tables: {bundle.dbImpactTables.length}</Badge>
              {bundle.nextMigrationSequence ? (
                <Badge className="border-indigo-700/60 bg-indigo-950/60 text-indigo-300">
                  Next Migration: {bundle.nextMigrationSequence}
                </Badge>
              ) : null}
            </div>

            <CodePreviewPanel
              title="App 2 Task Context Bundle JSON"
              content={JSON.stringify(bundle, null, 2)}
              maxHeightClassName="max-h-80"
            />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

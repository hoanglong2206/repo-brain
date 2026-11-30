import { useState } from 'react';
import { ChevronDown, ChevronRight, Search, SlidersHorizontal } from 'lucide-react';
import { StatusBanner } from '@/component/shared';
import { Badge, Button, Card, CardContent, Input, Textarea } from '@/component/ui';

export interface ImpactQueryFormCardProps {
  queryText: string;
  entryFilesText: string;
  depth: number;
  maxTokens: number;
  isSimulating: boolean;
  errorMessage: string | null;
  onQueryTextChange: (value: string) => void;
  onEntryFilesChange: (value: string) => void;
  onDepthChange: (value: number) => void;
  onMaxTokensChange: (value: number) => void;
  onSimulate: () => void;
}

export function ImpactQueryFormCard({
  queryText,
  entryFilesText,
  depth,
  maxTokens,
  isSimulating,
  errorMessage,
  onQueryTextChange,
  onEntryFilesChange,
  onDepthChange,
  onMaxTokensChange,
  onSimulate,
}: ImpactQueryFormCardProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);

  return (
    <Card className="py-5">
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-medium text-foreground">
              Task or Query Description
            </label>
            <span className="text-[11px] text-muted-foreground">
              Press <kbd className="rounded border border-border px-1 py-0.5 text-[10px]">Ctrl+Enter</kbd> to trace
            </span>
          </div>
          <Textarea
            rows={3}
            placeholder="Describe a task or query (e.g. Add validation to consent workflow approval endpoint and update audit table, or RunFullScanUseCase)"
            value={queryText}
            onChange={(e) => onQueryTextChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && queryText.trim() && !isSimulating) {
                e.preventDefault();
                onSimulate();
              }
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button disabled={!queryText.trim() || isSimulating} onClick={onSimulate}>
            <Search className="h-4 w-4" />
            {isSimulating ? 'Tracing Impact...' : 'Simulate Impact Trace'}
          </Button>

          <button
            type="button"
            onClick={() => setShowAdvanced((prev) => !prev)}
            className="flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs text-muted-foreground transition hover:bg-accent hover:text-foreground"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Advanced Parameters</span>
            <Badge variant="outline" className="text-[10px]">
              depth={depth} • {maxTokens} tok
            </Badge>
            {showAdvanced ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {showAdvanced ? (
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-background/50 p-3 md:grid-cols-12">
            <div className="md:col-span-6">
              <label className="text-xs font-medium text-foreground">
                Override Entry Files (optional, comma-separated)
              </label>
              <Input
                className="mt-1"
                placeholder="src/orders/order-controller.ts, src/orders/order-service.ts"
                value={entryFilesText}
                onChange={(e) => onEntryFilesChange(e.target.value)}
              />
            </div>
            <div className="md:col-span-3">
              <label className="text-xs font-medium text-foreground">BFS Depth (1-5)</label>
              <Input
                className="mt-1"
                type="number"
                min={1}
                max={5}
                value={depth}
                onChange={(e) => onDepthChange(Number(e.target.value) || 2)}
              />
            </div>
            <div className="md:col-span-3">
              <label className="text-xs font-medium text-foreground">Max Tokens Budget</label>
              <Input
                className="mt-1"
                type="number"
                min={200}
                max={50000}
                step={200}
                value={maxTokens}
                onChange={(e) => onMaxTokensChange(Number(e.target.value) || 6000)}
              />
            </div>
          </div>
        ) : null}

        {errorMessage ? <StatusBanner tone="danger">{errorMessage}</StatusBanner> : null}
      </CardContent>
    </Card>
  );
}

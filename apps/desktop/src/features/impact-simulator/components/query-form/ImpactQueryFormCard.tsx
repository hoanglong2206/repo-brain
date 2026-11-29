import { Search } from 'lucide-react';
import { StatusBanner } from '@/component/shared';
import { Button, Card, CardContent, Input, Textarea } from '@/component/ui';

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
  return (
    <Card className="py-5">
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <label className="text-xs font-medium text-foreground">
            Task / Query Description (FTS5 + Semantic Seeds)
          </label>
          <Textarea
            rows={2}
            placeholder="e.g. RunFullScanUseCase or SqliteGraphRepository traverseSubgraphBfs"
            value={queryText}
            onChange={(e) => onQueryTextChange(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-6">
            <label className="text-xs font-medium text-foreground">
              Entry Files (optional, comma-separated)
            </label>
            <Input
              className="mt-1"
              placeholder="packages/core-domain/src/use-cases/query-impact-subgraph.ts"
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

        <Button disabled={!queryText.trim() || isSimulating} onClick={onSimulate}>
          <Search className="h-4 w-4" />
          {isSimulating ? 'Simulating...' : 'Simulate MCP Query'}
        </Button>

        {errorMessage ? <StatusBanner tone="danger">{errorMessage}</StatusBanner> : null}
      </CardContent>
    </Card>
  );
}

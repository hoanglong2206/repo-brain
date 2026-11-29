import { AlertTriangle, Cpu, GitBranch } from 'lucide-react';
import type { QueryImpactSubgraphOutput } from '@repo-brain/contracts';
import { MetricCard } from '@/component/shared';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';

export interface ImpactResultsPanelProps {
  data: QueryImpactSubgraphOutput;
}

export function ImpactResultsPanel({ data }: ImpactResultsPanelProps) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <MetricCard
          label="Token Budget Used"
          value={
            <span className="flex items-center gap-2 text-indigo-400">
              <Cpu className="h-4 w-4" />
              {data.estimatedTokens} / {data.maxTokens}
            </span>
          }
          footer={
            data.truncated ? (
              <Badge variant="outline" className="border-amber-700 text-amber-300">
                Truncated by Budget Guard
              </Badge>
            ) : null
          }
        />
        <MetricCard label="Impacted Files" value={data.files.length} />
        <MetricCard
          label="Symbols & Edges"
          value={`${data.symbols.length} / ${data.edges.length}`}
          valueClassName="text-emerald-400"
        />
        <MetricCard
          label="Excluded Legacy Files"
          value={data.excludedLegacyFilesCount}
          valueClassName="text-amber-400"
        />
      </div>

      {data.hotspotWarnings.length > 0 ? (
        <Card className="border-amber-800/70 bg-amber-950/20 py-4 gap-2">
          <CardHeader className="pb-1">
            <CardTitle className="flex items-center gap-2 text-sm text-amber-300">
              <AlertTriangle className="h-4 w-4" />
              Hotspot Warnings
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {data.hotspotWarnings.map((w) => (
              <div key={w.filePath} className="text-xs text-amber-200">
                <span className="font-mono">{w.filePath}</span> — {w.reason}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {data.coChangeSuggestions.length > 0 ? (
        <Card className="py-4 gap-2">
          <CardHeader className="pb-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              <GitBranch className="h-4 w-4 text-indigo-400" />
              Co-Change Coupling (&gt; 0.6)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {data.coChangeSuggestions.map((c) => (
              <div
                key={`${c.sourceFile}-${c.coupledFile}`}
                className="font-mono text-xs text-foreground"
              >
                {c.sourceFile} ↔ {c.coupledFile} (confidence: {c.confidenceScore})
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card className="py-4 gap-2">
        <CardHeader className="pb-1">
          <CardTitle className="text-sm">Retained Symbols ({data.symbols.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="max-h-72 divide-y divide-border overflow-y-auto">
            {data.symbols.map((sym) => (
              <div key={sym.id} className="py-2 text-xs">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{sym.kind}</Badge>
                  <span className="font-semibold text-foreground">{sym.name}</span>
                  <span className="font-mono text-muted-foreground">{sym.filePath}</span>
                </div>
                <div className="mt-1 font-mono text-muted-foreground">{sym.signature}</div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

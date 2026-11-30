import { useMemo } from 'react';
import { Background, Controls, MiniMap, ReactFlow } from '@xyflow/react';
import { AlertTriangle, ArrowRight, Cpu, Database, FileCode2, GitBranch, Workflow } from 'lucide-react';
import type { QueryImpactSubgraphOutput } from '@repo-brain/contracts';
import { CodePreviewPanel, GraphNodeCard, MetricCard } from '@/component/shared';
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/component/ui';
import { buildImpactSubgraphLayout } from '../../services/impact-simulator.service';

const IMPACT_NODE_TYPES = {
  graphNode: GraphNodeCard,
};

export interface ImpactResultsPanelProps {
  data: QueryImpactSubgraphOutput;
}

export function ImpactResultsPanel({ data }: ImpactResultsPanelProps) {
  const subgraph = useMemo(() => buildImpactSubgraphLayout(data), [data]);
  const rawJson = useMemo(() => JSON.stringify(data, null, 2), [data]);
  const matchedKeywords = data.matchedKeywords ?? [];
  const matchedFlows = data.matchedFlows ?? [];

  return (
    <Tabs defaultValue="overview" className="space-y-4">
      <TabsList>
        <TabsTrigger value="overview">Overview &amp; Trace</TabsTrigger>
        <TabsTrigger value="subgraph">Subgraph Visual ({subgraph.nodes.length})</TabsTrigger>
        <TabsTrigger value="raw">MCP Raw Payload</TabsTrigger>
      </TabsList>

      <TabsContent value="overview" className="space-y-4">
        <Card className="py-4 gap-3">
          <CardHeader className="pb-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Workflow className="h-4 w-4 text-indigo-400" />
              Task Impact Trace Pipeline
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="border-indigo-700 text-indigo-300">
                1. Seeds ({data.seedSymbolIds.length})
              </Badge>
              <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
              <Badge variant="outline" className="border-sky-700 text-sky-300">
                2. Impacted Files ({data.files.length})
              </Badge>
              <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
              <Badge variant="outline" className="border-emerald-700 text-emerald-300">
                3. Symbols ({data.symbols.length}) &amp; DB ({data.dbEntities.length})
              </Badge>
              <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
              <Badge variant="outline" className="border-amber-700 text-amber-300">
                4. Co-Change ({data.coChangeSuggestions.length}) &amp; Hotspots ({data.hotspotWarnings.length})
              </Badge>
            </div>

            {matchedKeywords.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-muted-foreground">Extracted Keywords:</span>
                {matchedKeywords.map((kw) => (
                  <Badge key={kw} variant="secondary" className="font-mono text-[11px]">
                    {kw}
                  </Badge>
                ))}
              </div>
            ) : null}

            {matchedFlows.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-muted-foreground">Matched Flows:</span>
                {matchedFlows.map((flow) => (
                  <Badge
                    key={flow.id}
                    variant="outline"
                    className="border-indigo-600/60 bg-indigo-950/40 text-indigo-200"
                  >
                    {flow.name} ({flow.domain})
                  </Badge>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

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

        {data.dbEntities.length > 0 ? (
          <Card className="py-4 gap-2">
            <CardHeader className="pb-1">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Database className="h-4 w-4 text-emerald-400" />
                Impacted DB Entities ({data.dbEntities.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {data.dbEntities.map((entity) => (
                <div
                  key={`${entity.schemaName}.${entity.tableName}`}
                  className="rounded border border-border bg-background/60 px-3 py-2 text-xs"
                >
                  <div className="font-mono font-semibold text-emerald-300">
                    {entity.schemaName}.{entity.tableName}
                  </div>
                  <div className="mt-1 text-muted-foreground">
                    Columns: {entity.columns.map((c) => c.name).join(', ') || '—'}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}

        <Card className="py-4 gap-2">
          <CardHeader className="pb-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              <FileCode2 className="h-4 w-4 text-sky-400" />
              Impacted Files ({data.files.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">
            {data.files.map((filePath) => (
              <Badge key={filePath} variant="outline" className="font-mono text-[11px]">
                {filePath}
              </Badge>
            ))}
            {data.files.length === 0 ? (
              <span className="text-xs text-muted-foreground">
                No files matched this task description.
              </span>
            ) : null}
          </CardContent>
        </Card>

        <Card className="py-4 gap-2">
          <CardHeader className="pb-1">
            <CardTitle className="text-sm">Retained Symbols ({data.symbols.length})</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="max-h-72 divide-y divide-border overflow-y-auto">
              {data.symbols.map((sym) => (
                <div key={sym.id} className="py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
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
      </TabsContent>

      <TabsContent value="subgraph" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge className="border border-indigo-500 bg-indigo-950 text-indigo-200">
            Seed ({subgraph.roleCounts.seed})
          </Badge>
          <Badge variant="secondary">Traversed ({subgraph.roleCounts.traversed})</Badge>
          <Badge className="border border-sky-500 bg-sky-950 text-sky-200">
            Co-Change ({subgraph.roleCounts.coChange})
          </Badge>
          <Badge className="border border-amber-500 bg-amber-950 text-amber-200">
            Hotspot ({subgraph.roleCounts.hotspot})
          </Badge>
          <Badge className="border border-emerald-500 bg-emerald-950 text-emerald-200">
            DB ({subgraph.roleCounts.db})
          </Badge>
        </div>

        <Card className="h-[500px] overflow-hidden p-0">
          {subgraph.nodes.length > 0 ? (
            <ReactFlow
              nodes={subgraph.nodes}
              edges={subgraph.edges}
              nodeTypes={IMPACT_NODE_TYPES}
              fitView
              fitViewOptions={{ padding: 0.25 }}
            >
              <Background color="#1e293b" gap={18} />
              <Controls />
              <MiniMap nodeColor="#4f46e5" maskColor="rgba(2,6,23,0.78)" />
            </ReactFlow>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              No subgraph nodes matched this query.
            </div>
          )}
        </Card>
      </TabsContent>

      <TabsContent value="raw">
        <CodePreviewPanel
          title="MCP query_impact_subgraph JSON Payload"
          content={rawJson}
          maxHeightClassName="max-h-[480px]"
        />
      </TabsContent>
    </Tabs>
  );
}

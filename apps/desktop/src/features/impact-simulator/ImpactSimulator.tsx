import { EmptyProjectState, PageHeader } from '@/component/shared';
import { ImpactResultsPanel } from './components/impact-results/ImpactResultsPanel';
import { ImpactQueryFormCard } from './components/query-form/ImpactQueryFormCard';
import { useImpactSimulator } from './hooks/use-impact-simulator';

export function ImpactSimulator() {
  const {
    activeProjectId,
    queryText,
    entryFilesText,
    depth,
    maxTokens,
    setQueryText,
    setEntryFilesText,
    setDepth,
    setMaxTokens,
    simulateMutation,
  } = useImpactSimulator();

  if (!activeProjectId) {
    return <EmptyProjectState />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Impact Subgraph"
        highlight="Simulator"
        description="Preview the exact context App 2 receives via MCP query_impact_subgraph with Token Budget Guard."
      />

      <ImpactQueryFormCard
        queryText={queryText}
        entryFilesText={entryFilesText}
        depth={depth}
        maxTokens={maxTokens}
        isSimulating={simulateMutation.isPending}
        errorMessage={simulateMutation.isError ? simulateMutation.error.message : null}
        onQueryTextChange={setQueryText}
        onEntryFilesChange={setEntryFilesText}
        onDepthChange={setDepth}
        onMaxTokensChange={setMaxTokens}
        onSimulate={() => simulateMutation.mutate()}
      />

      {simulateMutation.data ? <ImpactResultsPanel data={simulateMutation.data} /> : null}
    </div>
  );
}

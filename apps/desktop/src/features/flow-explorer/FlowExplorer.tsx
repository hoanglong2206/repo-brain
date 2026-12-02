import { EmptyProjectState, PageHeader } from '@/component/shared';
import { Badge } from '@/component/ui';
import { FlowCanvas } from './components/flow-canvas/FlowCanvas';
import { FlowSidebar } from './components/flow-sidebar/FlowSidebar';
import { NodeInspectorCard } from './components/node-inspector/NodeInspectorCard';
import { useFlowExplorer } from './hooks/use-flow-explorer';

export function FlowExplorer() {
  const {
    activeProjectId,
    flows,
    activeFlow,
    graph,
    inspectedNode,
    inspectedSymbols,
    isLoadingSymbols,
    clearInspectedNode,
    inspectGraphNode,
    selectFlow,
  } = useFlowExplorer();

  if (!activeProjectId) {
    return <EmptyProjectState />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Business"
        highlight="Flows"
        description="End-to-end execution paths automatically traced from API Endpoint / UI Screen through Controller, Service, Persistence, and Database."
        actions={
          activeFlow ? (
            <Badge variant="outline" className="text-xs">
              {activeFlow.pathNodes.length} step(s) · Domain: {activeFlow.domain}
            </Badge>
          ) : null
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <FlowSidebar
          flows={flows}
          activeFlowId={activeFlow?.id}
          onSelectFlow={selectFlow}
        />

        <div className="space-y-4 lg:col-span-8">
          <FlowCanvas graph={graph} viewMode="flow" onNodeClick={inspectGraphNode} />

          <NodeInspectorCard
            inspectedNode={inspectedNode}
            symbols={inspectedSymbols}
            isLoadingSymbols={isLoadingSymbols}
            onClose={clearInspectedNode}
          />
        </div>
      </div>
    </div>
  );
}

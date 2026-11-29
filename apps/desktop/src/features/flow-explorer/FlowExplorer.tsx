import { CheckCircle, GitFork, Workflow } from 'lucide-react';
import { EmptyProjectState, PageHeader } from '@/component/shared';
import { Button } from '@/component/ui';
import { FlowCanvas } from './components/flow-canvas/FlowCanvas';
import { FlowEditorCard } from './components/flow-editor/FlowEditorCard';
import { FlowSidebar } from './components/flow-sidebar/FlowSidebar';
import { NodeInspectorCard } from './components/node-inspector/NodeInspectorCard';
import { useFlowExplorer } from './hooks/use-flow-explorer';

export function FlowExplorer() {
  const {
    activeProjectId,
    flows,
    dbEntities,
    activeFlow,
    viewMode,
    setViewMode,
    graph,
    inspectedNode,
    inspectedSymbols,
    isLoadingSymbols,
    clearInspectedNode,
    inspectGraphNode,
    inspectDbEntity,
    selectFlow,
    toggleVerified,
    saveFlowEdits,
    isSavingFlow,
  } = useFlowExplorer();

  if (!activeProjectId) {
    return <EmptyProjectState />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Business Flow &"
        highlight="DB Explorer"
        description="Inspect and verify synthesized end-to-end flows (UI / Route -> Service -> Persistence -> DB)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={viewMode === 'flow' ? 'default' : 'outline'}
              onClick={() => setViewMode('flow')}
            >
              <Workflow className="h-3.5 w-3.5" />
              Business Flow
            </Button>
            <Button
              size="sm"
              variant={viewMode === 'module-graph' ? 'default' : 'outline'}
              onClick={() => setViewMode('module-graph')}
            >
              <GitFork className="h-3.5 w-3.5" />
              Module Graph
            </Button>
            {activeFlow ? (
              <Button
                variant={activeFlow.verified ? 'secondary' : 'default'}
                className={
                  activeFlow.verified ? 'bg-emerald-600 text-white hover:bg-emerald-500' : undefined
                }
                onClick={() => toggleVerified(activeFlow.id, !activeFlow.verified)}
              >
                <CheckCircle className="h-4 w-4" />
                {activeFlow.verified ? 'Verified Flow' : 'Mark Verified'}
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <FlowSidebar
          flows={flows}
          dbEntities={dbEntities}
          activeFlowId={activeFlow?.id}
          onSelectFlow={selectFlow}
          onInspectDbEntity={inspectDbEntity}
        />

        <div className="space-y-4 lg:col-span-8">
          <FlowCanvas graph={graph} viewMode={viewMode} onNodeClick={inspectGraphNode} />

          <NodeInspectorCard
            inspectedNode={inspectedNode}
            symbols={inspectedSymbols}
            isLoadingSymbols={isLoadingSymbols}
            onClose={clearInspectedNode}
          />

          {viewMode === 'flow' && activeFlow ? (
            <FlowEditorCard
              key={activeFlow.id}
              flow={activeFlow}
              isSaving={isSavingFlow}
              onSave={saveFlowEdits}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

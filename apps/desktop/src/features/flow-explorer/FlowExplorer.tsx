import { CheckCircle } from 'lucide-react';
import { EmptyProjectState, PageHeader } from '@/component/shared';
import { Button } from '@/component/ui';
import { FlowCanvas } from './components/flow-canvas/FlowCanvas';
import { FlowSidebar } from './components/flow-sidebar/FlowSidebar';
import { useFlowExplorer } from './hooks/use-flow-explorer';

export function FlowExplorer() {
  const {
    activeProjectId,
    flows,
    dbEntities,
    activeFlow,
    graph,
    selectFlow,
    toggleVerified,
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
          activeFlow ? (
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
          ) : null
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <FlowSidebar
          flows={flows}
          dbEntities={dbEntities}
          activeFlowId={activeFlow?.id}
          onSelectFlow={selectFlow}
        />
        <FlowCanvas graph={graph} />
      </div>
    </div>
  );
}

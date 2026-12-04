import { useState } from 'react';
import type { Node } from '@xyflow/react';
import { Background, Controls, MiniMap, Panel, ReactFlow } from '@xyflow/react';
import { Hand, Lock, MousePointer2 } from 'lucide-react';
import { GraphNodeCard } from '@/component/shared';
import { Button, Card, Tooltip, TooltipContent, TooltipTrigger } from '@/component/ui';
import type { FlowGraphLayout, FlowViewMode } from '../../types';

type CanvasInteractionMode = 'hand' | 'select';

const FLOW_NODE_TYPES = {
  graphNode: GraphNodeCard,
};

export interface FlowCanvasProps {
  graph: FlowGraphLayout;
  viewMode: FlowViewMode;
  onNodeClick: (node: Node) => void;
}

export function FlowCanvas({ graph, viewMode, onNodeClick }: FlowCanvasProps) {
  const [interactionMode, setInteractionMode] = useState<CanvasInteractionMode>('hand');
  const flowKey = graph.nodes.map((n) => `${n.id}:${String(n.data?.['label'] ?? '')}`).join('|');

  return (
    <Card className="relative h-[540px] overflow-hidden p-0">
      {graph.nodes.length > 0 ? (
        <ReactFlow
          key={flowKey}
          nodes={graph.nodes}
          edges={graph.edges}
          nodeTypes={FLOW_NODE_TYPES}
          fitView
          fitViewOptions={{ padding: 0.25 }}
          nodesDraggable={false}
          nodesConnectable={false}
          edgesFocusable={false}
          edgesReconnectable={false}
          elementsSelectable
          deleteKeyCode={null}
          panOnDrag={interactionMode === 'hand' ? true : [1, 2]}
          selectionOnDrag={interactionMode === 'select'}
          onNodeClick={(_event, node) => onNodeClick(node)}
        >
          <Panel
            position="top-left"
            className="flex items-center gap-1 rounded-lg border border-border bg-card/95 p-1 shadow-md backdrop-blur"
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant={interactionMode === 'hand' ? 'default' : 'ghost'}
                  aria-pressed={interactionMode === 'hand'}
                  onClick={() => setInteractionMode('hand')}
                  className="gap-1.5"
                >
                  <Hand className="h-3.5 w-3.5" />
                  Hand
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Pan canvas view (read-only)</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant={interactionMode === 'select' ? 'default' : 'ghost'}
                  aria-pressed={interactionMode === 'select'}
                  onClick={() => setInteractionMode('select')}
                  className="gap-1.5"
                >
                  <MousePointer2 className="h-3.5 w-3.5" />
                  Select
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Select nodes to inspect (read-only)</TooltipContent>
            </Tooltip>

            <span className="mx-1 h-4 w-px bg-border" />
            <span className="flex items-center gap-1 px-1.5 text-[10px] font-medium text-muted-foreground">
              <Lock className="h-3 w-3" />
              View only
            </span>
          </Panel>
          <Background color="#1e293b" gap={18} />
          <Controls showInteractive={false} />
          <MiniMap nodeColor="#4f46e5" maskColor="rgba(2,6,23,0.78)" />
        </ReactFlow>
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          {viewMode === 'flow'
            ? 'No flow nodes available to visualize yet.'
            : 'No module or database edges extracted yet.'}
        </div>
      )}
    </Card>
  );
}

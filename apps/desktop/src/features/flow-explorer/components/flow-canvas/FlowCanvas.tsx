import type { Node } from '@xyflow/react';
import { Background, Controls, MiniMap, ReactFlow } from '@xyflow/react';
import { GraphNodeCard } from '@/component/shared';
import { Card } from '@/component/ui';
import type { FlowGraphLayout, FlowViewMode } from '../../types';

const FLOW_NODE_TYPES = {
  graphNode: GraphNodeCard,
};

export interface FlowCanvasProps {
  graph: FlowGraphLayout;
  viewMode: FlowViewMode;
  onNodeClick: (node: Node) => void;
}

export function FlowCanvas({ graph, viewMode, onNodeClick }: FlowCanvasProps) {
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
          onNodeClick={(_event, node) => onNodeClick(node)}
        >
          <Background color="#1e293b" gap={18} />
          <Controls />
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

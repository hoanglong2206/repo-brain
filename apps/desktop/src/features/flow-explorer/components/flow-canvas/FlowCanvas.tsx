import type { Node } from '@xyflow/react';
import { Background, Controls, MiniMap, ReactFlow } from '@xyflow/react';
import { Card } from '@/component/ui';
import type { FlowGraphLayout, FlowViewMode } from '../../types';

export interface FlowCanvasProps {
  graph: FlowGraphLayout;
  viewMode: FlowViewMode;
  onNodeClick: (node: Node) => void;
}

export function FlowCanvas({ graph, viewMode, onNodeClick }: FlowCanvasProps) {
  return (
    <Card className="relative h-[460px] overflow-hidden p-0">
      {graph.nodes.length > 0 ? (
        <ReactFlow
          nodes={graph.nodes}
          edges={graph.edges}
          fitView
          onNodeClick={(_event, node) => onNodeClick(node)}
        >
          <Background color="#1e293b" gap={18} />
          <Controls />
          <MiniMap nodeColor="#4f46e5" maskColor="rgba(2,6,23,0.75)" />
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

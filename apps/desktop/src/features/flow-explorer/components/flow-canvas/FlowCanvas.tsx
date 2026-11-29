import { Background, Controls, MiniMap, ReactFlow } from '@xyflow/react';
import { Card } from '@/component/ui';
import type { FlowGraphLayout } from '../../types';

export interface FlowCanvasProps {
  graph: FlowGraphLayout;
}

export function FlowCanvas({ graph }: FlowCanvasProps) {
  return (
    <Card className="h-[540px] overflow-hidden p-0 lg:col-span-8">
      {graph.nodes.length > 0 ? (
        <ReactFlow nodes={graph.nodes} edges={graph.edges} fitView>
          <Background color="#1e293b" gap={18} />
          <Controls />
          <MiniMap nodeColor="#4f46e5" maskColor="rgba(2,6,23,0.75)" />
        </ReactFlow>
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          No flow nodes available to visualize yet.
        </div>
      )}
    </Card>
  );
}

import type { Edge, Node } from '@xyflow/react';
import dagre from 'dagre';
import type { BusinessFlowDto } from '@repo-brain/contracts';
import { API_ENDPOINTS } from '@/constant';
import { daemonAxios } from '@/lib/axios';
import type { FlowGraphLayout, ProjectFlowsResponse } from '../types';

export const flowExplorerService = {
  async getFlows(projectId: string): Promise<ProjectFlowsResponse> {
    const { data } = await daemonAxios.get<ProjectFlowsResponse>(
      API_ENDPOINTS.projectFlows(projectId),
    );
    return data;
  },

  async updateFlow(
    projectId: string,
    flowId: string,
    patch: { summary?: string; verified?: boolean },
  ): Promise<{ flow: BusinessFlowDto }> {
    const { data } = await daemonAxios.patch<{ flow: BusinessFlowDto }>(
      API_ENDPOINTS.projectFlowById(projectId, flowId),
      patch,
    );
    return data;
  },

  buildDagreLayout(flow: BusinessFlowDto | undefined): FlowGraphLayout {
    if (!flow || flow.pathNodes.length === 0) {
      return { nodes: [], edges: [] };
    }

    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({ rankdir: 'LR', nodesep: 40, ranksep: 90 });

    const rawNodes: Node[] = flow.pathNodes.map((path, idx) => {
      const id = `node_${idx}`;
      g.setNode(id, { width: 220, height: 60 });
      return {
        id,
        position: { x: 0, y: 0 },
        data: { label: path },
        style: {
          background: '#0f172a',
          color: '#e2e8f0',
          border: idx === 0 ? '1px solid #6366f1' : '1px solid #334155',
          borderRadius: 10,
          fontSize: 12,
          padding: 10,
          width: 220,
        },
      };
    });

    const rawEdges: Edge[] = [];
    for (let i = 0; i < flow.pathNodes.length - 1; i++) {
      const source = `node_${i}`;
      const target = `node_${i + 1}`;
      g.setEdge(source, target);
      rawEdges.push({
        id: `edge_${i}`,
        source,
        target,
        animated: true,
        style: { stroke: '#818cf8' },
      });
    }

    dagre.layout(g);

    const nodes = rawNodes.map((node) => {
      const pos = g.node(node.id);
      return {
        ...node,
        position: { x: pos.x - 110, y: pos.y - 30 },
      };
    });

    return { nodes, edges: rawEdges };
  },
};

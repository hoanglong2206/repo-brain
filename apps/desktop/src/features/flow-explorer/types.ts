import type { Edge, Node } from '@xyflow/react';
import type { BusinessFlowDto, CodeEdgeDto, DbEntityDto } from '@repo-brain/contracts';

export interface ProjectFlowsResponse {
  flows: BusinessFlowDto[];
  edges: CodeEdgeDto[];
  dbEntities: DbEntityDto[];
}

export interface FlowGraphLayout {
  nodes: Node[];
  edges: Edge[];
}

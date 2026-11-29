import type { Edge, Node } from '@xyflow/react';
import type {
  BusinessFlowDto,
  CodeEdgeDto,
  DbEntityDto,
  SymbolNodeDto,
} from '@repo-brain/contracts';

export type FlowViewMode = 'flow' | 'module-graph';

export interface ProjectFlowsResponse {
  flows: BusinessFlowDto[];
  edges: CodeEdgeDto[];
  dbEntities: DbEntityDto[];
}

export interface ProjectSymbolsResponse {
  symbols: SymbolNodeDto[];
}

export interface FlowGraphLayout {
  nodes: Node[];
  edges: Edge[];
}

export interface InspectedNodeInfo {
  id: string;
  label: string;
  kind: 'file' | 'db' | 'other';
  filePath?: string;
  dbEntity?: DbEntityDto;
}

export interface UpdateFlowPayload {
  name?: string;
  domain?: string;
  summary?: string;
  pathNodes?: string[];
  verified?: boolean;
}

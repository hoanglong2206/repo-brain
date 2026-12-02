import { useMemo, useState } from 'react';
import type { Node } from '@xyflow/react';
import { useQuery } from '@tanstack/react-query';
import { useProjects } from '@/hooks';
import { queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';
import { flowExplorerService } from '../services/flow-explorer.service';
import type { InspectedNodeInfo } from '../types';

export function useFlowExplorer() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const { activeProjectId } = useProjects();
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [inspectedNode, setInspectedNode] = useState<InspectedNodeInfo | null>(null);

  const flowsQuery = useQuery({
    queryKey: queryKeys.flows(daemonUrl, activeProjectId),
    queryFn: () => flowExplorerService.getFlows(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const inspectedSymbolsQuery = useQuery({
    queryKey: queryKeys.fileSymbols(daemonUrl, activeProjectId, inspectedNode?.filePath ?? ''),
    queryFn: () => flowExplorerService.getFileSymbols(activeProjectId!, inspectedNode!.filePath!),
    enabled: Boolean(activeProjectId && inspectedNode?.kind === 'file' && inspectedNode.filePath),
  });

  const flows = flowsQuery.data?.flows ?? [];
  const dbEntities = useMemo(
    () => flowsQuery.data?.dbEntities ?? [],
    [flowsQuery.data?.dbEntities],
  );
  const activeFlow = flows.find((f) => f.id === selectedFlowId) ?? flows[0];

  const graph = useMemo(() => flowExplorerService.buildDagreLayout(activeFlow), [activeFlow]);

  const inspectGraphNode = (node: Node) => {
    const label = typeof node.data?.['label'] === 'string' ? node.data['label'] : node.id;
    setInspectedNode(flowExplorerService.resolveInspectedNode(node.id, label, dbEntities));
  };

  return {
    activeProjectId,
    flows,
    dbEntities,
    activeFlow,
    graph,
    inspectedNode,
    inspectedSymbols: inspectedSymbolsQuery.data?.symbols ?? [],
    isLoadingSymbols: inspectedSymbolsQuery.isLoading,
    clearInspectedNode: () => setInspectedNode(null),
    inspectGraphNode,
    selectFlow: (flowId: string) => {
      setSelectedFlowId(flowId);
      setInspectedNode(null);
    },
  };
}

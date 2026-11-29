import { useMemo, useState } from 'react';
import type { Node } from '@xyflow/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { DbEntityDto } from '@repo-brain/contracts';
import { useProjects } from '@/hooks';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';
import { flowExplorerService } from '../services/flow-explorer.service';
import type { FlowViewMode, InspectedNodeInfo, UpdateFlowPayload } from '../types';

export function useFlowExplorer() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const { activeProjectId } = useProjects();
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<FlowViewMode>('flow');
  const [inspectedNode, setInspectedNode] = useState<InspectedNodeInfo | null>(null);

  const flowsQuery = useQuery({
    queryKey: queryKeys.flows(daemonUrl, activeProjectId),
    queryFn: () => flowExplorerService.getFlows(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const updateFlowMutation = useMutation({
    mutationFn: ({ flowId, patch }: { flowId: string; patch: UpdateFlowPayload }) =>
      flowExplorerService.updateFlow(activeProjectId!, flowId, patch),
    onSuccess: () => {
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.flows(daemonUrl, activeProjectId),
      });
    },
  });

  const inspectedSymbolsQuery = useQuery({
    queryKey: queryKeys.fileSymbols(daemonUrl, activeProjectId, inspectedNode?.filePath ?? ''),
    queryFn: () => flowExplorerService.getFileSymbols(activeProjectId!, inspectedNode!.filePath!),
    enabled: Boolean(activeProjectId && inspectedNode?.kind === 'file' && inspectedNode.filePath),
  });

  const flows = flowsQuery.data?.flows ?? [];
  const edges = useMemo(() => flowsQuery.data?.edges ?? [], [flowsQuery.data?.edges]);
  const dbEntities = useMemo(
    () => flowsQuery.data?.dbEntities ?? [],
    [flowsQuery.data?.dbEntities],
  );
  const activeFlow = flows.find((f) => f.id === selectedFlowId) ?? flows[0];

  const flowGraph = useMemo(() => flowExplorerService.buildDagreLayout(activeFlow), [activeFlow]);

  const moduleGraph = useMemo(
    () => flowExplorerService.buildModuleGraphLayout(edges, dbEntities),
    [edges, dbEntities],
  );

  const activeGraph = viewMode === 'flow' ? flowGraph : moduleGraph;

  const inspectGraphNode = (node: Node) => {
    const label = typeof node.data?.['label'] === 'string' ? node.data['label'] : node.id;
    setInspectedNode(flowExplorerService.resolveInspectedNode(node.id, label, dbEntities));
  };

  const inspectDbEntity = (entity: DbEntityDto) => {
    setInspectedNode({
      id: `db::${entity.tableName}`,
      label: `${entity.schemaName}.${entity.tableName}`,
      kind: 'db',
      dbEntity: entity,
    });
  };

  return {
    activeProjectId,
    flows,
    dbEntities,
    activeFlow,
    viewMode,
    setViewMode,
    graph: activeGraph,
    inspectedNode,
    inspectedSymbols: inspectedSymbolsQuery.data?.symbols ?? [],
    isLoadingSymbols: inspectedSymbolsQuery.isLoading,
    clearInspectedNode: () => setInspectedNode(null),
    inspectGraphNode,
    inspectDbEntity,
    selectFlow: (flowId: string) => {
      setSelectedFlowId(flowId);
      setViewMode('flow');
      setInspectedNode(null);
    },
    toggleVerified: (flowId: string, verified: boolean) =>
      updateFlowMutation.mutate({ flowId, patch: { verified } }),
    saveFlowEdits: (flowId: string, patch: UpdateFlowPayload) =>
      updateFlowMutation.mutate({ flowId, patch }),
    isSavingFlow: updateFlowMutation.isPending,
  };
}

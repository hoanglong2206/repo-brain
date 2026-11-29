import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useProjects } from '@/hooks';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';
import { flowExplorerService } from '../services/flow-explorer.service';

export function useFlowExplorer() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const { activeProjectId } = useProjects();
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);

  const flowsQuery = useQuery({
    queryKey: queryKeys.flows(daemonUrl, activeProjectId),
    queryFn: () => flowExplorerService.getFlows(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const verifyMutation = useMutation({
    mutationFn: ({ flowId, verified }: { flowId: string; verified: boolean }) =>
      flowExplorerService.updateFlow(activeProjectId!, flowId, { verified }),
    onSuccess: () => {
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.flows(daemonUrl, activeProjectId),
      });
    },
  });

  const flows = flowsQuery.data?.flows ?? [];
  const dbEntities = flowsQuery.data?.dbEntities ?? [];
  const activeFlow = flows.find((f) => f.id === selectedFlowId) ?? flows[0];
  const graph = useMemo(() => flowExplorerService.buildDagreLayout(activeFlow), [activeFlow]);

  return {
    activeProjectId,
    flows,
    dbEntities,
    activeFlow,
    graph,
    selectFlow: setSelectedFlowId,
    toggleVerified: (flowId: string, verified: boolean) =>
      verifyMutation.mutate({ flowId, verified }),
  };
}

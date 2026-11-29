import { useMutation } from '@tanstack/react-query';
import { useProjects } from '@/hooks';
import { impactSimulatorService } from '../services/impact-simulator.service';
import { useImpactSimulatorStore } from '../stores/impact-simulator.store';

export function useImpactSimulator() {
  const { activeProjectId } = useProjects();
  const {
    queryText,
    entryFilesText,
    depth,
    maxTokens,
    setQueryText,
    setEntryFilesText,
    setDepth,
    setMaxTokens,
  } = useImpactSimulatorStore();

  const simulateMutation = useMutation({
    mutationFn: () => {
      const entryFiles = entryFilesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return impactSimulatorService.simulateImpact(activeProjectId!, {
        query: queryText,
        entryFiles: entryFiles.length > 0 ? entryFiles : undefined,
        depth,
        maxTokens,
      });
    },
  });

  return {
    activeProjectId,
    queryText,
    entryFilesText,
    depth,
    maxTokens,
    setQueryText,
    setEntryFilesText,
    setDepth,
    setMaxTokens,
    simulateMutation,
  };
}

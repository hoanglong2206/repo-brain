import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { LlmMode } from '@repo-brain/contracts';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { toast, useDesktopStore } from '@/stores';
import { scanModalService } from '../services/scan-modal.service';

export type ScanModalPathStatus = 'idle' | 'validating' | 'valid' | 'invalid';

export function useScanModal() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const defaultLlmMode = useDesktopStore((state) => state.defaultLlmMode);
  const scanModalOpen = useDesktopStore((state) => state.scanModalOpen);
  const closeScanModal = useDesktopStore((state) => state.closeScanModal);
  const openProjectWorkspace = useDesktopStore((state) => state.openProjectWorkspace);
  const scanProgress = useDesktopStore((state) => state.scanProgress);
  const recordScanMetric = useDesktopStore((state) => state.recordScanMetric);

  const [projectRootInput, setProjectRootInput] = useState('');
  const [llmMode, setLlmMode] = useState<LlmMode>(defaultLlmMode);
  const [debouncedPath, setDebouncedPath] = useState('');

  useEffect(() => {
    if (!projectRootInput.trim()) return;
    const timer = setTimeout(() => {
      setDebouncedPath(projectRootInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [projectRootInput]);

  const activeDebouncedPath = projectRootInput.trim() ? debouncedPath : '';

  const validateQuery = useQuery({
    queryKey: queryKeys.validatePath(daemonUrl, activeDebouncedPath),
    queryFn: () => scanModalService.validatePath(activeDebouncedPath),
    enabled: scanModalOpen && Boolean(activeDebouncedPath),
    retry: false,
  });

  const isDebouncing =
    Boolean(projectRootInput.trim()) && projectRootInput.trim() !== activeDebouncedPath;
  const pathStatus: ScanModalPathStatus = !projectRootInput.trim()
    ? 'idle'
    : isDebouncing || validateQuery.isFetching
      ? 'validating'
      : validateQuery.isError
        ? 'invalid'
        : validateQuery.data?.valid
          ? 'valid'
          : 'invalid';

  const scanMutation = useMutation({
    mutationFn: () => {
      if (pathStatus !== 'valid') {
        throw new Error('Please enter a valid repository directory before scanning.');
      }
      return scanModalService.triggerScan({
        projectRoot: validateQuery.data?.resolvedPath || projectRootInput.trim(),
        llmMode,
      });
    },
    onSuccess: (data) => {
      if (data.scan?.durationMs !== undefined) {
        recordScanMetric({
          projectId: data.project.id,
          durationMs: data.scan.durationMs,
          filesCount: data.project.filesCount,
          symbolsCount: data.project.symbolsCount,
          flowsCount: data.project.flowsCount,
          completedAt: new Date().toISOString(),
        });
      }
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
      toast.success(
        `Scanned ${data.project.name}`,
        `${data.project.filesCount} files • ${data.project.symbolsCount} symbols • ${data.project.flowsCount} flows`,
      );
      closeScanModal();
      setProjectRootInput('');
      setDebouncedPath('');
      openProjectWorkspace(data.project.id);
    },
    onError: (err) => {
      toast.error('Scan failed', err instanceof Error ? err.message : 'Unexpected error');
    },
  });

  const handleBrowseDirectory = async (): Promise<void> => {
    const selected = await window.repoBrainDesktop?.selectDirectory();
    if (selected) {
      setProjectRootInput(selected);
      setDebouncedPath(selected);
    }
  };

  const handleOpenChange = (open: boolean): void => {
    if (!open && !scanMutation.isPending) {
      closeScanModal();
    }
  };

  return {
    open: scanModalOpen,
    projectRootInput,
    llmMode,
    pathStatus,
    pathValidation: validateQuery.data ?? null,
    pathValidationError: validateQuery.isError ? validateQuery.error.message : null,
    scanProgress,
    isScanning: scanMutation.isPending,
    scanError: scanMutation.isError ? scanMutation.error.message : null,
    canBrowseDirectory: Boolean(window.repoBrainDesktop),
    setProjectRootInput,
    setLlmMode,
    handleBrowseDirectory,
    handleOpenChange,
    startScan: () => scanMutation.mutate(),
  };
}

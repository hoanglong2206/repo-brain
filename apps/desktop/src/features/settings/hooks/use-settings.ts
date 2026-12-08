import { useState } from 'react';
import { DEFAULT_DAEMON_URL } from '@/constant';
import { useDaemonHealth, useProjects } from '@/hooks';
import { toast, useDesktopStore } from '@/stores';

export function useSettings() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const setDaemonUrl = useDesktopStore((state) => state.setDaemonUrl);
  const autoCompileAfterScan = useDesktopStore((state) => state.autoCompileAfterScan);
  const setAutoCompileAfterScan = useDesktopStore((state) => state.setAutoCompileAfterScan);
  const taskBundleMaxTokens = useDesktopStore((state) => state.taskBundleMaxTokens);
  const setTaskBundleMaxTokens = useDesktopStore((state) => state.setTaskBundleMaxTokens);
  const resetStoreSettings = useDesktopStore((state) => state.resetSettings);
  const wsConnected = useDesktopStore((state) => state.wsConnected);

  const [urlDraft, setUrlDraft] = useState(daemonUrl);
  const [selectedMcpProjectId, setSelectedMcpProjectId] = useState<string>('');
  const [tokenDraft, setTokenDraft] = useState(String(taskBundleMaxTokens));

  const healthQuery = useDaemonHealth();
  const { projects, activeProject } = useProjects();

  const effectiveMcpProject =
    projects.find((p) => p.id === selectedMcpProjectId) ?? activeProject ?? null;

  const handleSaveDaemonUrl = () => {
    const cleaned = urlDraft.trim().replace(/\/+$/, '') || DEFAULT_DAEMON_URL;
    if (!/^https?:\/\//i.test(cleaned)) {
      toast.error('Invalid Daemon URL', 'URL must start with http:// or https://');
      return;
    }
    setDaemonUrl(cleaned);
    setUrlDraft(cleaned);
    toast.success('Daemon endpoint updated', cleaned);
  };

  const handleResetDaemonUrl = () => {
    setDaemonUrl(DEFAULT_DAEMON_URL);
    setUrlDraft(DEFAULT_DAEMON_URL);
    toast.info('Reset to default Daemon URL', DEFAULT_DAEMON_URL);
  };

  const handleToggleAutoCompile = (enabled: boolean) => {
    setAutoCompileAfterScan(enabled);
    toast.success(
      enabled ? 'Auto-Compile enabled' : 'Auto-Compile disabled',
      enabled
        ? 'Context Pack files will be written automatically after every Full Scan.'
        : 'Scan will index graph only; compile manually from Project Workspace.',
    );
  };

  const handleSelectTokenBudget = (tokens: number) => {
    setTaskBundleMaxTokens(tokens);
    setTokenDraft(String(tokens));
  };

  const handleApplyTokenDraft = () => {
    const parsed = Number.parseInt(tokenDraft, 10);
    if (!Number.isFinite(parsed) || parsed < 400 || parsed > 50000) {
      toast.error('Invalid token budget', 'Enter a value between 400 and 50,000.');
      setTokenDraft(String(taskBundleMaxTokens));
      return;
    }
    setTaskBundleMaxTokens(parsed);
    setTokenDraft(String(parsed));
    toast.success('Task bundle token budget saved', `${parsed.toLocaleString()} max tokens`);
  };

  const handleResetDefaults = () => {
    resetStoreSettings();
    setUrlDraft(DEFAULT_DAEMON_URL);
    setTokenDraft('5000');
    toast.info('Settings reset to defaults', 'Auto-Compile ON · 5,000 max tokens');
  };

  return {
    daemonUrl,
    urlDraft,
    setUrlDraft,
    wsConnected,
    health: healthQuery.data ?? null,
    isHealthSuccess: healthQuery.isSuccess,
    isHealthFetching: healthQuery.isFetching,
    refetchHealth: healthQuery.refetch,
    autoCompileAfterScan,
    taskBundleMaxTokens,
    tokenDraft,
    setTokenDraft,
    projects,
    effectiveMcpProject,
    setSelectedMcpProjectId,
    handleSaveDaemonUrl,
    handleResetDaemonUrl,
    handleToggleAutoCompile,
    handleSelectTokenBudget,
    handleApplyTokenDraft,
    handleResetDefaults,
  };
}

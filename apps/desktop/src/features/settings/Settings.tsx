import { RotateCcw } from 'lucide-react';
import { PageHeader } from '@/component/shared';
import { Button } from '@/component/ui';
import { DaemonConnectionCard } from './components/DaemonConnectionCard';
import { McpEndpointCard } from './components/McpEndpointCard';
import { ScanAndContextCard } from './components/ScanAndContextCard';
import { useSettings } from './hooks/use-settings';

export function Settings() {
  const {
    daemonUrl,
    urlDraft,
    setUrlDraft,
    wsConnected,
    health,
    isHealthSuccess,
    isHealthFetching,
    refetchHealth,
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
  } = useSettings();

  const llmMode = health?.llmMode ?? 'deterministic-only';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Engine &"
        highlight="Settings"
        description="Configure Local Daemon connection, automatic Context Pack compilation, token budgets, and App 2 MCP endpoints."
        actions={
          <Button type="button" size="sm" variant="outline" onClick={handleResetDefaults}>
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </Button>
        }
      />

      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
        <DaemonConnectionCard
          urlDraft={urlDraft}
          onUrlDraftChange={setUrlDraft}
          wsConnected={wsConnected}
          health={health}
          isHealthSuccess={isHealthSuccess}
          isHealthFetching={isHealthFetching}
          onRefreshHealth={() => void refetchHealth()}
          onApplyUrl={handleSaveDaemonUrl}
          onResetUrl={handleResetDaemonUrl}
        />

        <ScanAndContextCard
          autoCompileAfterScan={autoCompileAfterScan}
          onToggleAutoCompile={handleToggleAutoCompile}
          taskBundleMaxTokens={taskBundleMaxTokens}
          tokenDraft={tokenDraft}
          onTokenDraftChange={setTokenDraft}
          onSelectTokenPreset={handleSelectTokenBudget}
          onApplyTokenDraft={handleApplyTokenDraft}
          llmMode={llmMode}
        />
      </div>

      <McpEndpointCard
        daemonUrl={daemonUrl}
        projects={projects}
        selectedProject={effectiveMcpProject}
        onSelectProjectId={setSelectedMcpProjectId}
        llmMode={llmMode}
      />
    </div>
  );
}

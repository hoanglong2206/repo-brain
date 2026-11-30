import { Lock } from 'lucide-react';
import { PageHeader } from '@/component/shared';
import { Button } from '@/component/ui';
import { ContextPackPreviewCard } from './components/context-pack-preview/ContextPackPreviewCard';
import { DirectoryMapCard } from './components/directory-map/DirectoryMapCard';
import { IntegrationPanelCard } from './components/integration-panel/IntegrationPanelCard';
import { ProjectMetricsGrid } from './components/project-list/ProjectMetricsGrid';
import { RegisteredProjectsCard } from './components/project-list/RegisteredProjectsCard';
import { ScanControlsCard } from './components/scan-controls/ScanControlsCard';
import { TechnologyProfileCard } from './components/technology-profile/TechnologyProfileCard';
import { useScanDashboard } from './hooks/use-scan-dashboard';

export function ScanDashboard() {
  const {
    projects,
    activeProject,
    projectRootInput,
    effectiveProjectRoot,
    llmMode,
    scanProgress,
    canBrowseDirectory,
    pathValidationStatus,
    pathValidation,
    pathValidationError,
    integrationStatus,
    contextPack,
    directoryMap,
    directoryMapIsLoading,
    directoryMapError,
    scanMutation,
    syncMutation,
    compileMutation,
    installHooksMutation,
    setProjectRootInput,
    setLlmMode,
    handleBrowseDirectory,
    handleSelectProject,
  } = useScanDashboard();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Scan Dashboard &"
        highlight="Sync Control"
        description="Validate repository path, select synthesis mode, run Full Scan, and compile the Context Pack."
        actions={
          activeProject ? (
            <Button
              disabled={compileMutation.isPending}
              className="bg-emerald-600 text-white hover:bg-emerald-500"
              onClick={() => compileMutation.mutate()}
            >
              <Lock className="h-4 w-4" />
              {compileMutation.isPending ? 'Compiling...' : 'Compile & Lock Context Pack'}
            </Button>
          ) : null
        }
      />

      <ScanControlsCard
        projectRootInput={projectRootInput}
        effectiveProjectRoot={effectiveProjectRoot}
        llmMode={llmMode}
        canBrowseDirectory={canBrowseDirectory}
        pathValidationStatus={pathValidationStatus}
        pathValidation={pathValidation}
        pathValidationError={pathValidationError}
        scanProgress={scanProgress}
        isScanning={scanMutation.isPending}
        scanError={scanMutation.isError ? scanMutation.error.message : null}
        syncResult={syncMutation.isSuccess ? syncMutation.data : null}
        compileSuccessInfo={
          compileMutation.isSuccess
            ? {
                files: compileMutation.data.generatedFiles,
                outputDir: compileMutation.data.outputDir,
              }
            : null
        }
        onProjectRootChange={setProjectRootInput}
        onLlmModeChange={setLlmMode}
        onBrowseDirectory={() => void handleBrowseDirectory()}
        onStartScan={() => scanMutation.mutate()}
      />

      {activeProject ? (
        <>
          <ProjectMetricsGrid project={activeProject} />
          <TechnologyProfileCard profile={activeProject.technologyProfile} />
          <DirectoryMapCard
            directoryMap={directoryMap}
            isLoading={directoryMapIsLoading}
            error={directoryMapError}
          />
        </>
      ) : null}

      <RegisteredProjectsCard
        projects={projects}
        activeProjectId={activeProject?.id ?? null}
        isSyncing={syncMutation.isPending}
        onSync={() => syncMutation.mutate()}
        onSelectProject={handleSelectProject}
      />

      {activeProject ? (
        <>
          <IntegrationPanelCard
            projectRoot={activeProject.rootPath}
            status={integrationStatus}
            isInstallingHooks={installHooksMutation.isPending}
            hooksError={installHooksMutation.isError ? installHooksMutation.error.message : null}
            onInstallHooks={() => installHooksMutation.mutate()}
          />
          <ContextPackPreviewCard contextPack={contextPack} />
        </>
      ) : null}
    </div>
  );
}

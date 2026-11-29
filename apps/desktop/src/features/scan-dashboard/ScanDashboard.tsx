import { Lock } from 'lucide-react';
import { PageHeader } from '@/component/shared';
import { Button } from '@/component/ui';
import { ProjectMetricsGrid } from './components/project-list/ProjectMetricsGrid';
import { RegisteredProjectsCard } from './components/project-list/RegisteredProjectsCard';
import { ScanControlsCard } from './components/scan-controls/ScanControlsCard';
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
    scanMutation,
    syncMutation,
    compileMutation,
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
        description="Scan target repositories, monitor live Worker progress, and compile the 4-layer Context Pack."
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
        scanProgress={scanProgress}
        isScanning={scanMutation.isPending}
        scanError={scanMutation.isError ? scanMutation.error.message : null}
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

      {activeProject ? <ProjectMetricsGrid project={activeProject} /> : null}

      <RegisteredProjectsCard
        projects={projects}
        activeProjectId={activeProject?.id ?? null}
        isSyncing={syncMutation.isPending}
        onSync={() => syncMutation.mutate()}
        onSelectProject={handleSelectProject}
      />
    </div>
  );
}

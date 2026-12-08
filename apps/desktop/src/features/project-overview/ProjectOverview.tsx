import {
  DirectoryMapCard,
  EmptyProjectState,
  PageHeader,
  ProjectMetricsGrid,
  TechnologyProfileCard,
} from '@/component/shared';
import { Badge, Card, CardContent } from '@/component/ui';
import { ArchitectureHygieneCard } from './components/ArchitectureHygieneCard';
import { ConventionsCard } from './components/ConventionsCard';
import { DatabaseOverviewCard } from './components/DatabaseOverviewCard';
import { ProjectCapabilitiesCard } from './components/ProjectCapabilitiesCard';
import { useProjectOverview } from './hooks/use-project-overview';

export function ProjectOverview() {
  const {
    activeProject,
    overview,
    directoryMap,
    directoryMapIsLoading,
    directoryMapError,
    isRefreshingDirectory,
    refreshDirectoryMap,
  } = useProjectOverview();

  const technologyProfile = overview?.technologyProfile ?? activeProject?.technologyProfile ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Project"
        highlight="Overview"
        description="Inspect project type (FE/BE/Fullstack), technology stack, normalized directory architecture, database diagram, and code/Git conventions."
      />

      {!activeProject ? (
        <EmptyProjectState />
      ) : (
        <>
          <Card>
            <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-base font-semibold">{activeProject.name}</h2>
                <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                  {activeProject.rootPath}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeProject.syncState?.lastSyncedAt ? (
                  <Badge variant="outline">
                    Last synced {new Date(activeProject.syncState.lastSyncedAt).toLocaleString()}
                  </Badge>
                ) : null}
                <Badge variant="outline">
                  {activeProject.compiledAt
                    ? `Context Pack compiled ${new Date(activeProject.compiledAt).toLocaleString()}`
                    : 'Context Pack not compiled'}
                </Badge>
                {activeProject.syncState?.currentBranch ? (
                  <Badge variant="secondary">{activeProject.syncState.currentBranch}</Badge>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <ProjectCapabilitiesCard capabilities={technologyProfile?.businessCapabilities} />

          <ProjectMetricsGrid project={activeProject} />

          <TechnologyProfileCard profile={technologyProfile} />

          <DatabaseOverviewCard
            dbEntities={overview?.dbEntities ?? []}
            technologyProfile={technologyProfile}
          />

          <ConventionsCard conventions={overview?.conventions ?? null} />

          <ArchitectureHygieneCard hygiene={overview?.architectureHygiene} />

          <DirectoryMapCard
            key={activeProject.id}
            directoryMap={directoryMap}
            isLoading={directoryMapIsLoading}
            error={directoryMapError}
            isRefreshing={isRefreshingDirectory}
            onRefresh={() => void refreshDirectoryMap()}
          />
        </>
      )}
    </div>
  );
}

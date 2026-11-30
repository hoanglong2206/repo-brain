import { RefreshCw } from 'lucide-react';
import {
  DirectoryMapCard,
  EmptyProjectState,
  PageHeader,
  ProjectMetricsGrid,
  TechnologyProfileCard,
} from '@/component/shared';
import { Badge, Button, Card, CardContent } from '@/component/ui';
import { ArchitectureSummaryCard } from './components/ArchitectureSummaryCard';
import { DependencyInventoryCard } from './components/dependency-inventory/DependencyInventoryCard';
import { DomainGlossaryCard } from './components/DomainGlossaryCard';
import { ImprovementPlanCard } from './components/improvement-plan/ImprovementPlanCard';
import { useProjectOverview } from './hooks/use-project-overview';

export function ProjectOverview() {
  const {
    activeProject,
    overview,
    overviewIsLoading,
    overviewError,
    directoryMap,
    directoryMapIsLoading,
    directoryMapError,
    isRefreshing,
    refresh,
  } = useProjectOverview();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Project"
        highlight="Overview"
        description="Understand the repository's technology, structure, and synthesized architecture."
        actions={
          activeProject ? (
            <Button variant="outline" disabled={isRefreshing} onClick={() => void refresh()}>
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          ) : null
        }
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

          <ProjectMetricsGrid project={activeProject} />

          <ArchitectureSummaryCard
            summary={overview?.architectureSummary ?? null}
            isLoading={overviewIsLoading}
            error={overviewError}
          />
          <DomainGlossaryCard glossary={overview?.domainGlossary ?? {}} />
          <ImprovementPlanCard
            insights={overview?.insights ?? []}
            isLoading={overviewIsLoading}
            error={overviewError}
          />
          <DependencyInventoryCard
            inventory={overview?.dependencyInventory ?? null}
            isLoading={overviewIsLoading}
            error={overviewError}
          />
          <TechnologyProfileCard
            profile={overview?.technologyProfile ?? activeProject.technologyProfile}
          />
          <DirectoryMapCard
            directoryMap={directoryMap}
            isLoading={directoryMapIsLoading}
            error={directoryMapError}
          />
        </>
      )}
    </div>
  );
}

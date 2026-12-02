import {
  ArrowLeft,
  FolderGit2,
  GitBranch,
  GitMerge,
  LayoutList,
  Lock,
  Network,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { EmptyProjectState, ProjectMetricsGrid } from '@/component/shared';
import {
  Badge,
  Button,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/component/ui';
import { ConventionReview } from '@/features/convention-review';
import { FlowExplorer } from '@/features/flow-explorer';
import { ImpactSimulator } from '@/features/impact-simulator';
import { ProjectOverview } from '@/features/project-overview';
import { ContextPackPreviewCard } from '@/features/scan-dashboard/components/context-pack-preview/ContextPackPreviewCard';
import { IntegrationPanelCard } from '@/features/scan-dashboard/components/integration-panel/IntegrationPanelCard';
import { useProjectWorkspace } from './hooks/use-project-workspace';

export function ProjectWorkspace() {
  const {
    activeProject,
    integrationStatus,
    contextPack,
    syncMutation,
    compileMutation,
    installHooksMutation,
    goBackToRepositories,
  } = useProjectWorkspace();

  if (!activeProject) {
    return <EmptyProjectState />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-card/60 p-5">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              className="-ml-2 h-7 px-2 text-xs text-muted-foreground"
              onClick={goBackToRepositories}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Repositories
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <FolderGit2 className="h-5 w-5 shrink-0 text-indigo-400" />
            <h1 className="truncate text-xl font-semibold text-foreground">
              {activeProject.name}
            </h1>
            {activeProject.syncState?.currentBranch ? (
              <Badge variant="secondary" className="gap-1">
                <GitBranch className="h-3 w-3 text-emerald-400" />
                {activeProject.syncState.currentBranch}
              </Badge>
            ) : null}
            {activeProject.compiledAt ? (
              <Badge className="border-emerald-800 bg-emerald-950/70 text-emerald-300">
                Context Compiled
              </Badge>
            ) : null}
          </div>

          <div className="truncate font-mono text-xs text-muted-foreground">
            {activeProject.rootPath}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            disabled={syncMutation.isPending}
            onClick={() => syncMutation.mutate()}
          >
            <RefreshCw className={`h-4 w-4 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
            {syncMutation.isPending ? 'Syncing...' : 'Incremental Sync'}
          </Button>

          <Button
            disabled={compileMutation.isPending}
            className="bg-emerald-600 text-white hover:bg-emerald-500"
            onClick={() => compileMutation.mutate()}
          >
            <Lock className="h-4 w-4" />
            {compileMutation.isPending ? 'Compiling...' : 'Compile & Lock Context Pack'}
          </Button>
        </div>
      </div>

      <Tabs defaultValue="overview" className="space-y-5">
        <TabsList className="h-auto flex-wrap gap-1 p-1">
          <TabsTrigger value="overview" className="gap-1.5 px-3 py-1.5 text-xs">
            <LayoutList className="h-3.5 w-3.5" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="context" className="gap-1.5 px-3 py-1.5 text-xs">
            <PackageCheck className="h-3.5 w-3.5" />
            Context Pack &amp; MCP
          </TabsTrigger>
          <TabsTrigger value="conventions" className="gap-1.5 px-3 py-1.5 text-xs">
            <ShieldAlert className="h-3.5 w-3.5" />
            Conventions &amp; Legacy
          </TabsTrigger>
          <TabsTrigger value="flows" className="gap-1.5 px-3 py-1.5 text-xs">
            <Network className="h-3.5 w-3.5" />
            Flow Explorer ({activeProject.flowsCount})
          </TabsTrigger>
          <TabsTrigger value="impact" className="gap-1.5 px-3 py-1.5 text-xs">
            <GitMerge className="h-3.5 w-3.5" />
            Impact Simulator
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <ProjectOverview />
        </TabsContent>

        <TabsContent value="context" className="space-y-6">
          <ProjectMetricsGrid project={activeProject} />
          <IntegrationPanelCard
            projectRoot={activeProject.rootPath}
            status={integrationStatus}
            isInstallingHooks={installHooksMutation.isPending}
            hooksError={installHooksMutation.isError ? installHooksMutation.error.message : null}
            onInstallHooks={() => installHooksMutation.mutate()}
          />
          <ContextPackPreviewCard contextPack={contextPack} />
        </TabsContent>

        <TabsContent value="conventions">
          <ConventionReview />
        </TabsContent>

        <TabsContent value="flows">
          <FlowExplorer />
        </TabsContent>

        <TabsContent value="impact">
          <ImpactSimulator />
        </TabsContent>
      </Tabs>
    </div>
  );
}

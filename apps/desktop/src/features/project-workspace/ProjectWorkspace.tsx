import {
  ArrowLeft,
  FolderGit2,
  GitBranch,
  LayoutList,
  Network,
  PackageCheck,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { EmptyProjectState, ProjectMetricsGrid } from '@/component/shared';
import {
  Badge,
  Button,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/component/ui';
import { FlowExplorer } from '@/features/flow-explorer';
import { ProjectOverview } from '@/features/project-overview';
import { ContextPackPreviewCard } from './components/ContextPackPreviewCard';
import { IntegrationPanelCard } from './components/IntegrationPanelCard';
import { SyncChangesCard } from './components/SyncChangesCard';
import { TaskBundleCard } from './components/TaskBundleCard';
import { useProjectWorkspace } from './hooks/use-project-workspace';

export function ProjectWorkspace() {
  const {
    activeProject,
    integrationStatus,
    contextPack,
    syncMutation,
    rescanMutation,
    compileMutation,
    installHooksMutation,
    watcherMutation,
    taskBundleMutation,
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
            size="sm"
            variant="secondary"
            disabled={syncMutation.isPending || rescanMutation.isPending}
            onClick={() => syncMutation.mutate()}
          >
            <RefreshCw className={`h-4 w-4 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
            {syncMutation.isPending ? 'Syncing...' : 'Sync Changes'}
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                disabled={rescanMutation.isPending || syncMutation.isPending}
                onClick={() => rescanMutation.mutate()}
              >
                <RotateCcw
                  className={`h-3.5 w-3.5 ${rescanMutation.isPending ? 'animate-spin' : ''}`}
                />
                {rescanMutation.isPending ? 'Rescanning...' : 'Full Rescan'}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              Re-scan all files, AST symbols, DB schemas, and Git history
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      <SyncChangesCard report={activeProject.latestSyncReport ?? null} />

      <Tabs defaultValue="overview" className="space-y-5">
        <TabsList className="h-auto flex-wrap gap-1 p-1">
          <TabsTrigger value="overview" className="gap-1.5 px-3 py-1.5 text-xs">
            <LayoutList className="h-3.5 w-3.5" />
            Overview &amp; Architecture
          </TabsTrigger>
          <TabsTrigger value="flows" className="gap-1.5 px-3 py-1.5 text-xs">
            <Network className="h-3.5 w-3.5" />
            Business Flows ({activeProject.flowsCount})
          </TabsTrigger>
          <TabsTrigger value="context" className="gap-1.5 px-3 py-1.5 text-xs">
            <PackageCheck className="h-3.5 w-3.5" />
            App 2 Context Pack
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <ProjectOverview />
        </TabsContent>

        <TabsContent value="flows">
          <FlowExplorer />
        </TabsContent>

        <TabsContent value="context" className="space-y-6">
          <ProjectMetricsGrid project={activeProject} />
          <ContextPackPreviewCard
            contextPack={contextPack}
            isCompiling={compileMutation.isPending}
            onCompile={() => compileMutation.mutate()}
          />
          <TaskBundleCard
            bundle={taskBundleMutation.data ?? null}
            isGenerating={taskBundleMutation.isPending}
            onGenerate={(task) => taskBundleMutation.mutate(task)}
          />
          <IntegrationPanelCard
            projectRoot={activeProject.rootPath}
            status={integrationStatus}
            isInstallingHooks={installHooksMutation.isPending}
            hooksError={installHooksMutation.isError ? installHooksMutation.error.message : null}
            onInstallHooks={() => installHooksMutation.mutate()}
            isTogglingWatcher={watcherMutation.isPending}
            onToggleWatcher={(enabled) => watcherMutation.mutate(enabled)}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

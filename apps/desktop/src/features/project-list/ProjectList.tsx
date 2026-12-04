import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  FolderGit2,
  GitBranch,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { ProjectSummaryDto, SyncResultDto } from '@repo-brain/contracts';
import { PageHeader } from '@/component/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@/component/ui';
import { API_ENDPOINTS } from '@/constant';
import { useProjects } from '@/hooks';
import { daemonAxios } from '@/lib/axios';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { toast, useDesktopStore } from '@/stores';

interface DeleteProjectResult {
  removed: boolean;
  id: string;
  deletedArtifacts: boolean;
}

export function ProjectList() {
  const { projects } = useProjects();
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const activeProjectId = useDesktopStore((state) => state.activeProjectId);
  const setActiveProjectId = useDesktopStore((state) => state.setActiveProjectId);
  const removeScanMetric = useDesktopStore((state) => state.removeScanMetric);
  const openProjectWorkspace = useDesktopStore((state) => state.openProjectWorkspace);
  const [filterText, setFilterText] = useState('');
  const [projectToDelete, setProjectToDelete] = useState<ProjectSummaryDto | null>(null);
  const [deleteArtifacts, setDeleteArtifacts] = useState(true);

  const syncMutation = useMutation({
    mutationFn: async (projectRoot: string): Promise<SyncResultDto> => {
      const { data } = await daemonAxios.post<SyncResultDto>(API_ENDPOINTS.PROJECT_SYNC, {
        projectRoot,
        triggerSource: 'manual',
      });
      return data;
    },
    onSuccess: (res) => {
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
      toast.success(
        res.synced ? 'Changes Synced' : `Sync ${res.reason}`,
        res.changeReport?.headline
          ? res.changeReport.headline
          : `${res.changedFilesCount} changed file(s) • ${res.durationMs}ms`,
      );
    },
    onError: (err) => {
      toast.error('Sync changes failed', err instanceof Error ? err.message : 'Unknown error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (params: {
      projectId: string;
      cleanupDisk: boolean;
    }): Promise<DeleteProjectResult> => {
      const { data } = await daemonAxios.delete<DeleteProjectResult>(
        API_ENDPOINTS.projectById(params.projectId),
        {
          params: {
            deleteArtifacts: params.cleanupDisk ? 'true' : 'false',
          },
        },
      );
      return data;
    },
    onSuccess: (res) => {
      if (activeProjectId === res.id) {
        setActiveProjectId(null);
      }
      removeScanMetric(res.id);
      void appQueryClient.removeQueries({ queryKey: queryKeys.projectOverview(daemonUrl, res.id) });
      void appQueryClient.removeQueries({ queryKey: queryKeys.flows(daemonUrl, res.id) });
      void appQueryClient.removeQueries({ queryKey: queryKeys.contextPack(daemonUrl, res.id) });
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
      const deletedName = projectToDelete?.name ?? 'Repository';
      setProjectToDelete(null);
      toast.success(
        `Removed ${deletedName}`,
        res.deletedArtifacts
          ? 'Removed from workspace and cleaned up .repo-brain/ files.'
          : 'Unregistered from repo-brain workspace.',
      );
    },
    onError: (err) => {
      toast.error('Delete failed', err instanceof Error ? err.message : 'Unknown error');
    },
  });

  const filteredProjects = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) => p.name.toLowerCase().includes(q) || p.rootPath.toLowerCase().includes(q),
    );
  }, [projects, filterText]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Indexed"
        highlight="Repositories"
        description="Browse all scanned repository paths, trigger incremental Git sync, or open a project workspace."
      />

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder="Filter repositories by name or path..."
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
        />
      </div>

      {filteredProjects.length === 0 ? (
        <Card className="py-10">
          <CardContent className="text-center text-sm text-muted-foreground">
            {projects.length === 0
              ? 'No repositories scanned yet. Use Scan Repository in the sidebar to add one.'
              : `No repositories match "${filterText}".`}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredProjects.map((proj) => (
            <Card
              key={proj.id}
              className="py-4 transition-colors hover:border-indigo-500/50"
            >
              <CardContent className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <FolderGit2 className="h-4 w-4 shrink-0 text-indigo-400" />
                    <span className="font-semibold text-foreground">{proj.name}</span>
                    {proj.syncState?.currentBranch ? (
                      <Badge variant="secondary" className="gap-1 text-xs">
                        <GitBranch className="h-3 w-3 text-emerald-400" />
                        {proj.syncState.currentBranch}
                      </Badge>
                    ) : null}
                    {proj.compiledAt ? (
                      <Badge className="border-emerald-800 bg-emerald-950/70 text-emerald-300">
                        Context Compiled
                      </Badge>
                    ) : null}
                  </div>
                  <div className="truncate font-mono text-xs text-muted-foreground">
                    {proj.rootPath}
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                    <span>{proj.filesCount.toLocaleString()} files</span>
                    <span>{proj.symbolsCount.toLocaleString()} symbols</span>
                    <span>{proj.edgesCount.toLocaleString()} edges</span>
                    <span>{proj.flowsCount} flows</span>
                    {proj.syncState?.lastIndexedSha ? (
                      <span className="font-mono">
                        SHA {proj.syncState.lastIndexedSha.slice(0, 8)}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={syncMutation.isPending}
                    onClick={() => syncMutation.mutate(proj.rootPath)}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${syncMutation.isPending ? 'animate-spin' : ''}`}
                    />
                    Sync Changes
                  </Button>
                  <Button size="sm" onClick={() => openProjectWorkspace(proj.id)}>
                    Open Workspace
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-muted-foreground hover:bg-rose-950/40 hover:text-rose-400"
                    title={`Delete ${proj.name}`}
                    onClick={() => {
                      setDeleteArtifacts(true);
                      setProjectToDelete(proj);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={Boolean(projectToDelete)}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) {
            setProjectToDelete(null);
          }
        }}
      >
        <DialogContent className="max-w-md" showCloseButton={!deleteMutation.isPending}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-400">
              <AlertTriangle className="h-5 w-5" />
              Delete Repository Index?
            </DialogTitle>
            <DialogDescription>
              This removes <strong>{projectToDelete?.name}</strong> from your repo-brain workspace.
              Your source code files will never be modified.
            </DialogDescription>
          </DialogHeader>

          {projectToDelete ? (
            <div className="space-y-3 py-1 text-xs">
              <div className="rounded-md border border-border bg-background/60 px-3 py-2 font-mono text-muted-foreground break-all">
                {projectToDelete.rootPath}
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border/80 bg-background/40 p-3">
                <input
                  type="checkbox"
                  checked={deleteArtifacts}
                  disabled={deleteMutation.isPending}
                  onChange={(e) => setDeleteArtifacts(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-rose-500"
                />
                <div className="space-y-0.5">
                  <div className="font-medium text-foreground">
                    Also delete <code>.repo-brain/</code> folder on disk
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Removes local SQLite index cache and compiled Context Pack files from this
                    repository directory.
                  </div>
                </div>
              </label>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={deleteMutation.isPending}
              onClick={() => setProjectToDelete(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!projectToDelete || deleteMutation.isPending}
              onClick={() => {
                if (!projectToDelete) return;
                deleteMutation.mutate({
                  projectId: projectToDelete.id,
                  cleanupDisk: deleteArtifacts,
                });
              }}
            >
              {deleteMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Deleting...
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4" />
                  Delete Project
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowRight,
  FolderGit2,
  GitBranch,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { SyncResultDto } from '@repo-brain/contracts';
import { PageHeader } from '@/component/shared';
import { Badge, Button, Card, CardContent, Input } from '@/component/ui';
import { API_ENDPOINTS } from '@/constant';
import { useProjects } from '@/hooks';
import { daemonAxios } from '@/lib/axios';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { toast, useDesktopStore } from '@/stores';

export function ProjectList() {
  const { projects } = useProjects();
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const openProjectWorkspace = useDesktopStore((state) => state.openProjectWorkspace);
  const [filterText, setFilterText] = useState('');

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
        `Sync ${res.reason}`,
        `${res.changedFilesCount} changed file(s) • ${res.durationMs}ms`,
      );
    },
    onError: (err) => {
      toast.error('Incremental sync failed', err instanceof Error ? err.message : 'Unknown error');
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
                    {proj.pendingConflictsCount > 0 ? (
                      <Badge variant="outline" className="border-amber-700 text-amber-300">
                        {proj.pendingConflictsCount} conflicts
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
                    Sync
                  </Button>
                  <Button size="sm" onClick={() => openProjectWorkspace(proj.id)}>
                    Open Workspace
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

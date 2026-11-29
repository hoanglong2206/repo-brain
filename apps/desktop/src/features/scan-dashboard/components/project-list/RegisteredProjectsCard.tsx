import { RefreshCw, Sparkles } from 'lucide-react';
import type { ProjectSummaryDto } from '@repo-brain/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';

export interface RegisteredProjectsCardProps {
  projects: ProjectSummaryDto[];
  activeProjectId: string | null;
  isSyncing: boolean;
  onSync: () => void;
  onSelectProject: (projectId: string, rootPath: string) => void;
}

export function RegisteredProjectsCard({
  projects,
  activeProjectId,
  isSyncing,
  onSync,
  onSelectProject,
}: RegisteredProjectsCardProps) {
  return (
    <Card className="py-5 gap-3">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-indigo-400" />
          Registered Repositories
        </CardTitle>
        {activeProjectId ? (
          <Button size="sm" variant="secondary" disabled={isSyncing} onClick={onSync}>
            <RefreshCw className="h-3.5 w-3.5" />
            Incremental Git Sync
          </Button>
        ) : null}
      </CardHeader>

      <CardContent>
        <div className="divide-y divide-border">
          {projects.map((proj) => (
            <div
              key={proj.id}
              onClick={() => onSelectProject(proj.id, proj.rootPath)}
              className="flex cursor-pointer items-center justify-between rounded px-2 py-3 transition-colors hover:bg-accent/50"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-medium text-foreground">{proj.name}</span>
                  {proj.id === activeProjectId ? <Badge>Active</Badge> : null}
                  {proj.pendingConflictsCount > 0 ? (
                    <Badge variant="outline" className="border-amber-700 text-amber-300">
                      {proj.pendingConflictsCount} conflicts
                    </Badge>
                  ) : null}
                  {proj.pendingRulesCount > 0 ? (
                    <Badge variant="secondary">{proj.pendingRulesCount} pending rules</Badge>
                  ) : null}
                </div>
                <div className="text-xs text-muted-foreground">{proj.rootPath}</div>
              </div>
              <div className="text-right text-xs text-muted-foreground">
                <div>
                  Branch:{' '}
                  <span className="text-foreground">{proj.syncState?.currentBranch ?? '—'}</span>
                </div>
                <div>
                  SHA:{' '}
                  <span className="font-mono text-foreground">
                    {proj.syncState?.lastIndexedSha?.slice(0, 8) ?? 'unindexed'}
                  </span>
                </div>
              </div>
            </div>
          ))}
          {projects.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">
              No repositories scanned yet. Enter a repository path above and run Full Scan.
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

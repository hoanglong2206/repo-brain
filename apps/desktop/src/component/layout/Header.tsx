import { FolderGit2, GitBranch, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import type { ProjectSummaryDto } from '@repo-brain/contracts';
import { Badge, Tooltip, TooltipContent, TooltipTrigger } from '@/component/ui';
import type { DesktopRouteMeta } from '@/constant';

export interface HeaderProps {
  activeRouteMeta: DesktopRouteMeta | undefined;
  activeProject: ProjectSummaryDto | null;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
}

export function Header({
  activeRouteMeta,
  activeProject,
  sidebarCollapsed,
  onToggleSidebar,
}: HeaderProps) {
  const toggleLabel = sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar';

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-background/95 px-6">
      <div className="flex min-w-0 items-center gap-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onToggleSidebar}
              aria-label={toggleLabel}
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-card/60 text-muted-foreground transition hover:bg-accent hover:text-foreground"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{toggleLabel}</TooltipContent>
        </Tooltip>

        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-foreground">
            {activeRouteMeta?.label ?? 'repo-brain'}
          </div>
        </div>
      </div>

      {activeProject ? (
        <div className="flex min-w-0 items-center gap-2">
          <Badge variant="outline" className="max-w-64 gap-1.5 truncate font-mono text-xs">
            <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            <span className="truncate">{activeProject.name}</span>
          </Badge>
          {activeProject.syncState?.currentBranch ? (
            <Badge variant="secondary" className="gap-1 text-xs">
              <GitBranch className="h-3 w-3 text-emerald-400" />
              {activeProject.syncState.currentBranch}
            </Badge>
          ) : null}
        </div>
      ) : null}
    </header>
  );
}

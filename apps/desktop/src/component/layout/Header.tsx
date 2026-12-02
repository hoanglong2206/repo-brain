import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/component/ui';
import type { DesktopRouteMeta } from '@/constant';

export interface HeaderProps {
  activeRouteMeta: DesktopRouteMeta | undefined;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
}

export function Header({
  activeRouteMeta,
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
    </header>
  );
}

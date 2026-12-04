import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  FileCode2,
  GitCommitHorizontal,
  Layers,
  PlusCircle,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { SyncChangeCategoryDto, SyncChangeReportDto } from '@repo-brain/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';

const INTENT_META: Record<
  SyncChangeCategoryDto,
  { label: string; badgeClassName: string }
> = {
  feature: {
    label: 'Feature / Addition',
    badgeClassName: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  bugfix: {
    label: 'Bugfix / Patch',
    badgeClassName: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  },
  schema: {
    label: 'DB Schema Update',
    badgeClassName: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300',
  },
  refactor: {
    label: 'Refactor / Logic',
    badgeClassName: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  },
  removal: {
    label: 'Removal / Cleanup',
    badgeClassName: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  },
  chore: {
    label: 'Sync Update',
    badgeClassName: 'border-border bg-secondary text-secondary-foreground',
  },
};

const FILE_STATUS_BADGE: Record<string, string> = {
  added: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  modified: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  renamed: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  deleted: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
};

export interface SyncChangesCardProps {
  report: SyncChangeReportDto | null;
}

export function SyncChangesCard({ report }: SyncChangesCardProps) {
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);

  if (!report || dismissedAt === report.syncedAt) {
    return null;
  }

  const intentMeta = INTENT_META[report.dominantIntent] ?? INTENT_META.chore;

  return (
    <Card className="gap-3 border-indigo-500/30 bg-indigo-950/15 py-4">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-1">
        <div className="min-w-0 space-y-1">
          <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <Sparkles className="h-4 w-4 shrink-0 text-indigo-400" />
            <span>Latest Sync Changes</span>
            <Badge variant="outline" className={intentMeta.badgeClassName}>
              {intentMeta.label}
            </Badge>
            {report.fromSha && report.toSha ? (
              <Badge variant="secondary" className="font-mono text-[10px]">
                {report.fromSha.slice(0, 7)} → {report.toSha.slice(0, 7)}
              </Badge>
            ) : null}
          </CardTitle>
          <p className="text-xs font-medium text-foreground">{report.headline}</p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => setDetailsOpen((prev) => !prev)}
            className="gap-1 text-xs"
          >
            {detailsOpen ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            {detailsOpen
              ? 'Hide Details'
              : `Inspect Diffs (${report.fileChanges.length})`}
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="Dismiss sync summary"
            onClick={() => setDismissedAt(report.syncedAt)}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        <ul className="space-y-1 text-xs text-muted-foreground">
          {report.summaryLines.map((line) => (
            <li key={line} className="flex items-start gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />
              <span>{line}</span>
            </li>
          ))}
        </ul>

        {report.affectedFlowNames.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <Layers className="h-3.5 w-3.5 text-emerald-400" />
              Impacted Flows:
            </span>
            {report.affectedFlowNames.map((name) => (
              <Badge key={name} variant="outline" className="text-[10px]">
                {name}
              </Badge>
            ))}
          </div>
        ) : null}

        {detailsOpen ? (
          <div className="space-y-3 border-t border-border/60 pt-3">
            {report.commits.length > 0 ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                  <GitCommitHorizontal className="h-3.5 w-3.5" />
                  Commits Included ({report.commits.length})
                </div>
                <div className="space-y-1 rounded-md border border-border/60 bg-background/40 p-2">
                  {report.commits.map((commit) => {
                    const meta = INTENT_META[commit.intent] ?? INTENT_META.chore;
                    return (
                      <div
                        key={commit.sha}
                        className="flex flex-wrap items-center gap-2 text-xs"
                      >
                        <code className="font-mono text-[11px] text-indigo-300">
                          {commit.sha}
                        </code>
                        <Badge
                          variant="outline"
                          className={`h-4 px-1.5 text-[10px] ${meta.badgeClassName}`}
                        >
                          {commit.intent}
                        </Badge>
                        <span className="min-w-0 flex-1 truncate text-foreground">
                          {commit.subject}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                <FileCode2 className="h-3.5 w-3.5" />
                Changed Files &amp; Symbols ({report.fileChanges.length})
              </div>
              <div className="max-h-60 space-y-2 overflow-auto rounded-md border border-border/60 bg-background/40 p-2.5">
                {report.fileChanges.map((fc) => (
                  <div
                    key={fc.filePath}
                    className="space-y-1 border-b border-border/40 pb-2 last:border-b-0 last:pb-0"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant="outline"
                        className={`h-4 px-1.5 text-[10px] uppercase ${
                          FILE_STATUS_BADGE[fc.status] ?? ''
                        }`}
                      >
                        {fc.status}
                      </Badge>
                      <code className="break-all font-mono text-[11px] text-foreground">
                        {fc.previousPath ? `${fc.previousPath} → ${fc.filePath}` : fc.filePath}
                      </code>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pl-1">
                      {fc.addedRoutes.map((route) => (
                        <Badge
                          key={`add-route-${route}`}
                          variant="outline"
                          className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-[10px] text-emerald-300"
                        >
                          <PlusCircle className="h-2.5 w-2.5" />
                          {route}
                        </Badge>
                      ))}
                      {fc.addedSymbols.map((sym) => (
                        <Badge
                          key={`add-sym-${sym}`}
                          variant="outline"
                          className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-[10px] text-emerald-300"
                        >
                          <PlusCircle className="h-2.5 w-2.5" />
                          {sym}
                        </Badge>
                      ))}
                      {fc.modifiedSymbols.map((sym) => (
                        <Badge
                          key={`mod-sym-${sym}`}
                          variant="outline"
                          className="gap-1 border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-300"
                        >
                          <Wrench className="h-2.5 w-2.5" />
                          {sym}
                        </Badge>
                      ))}
                      {fc.schemaChanges.map((sc) => (
                        <Badge
                          key={`db-${sc}`}
                          variant="outline"
                          className="gap-1 border-fuchsia-500/40 bg-fuchsia-500/10 text-[10px] text-fuchsia-300"
                        >
                          <Database className="h-2.5 w-2.5" />
                          {sc}
                        </Badge>
                      ))}
                      {[...fc.removedRoutes, ...fc.removedSymbols].map((sym) => (
                        <Badge
                          key={`rem-${sym}`}
                          variant="outline"
                          className="gap-1 border-rose-500/40 bg-rose-500/10 text-[10px] text-rose-300"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                          {sym}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

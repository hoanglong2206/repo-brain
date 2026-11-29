import { ChevronLeft, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from '@/component/ui';
import type { ProjectFileEntry } from '../../types';

export interface LegacyFileListCardProps {
  files: ProjectFileEntry[];
  totalFilteredCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filterText: string;
  globPattern: string;
  matchingGlobPaths: string[];
  isUpdatingLegacy: boolean;
  onFilterChange: (value: string) => void;
  onGlobPatternChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onToggleLegacy: (path: string, isLegacy: boolean) => void;
  onBulkToggleLegacy: (paths: string[], isLegacy: boolean) => void;
}

export function LegacyFileListCard({
  files,
  totalFilteredCount,
  page,
  pageSize,
  totalPages,
  filterText,
  globPattern,
  matchingGlobPaths,
  isUpdatingLegacy,
  onFilterChange,
  onGlobPatternChange,
  onPageChange,
  onToggleLegacy,
  onBulkToggleLegacy,
}: LegacyFileListCardProps) {
  const startIndex = totalFilteredCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIndex = Math.min(page * pageSize, totalFilteredCount);

  return (
    <Card className="py-5 gap-3">
      <CardHeader className="space-y-3 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <CardTitle className="text-sm font-semibold">
            File-level <code>legacy_ignore</code> Controls ({totalFilteredCount})
          </CardTitle>
          <div className="w-72">
            <Input
              placeholder="Filter files by path..."
              value={filterText}
              onChange={(e) => onFilterChange(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background/50 p-2.5">
          <Input
            className="min-w-56 flex-1 font-mono text-xs"
            placeholder="Bulk glob selector (e.g. src/legacy/** or *.legacy.ts)"
            value={globPattern}
            onChange={(e) => onGlobPatternChange(e.target.value)}
          />
          <Badge variant="outline" className="text-xs">
            {matchingGlobPaths.length} matched
          </Badge>
          <Button
            size="sm"
            variant="destructive"
            disabled={matchingGlobPaths.length === 0 || isUpdatingLegacy}
            onClick={() => onBulkToggleLegacy(matchingGlobPaths, true)}
          >
            <EyeOff className="h-3.5 w-3.5" />
            Mark Glob Legacy
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={matchingGlobPaths.length === 0 || isUpdatingLegacy}
            onClick={() => onBulkToggleLegacy(matchingGlobPaths, false)}
          >
            <Eye className="h-3.5 w-3.5" />
            Unmark Glob
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {files.length === 0 ? (
          <div className="py-4 text-xs text-muted-foreground">
            No files match the current filter.
          </div>
        ) : (
          <div className="max-h-96 divide-y divide-border overflow-y-auto">
            {files.map((file) => (
              <div key={file.path} className="flex items-center justify-between gap-3 py-2 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <Badge variant={file.isLegacy ? 'destructive' : 'secondary'}>
                    {file.roleTag}
                  </Badge>
                  <span className="truncate font-mono text-foreground">{file.path}</span>
                  {file.hotspotScore >= 0.4 ? (
                    <Badge variant="outline" className="border-amber-700 text-amber-300">
                      hotspot {file.hotspotScore.toFixed(2)}
                    </Badge>
                  ) : null}
                </div>
                <Button
                  size="sm"
                  variant={file.isLegacy ? 'destructive' : 'secondary'}
                  disabled={isUpdatingLegacy}
                  onClick={() => onToggleLegacy(file.path, !file.isLegacy)}
                >
                  {file.isLegacy ? 'legacy_ignore (ON)' : 'Mark Legacy'}
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
          <span>
            Showing {startIndex}–{endIndex} of {totalFilteredCount} files (Page {page} /{' '}
            {totalPages})
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

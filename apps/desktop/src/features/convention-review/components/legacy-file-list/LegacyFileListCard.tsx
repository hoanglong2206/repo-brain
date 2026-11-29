import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from '@/component/ui';
import type { ProjectFileEntry } from '../../types';

export interface LegacyFileListCardProps {
  files: ProjectFileEntry[];
  filterText: string;
  onFilterChange: (value: string) => void;
  onToggleLegacy: (path: string, isLegacy: boolean) => void;
}

export function LegacyFileListCard({
  files,
  filterText,
  onFilterChange,
  onToggleLegacy,
}: LegacyFileListCardProps) {
  return (
    <Card className="py-5 gap-3">
      <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0 pb-2">
        <CardTitle className="text-sm font-semibold">
          File-level <code>legacy_ignore</code> Controls ({files.length})
        </CardTitle>
        <div className="w-72">
          <Input
            placeholder="Filter files by path..."
            value={filterText}
            onChange={(e) => onFilterChange(e.target.value)}
          />
        </div>
      </CardHeader>

      <CardContent>
        <div className="max-h-80 divide-y divide-border overflow-y-auto">
          {files.slice(0, 80).map((file) => (
            <div key={file.path} className="flex items-center justify-between py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <Badge variant={file.isLegacy ? 'destructive' : 'secondary'}>{file.roleTag}</Badge>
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
                onClick={() => onToggleLegacy(file.path, !file.isLegacy)}
              >
                {file.isLegacy ? 'legacy_ignore (ON)' : 'Mark Legacy'}
              </Button>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

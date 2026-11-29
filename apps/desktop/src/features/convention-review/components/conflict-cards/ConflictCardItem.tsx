import { AlertTriangle, CheckCircle2, EyeOff } from 'lucide-react';
import type { ConflictItemDto } from '@repo-brain/contracts';
import { Badge, Button, Card, CardContent } from '@/component/ui';
import type { ResolveConflictPayload } from '../../types';

export interface ConflictCardItemProps {
  conflict: ConflictItemDto;
  onResolve: (payload: ResolveConflictPayload) => void;
}

export function ConflictCardItem({ conflict, onResolve }: ConflictCardItemProps) {
  return (
    <Card className="py-5">
      <CardContent className="space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              <h2 className="font-semibold text-foreground">{conflict.title}</h2>
              <Badge variant="outline">{conflict.category}</Badge>
              <Badge
                variant={conflict.resolution === 'pending' ? 'outline' : 'secondary'}
                className={
                  conflict.resolution === 'pending'
                    ? 'border-amber-700 text-amber-300'
                    : 'bg-emerald-950/70 text-emerald-300 border-emerald-800'
                }
              >
                {conflict.resolution}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{conflict.description}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-emerald-900/60 bg-emerald-950/20 p-3">
            <div className="text-xs font-semibold text-emerald-300">
              Dominant Pattern (Recency: {conflict.recencyScoreDominant})
            </div>
            <div className="mt-1 text-sm text-foreground">{conflict.dominantPattern}</div>
            <div className="mt-2 text-xs text-muted-foreground">
              Sample: {conflict.dominantFiles.slice(0, 3).join(', ') || '—'}
            </div>
          </div>

          <div className="rounded-lg border border-amber-900/60 bg-amber-950/20 p-3">
            <div className="text-xs font-semibold text-amber-300">
              Competing / Legacy Pattern (Recency: {conflict.recencyScoreLegacy})
            </div>
            <div className="mt-1 text-sm text-foreground">{conflict.legacyPattern}</div>
            <div className="mt-2 text-xs text-muted-foreground">
              Sample: {conflict.legacyFiles.slice(0, 3).join(', ') || '—'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() =>
              onResolve({
                conflictId: conflict.id,
                resolution: 'adopt_dominant',
              })
            }
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Adopt Dominant
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              onResolve({
                conflictId: conflict.id,
                resolution: 'mark_legacy_ignore',
                markLegacyPaths: conflict.legacyFiles,
              })
            }
          >
            <EyeOff className="h-3.5 w-3.5" />
            Mark Competing Files as legacy_ignore
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              onResolve({
                conflictId: conflict.id,
                resolution: 'keep_both',
              })
            }
          >
            Keep Both
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

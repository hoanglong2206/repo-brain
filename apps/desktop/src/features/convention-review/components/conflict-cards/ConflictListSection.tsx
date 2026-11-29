import type { ConflictItemDto } from '@repo-brain/contracts';
import { Card, CardContent } from '@/component/ui';
import type { ResolveConflictPayload } from '../../types';
import { ConflictCardItem } from './ConflictCardItem';

export interface ConflictListSectionProps {
  conflicts: ConflictItemDto[];
  onResolve: (payload: ResolveConflictPayload) => void;
}

export function ConflictListSection({ conflicts, onResolve }: ConflictListSectionProps) {
  if (conflicts.length === 0) {
    return (
      <Card>
        <CardContent>
          <div className="text-sm text-muted-foreground">
            No conflicting naming/architecture patterns detected in the active scan.
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {conflicts.map((conflict) => (
        <ConflictCardItem key={conflict.id} conflict={conflict} onResolve={onResolve} />
      ))}
    </div>
  );
}

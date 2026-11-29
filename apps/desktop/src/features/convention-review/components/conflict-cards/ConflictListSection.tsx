import type { ConflictItemDto } from '@repo-brain/contracts';
import { Button, Card, CardContent } from '@/component/ui';
import type { ConflictCategoryFilter, ResolveConflictPayload } from '../../types';
import { ConflictCardItem } from './ConflictCardItem';

const CATEGORY_OPTIONS: Array<{ value: ConflictCategoryFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'naming', label: 'Naming' },
  { value: 'api-style', label: 'API Style' },
  { value: 'state-management', label: 'State' },
  { value: 'architecture', label: 'Architecture' },
  { value: 'git-convention', label: 'Git' },
];

export interface ConflictListSectionProps {
  conflicts: ConflictItemDto[];
  totalCount: number;
  selectedCategory: ConflictCategoryFilter;
  categoryCounts: Record<ConflictCategoryFilter, number>;
  onSelectCategory: (category: ConflictCategoryFilter) => void;
  onResolve: (payload: ResolveConflictPayload) => void;
}

export function ConflictListSection({
  conflicts,
  totalCount,
  selectedCategory,
  categoryCounts,
  onSelectCategory,
  onResolve,
}: ConflictListSectionProps) {
  if (totalCount === 0) {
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
      <div className="flex flex-wrap items-center gap-2">
        {CATEGORY_OPTIONS.map((option) => (
          <Button
            key={option.value}
            size="sm"
            variant={selectedCategory === option.value ? 'default' : 'outline'}
            onClick={() => onSelectCategory(option.value)}
          >
            {option.label} ({categoryCounts[option.value]})
          </Button>
        ))}
      </div>

      {conflicts.length === 0 ? (
        <Card>
          <CardContent className="py-4 text-sm text-muted-foreground">
            No conflicts in the{' '}
            <span className="font-medium text-foreground">{selectedCategory}</span> category.
          </CardContent>
        </Card>
      ) : (
        conflicts.map((conflict) => (
          <ConflictCardItem key={conflict.id} conflict={conflict} onResolve={onResolve} />
        ))
      )}
    </div>
  );
}

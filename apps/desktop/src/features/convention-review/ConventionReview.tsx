import { EmptyProjectState, PageHeader } from '@/component/shared';
import { ConflictListSection } from './components/conflict-cards/ConflictListSection';
import { LegacyFileListCard } from './components/legacy-file-list/LegacyFileListCard';
import { useConventionReview } from './hooks/use-convention-review';

export function ConventionReview() {
  const {
    activeProjectId,
    conflicts,
    filteredFiles,
    filterText,
    setFilterText,
    resolveConflict,
    toggleLegacyIgnore,
  } = useConventionReview();

  if (!activeProjectId) {
    return <EmptyProjectState />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Convention Resolver &"
        highlight="Legacy Ignore"
        description="Resolve competing codebase conventions using 90-day Git Recency Score and mark old modules as legacy_ignore."
      />

      <ConflictListSection conflicts={conflicts} onResolve={resolveConflict} />

      <LegacyFileListCard
        files={filteredFiles}
        filterText={filterText}
        onFilterChange={setFilterText}
        onToggleLegacy={toggleLegacyIgnore}
      />
    </div>
  );
}

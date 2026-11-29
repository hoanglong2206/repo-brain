import { EmptyProjectState, PageHeader } from '@/component/shared';
import { ConflictListSection } from './components/conflict-cards/ConflictListSection';
import { LegacyFileListCard } from './components/legacy-file-list/LegacyFileListCard';
import { useConventionReview } from './hooks/use-convention-review';

export function ConventionReview() {
  const {
    activeProjectId,
    totalConflictsCount,
    filteredConflicts,
    selectedCategory,
    setSelectedCategory,
    categoryCounts,
    totalFilteredFilesCount,
    pagedFiles,
    page,
    pageSize,
    totalPages,
    setPage,
    filterText,
    setFilterText,
    globPattern,
    setGlobPattern,
    matchingGlobPaths,
    isUpdatingLegacy,
    resolveConflict,
    toggleLegacyIgnore,
    bulkToggleLegacy,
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

      <ConflictListSection
        conflicts={filteredConflicts}
        totalCount={totalConflictsCount}
        selectedCategory={selectedCategory}
        categoryCounts={categoryCounts}
        onSelectCategory={setSelectedCategory}
        onResolve={resolveConflict}
      />

      <LegacyFileListCard
        files={pagedFiles}
        totalFilteredCount={totalFilteredFilesCount}
        page={page}
        pageSize={pageSize}
        totalPages={totalPages}
        filterText={filterText}
        globPattern={globPattern}
        matchingGlobPaths={matchingGlobPaths}
        isUpdatingLegacy={isUpdatingLegacy}
        onFilterChange={setFilterText}
        onGlobPatternChange={setGlobPattern}
        onPageChange={setPage}
        onToggleLegacy={toggleLegacyIgnore}
        onBulkToggleLegacy={bulkToggleLegacy}
      />
    </div>
  );
}

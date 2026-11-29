import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useProjects } from '@/hooks';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';
import { conventionReviewService, matchesGlobPattern } from '../services/convention-review.service';
import type { ConflictCategoryFilter, ResolveConflictPayload } from '../types';

const FILES_PAGE_SIZE = 50;

export function useConventionReview() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const { activeProjectId } = useProjects();
  const [filterText, setFilterTextState] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ConflictCategoryFilter>('all');
  const [globPattern, setGlobPattern] = useState('');
  const [page, setPage] = useState(1);

  const conflictsQuery = useQuery({
    queryKey: queryKeys.conflicts(daemonUrl, activeProjectId),
    queryFn: () => conventionReviewService.getConflicts(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const invalidateProjectLists = () => {
    void appQueryClient.invalidateQueries({
      queryKey: queryKeys.conflicts(daemonUrl, activeProjectId),
    });
    void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
  };

  const resolveMutation = useMutation({
    mutationFn: (payload: ResolveConflictPayload) =>
      conventionReviewService.resolveConflict(activeProjectId!, payload),
    onSuccess: invalidateProjectLists,
  });

  const legacyToggleMutation = useMutation({
    mutationFn: ({ paths, isLegacy }: { paths: string[]; isLegacy: boolean }) =>
      conventionReviewService.toggleLegacyIgnore(activeProjectId!, paths, isLegacy),
    onSuccess: invalidateProjectLists,
  });

  const conflicts = useMemo(
    () => conflictsQuery.data?.conflicts ?? [],
    [conflictsQuery.data?.conflicts],
  );

  const categoryCounts = useMemo<Record<ConflictCategoryFilter, number>>(() => {
    const counts: Record<ConflictCategoryFilter, number> = {
      all: conflicts.length,
      naming: 0,
      'api-style': 0,
      'state-management': 0,
      architecture: 0,
      'git-convention': 0,
    };
    for (const conflict of conflicts) {
      counts[conflict.category] += 1;
    }
    return counts;
  }, [conflicts]);

  const filteredConflicts = useMemo(
    () =>
      selectedCategory === 'all'
        ? conflicts
        : conflicts.filter((conflict) => conflict.category === selectedCategory),
    [conflicts, selectedCategory],
  );

  const allFiles = useMemo(() => conflictsQuery.data?.files ?? [], [conflictsQuery.data?.files]);

  const filteredFiles = useMemo(() => {
    const query = filterText.trim().toLowerCase();
    if (!query) {
      return allFiles;
    }
    return allFiles.filter((file) => file.path.toLowerCase().includes(query));
  }, [allFiles, filterText]);

  const totalPages = Math.max(1, Math.ceil(filteredFiles.length / FILES_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedFiles = useMemo(
    () => filteredFiles.slice((safePage - 1) * FILES_PAGE_SIZE, safePage * FILES_PAGE_SIZE),
    [filteredFiles, safePage],
  );

  const matchingGlobPaths = useMemo(() => {
    if (!globPattern.trim()) {
      return [];
    }
    return allFiles
      .filter((file) => matchesGlobPattern(file.path, globPattern))
      .map((file) => file.path);
  }, [allFiles, globPattern]);

  const setFilterText = (value: string) => {
    setFilterTextState(value);
    setPage(1);
  };

  return {
    activeProjectId,
    totalConflictsCount: conflicts.length,
    filteredConflicts,
    selectedCategory,
    setSelectedCategory,
    categoryCounts,
    totalFilteredFilesCount: filteredFiles.length,
    pagedFiles,
    page: safePage,
    pageSize: FILES_PAGE_SIZE,
    totalPages,
    setPage,
    filterText,
    setFilterText,
    globPattern,
    setGlobPattern,
    matchingGlobPaths,
    isUpdatingLegacy: legacyToggleMutation.isPending,
    resolveConflict: resolveMutation.mutate,
    toggleLegacyIgnore: (path: string, isLegacy: boolean) =>
      legacyToggleMutation.mutate({ paths: [path], isLegacy }),
    bulkToggleLegacy: (paths: string[], isLegacy: boolean) => {
      if (paths.length > 0) {
        legacyToggleMutation.mutate({ paths, isLegacy });
      }
    },
  };
}

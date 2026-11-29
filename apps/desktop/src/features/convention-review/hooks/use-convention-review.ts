import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useProjects } from '@/hooks';
import { appQueryClient, queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';
import { conventionReviewService } from '../services/convention-review.service';
import type { ResolveConflictPayload } from '../types';

export function useConventionReview() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const { activeProjectId } = useProjects();
  const [filterText, setFilterText] = useState('');

  const conflictsQuery = useQuery({
    queryKey: queryKeys.conflicts(daemonUrl, activeProjectId),
    queryFn: () => conventionReviewService.getConflicts(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const resolveMutation = useMutation({
    mutationFn: (payload: ResolveConflictPayload) =>
      conventionReviewService.resolveConflict(activeProjectId!, payload),
    onSuccess: () => {
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.conflicts(daemonUrl, activeProjectId),
      });
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.projects(daemonUrl) });
    },
  });

  const legacyToggleMutation = useMutation({
    mutationFn: ({ path, isLegacy }: { path: string; isLegacy: boolean }) =>
      conventionReviewService.toggleLegacyIgnore(activeProjectId!, [path], isLegacy),
    onSuccess: () => {
      void appQueryClient.invalidateQueries({
        queryKey: queryKeys.conflicts(daemonUrl, activeProjectId),
      });
    },
  });

  const conflicts = conflictsQuery.data?.conflicts ?? [];
  const filteredFiles = (conflictsQuery.data?.files ?? []).filter((file) =>
    file.path.toLowerCase().includes(filterText.toLowerCase()),
  );

  return {
    activeProjectId,
    conflicts,
    filteredFiles,
    filterText,
    setFilterText,
    resolveConflict: resolveMutation.mutate,
    toggleLegacyIgnore: (path: string, isLegacy: boolean) =>
      legacyToggleMutation.mutate({ path, isLegacy }),
  };
}

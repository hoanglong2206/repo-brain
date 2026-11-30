import type { DirectoryMapDto, ProjectOverviewDto } from '@repo-brain/contracts';

export interface ProjectOverviewData {
  overview: ProjectOverviewDto | null;
  directoryMap: DirectoryMapDto | null;
}

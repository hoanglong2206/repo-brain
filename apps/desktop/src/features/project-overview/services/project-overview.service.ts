import { projectAnalysisService } from '@/lib/api/project-analysis.service';

export const projectOverviewService = {
  getOverview: projectAnalysisService.getOverview,
  getDirectoryMap: projectAnalysisService.getDirectoryMap,
};

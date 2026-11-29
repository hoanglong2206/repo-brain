import type { ProjectSummaryDto } from '@repo-brain/contracts';
import { MetricCard } from '@/component/shared';

export interface ProjectMetricsGridProps {
  project: ProjectSummaryDto;
}

export function ProjectMetricsGrid({ project }: ProjectMetricsGridProps) {
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
      <MetricCard label="Indexed Files" value={project.filesCount} />
      <MetricCard
        label="AST Symbols & Routes"
        value={project.symbolsCount}
        valueClassName="text-indigo-400"
      />
      <MetricCard
        label="Graph Edges"
        value={project.edgesCount}
        valueClassName="text-emerald-400"
      />
      <MetricCard
        label="Business Flows"
        value={project.flowsCount}
        valueClassName="text-amber-400"
      />
    </div>
  );
}

import { useMemo, useState } from 'react';
import type {
  ProjectInsightCategory,
  ProjectInsightDto,
  ProjectInsightPriority,
} from '@repo-brain/contracts';
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/component/ui';

const CATEGORY_LABELS: Record<ProjectInsightCategory, string> = {
  'analysis-coverage': 'Analysis coverage',
  'dependency-health': 'Dependency health',
  documentation: 'Documentation',
  structure: 'Structure',
  verification: 'Verification',
};

const PRIORITY_LABELS: Record<ProjectInsightPriority, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

const PRIORITY_VARIANTS: Record<
  ProjectInsightPriority,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  high: 'destructive',
  medium: 'secondary',
  low: 'outline',
};

export interface ImprovementPlanCardProps {
  insights: ProjectInsightDto[];
  isLoading: boolean;
  error: string | null;
}

export function ImprovementPlanCard({ insights, isLoading, error }: ImprovementPlanCardProps) {
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');

  const filteredInsights = useMemo(
    () =>
      insights.filter(
        (insight) =>
          (categoryFilter === 'all' || insight.category === categoryFilter) &&
          (priorityFilter === 'all' || insight.priority === priorityFilter),
      ),
    [categoryFilter, insights, priorityFilter],
  );

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold">Improvement Plan</CardTitle>
        <p className="text-xs text-muted-foreground">
          Suggestions are derived from indexed evidence and should be reviewed before acting.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Reviewing available project evidence...</p>
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">
            Could not load improvement suggestions: {error}
          </p>
        ) : insights.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No evidence-backed improvement suggestions were found in the current scan.
          </p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 text-xs text-muted-foreground">
                <span>Category</span>
                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger aria-label="Filter improvement suggestions by category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All categories</SelectItem>
                    {Object.entries(CATEGORY_LABELS).map(([category, label]) => (
                      <SelectItem key={category} value={category}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 text-xs text-muted-foreground">
                <span>Priority</span>
                <Select value={priorityFilter} onValueChange={setPriorityFilter}>
                  <SelectTrigger aria-label="Filter improvement suggestions by priority">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All priorities</SelectItem>
                    {Object.entries(PRIORITY_LABELS).map(([priority, label]) => (
                      <SelectItem key={priority} value={priority}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {filteredInsights.length > 0 ? (
              <ul className="space-y-3">
                {filteredInsights.map((insight) => (
                  <li key={insight.id} className="rounded-md border border-border p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold">{insight.title}</h3>
                      <Badge variant={PRIORITY_VARIANTS[insight.priority]}>
                        {PRIORITY_LABELS[insight.priority]} priority
                      </Badge>
                      <Badge variant="outline">{CATEGORY_LABELS[insight.category]}</Badge>
                      <Badge variant="outline">
                        {Math.round(insight.confidence * 100)}% confidence
                      </Badge>
                    </div>
                    <p className="mt-2 text-sm leading-5 text-muted-foreground">
                      {insight.rationale}
                    </p>
                    <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                      {insight.actions.map((action) => (
                        <li key={action}>{action}</li>
                      ))}
                    </ul>
                    {insight.evidencePaths.length > 0 ? (
                      <div className="mt-3">
                        <h4 className="text-xs font-medium text-muted-foreground">
                          Evidence paths
                        </h4>
                        <ul className="mt-1 flex flex-wrap gap-1.5">
                          {insight.evidencePaths.map((path) => (
                            <li
                              key={path}
                              className="break-all rounded bg-muted px-2 py-1 font-mono text-[10px]"
                            >
                              {path}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                No suggestions match the selected filters.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

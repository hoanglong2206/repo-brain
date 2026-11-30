import { Card, CardContent, CardHeader, CardTitle } from '@/component/ui';

export interface ArchitectureSummaryCardProps {
  summary: string | null;
  isLoading: boolean;
  error: string | null;
}

export function ArchitectureSummaryCard({
  summary,
  isLoading,
  error,
}: ArchitectureSummaryCardProps) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold">Architecture Overview</CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading project analysis...</p>
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">
            Could not load the project overview: {error}
          </p>
        ) : summary ? (
          <p className="whitespace-pre-wrap text-sm leading-6 text-foreground">{summary}</p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Run a full scan and compile the Context Pack to generate an architecture overview.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

import { Braces, FileCode2, GitBranch, TerminalSquare } from 'lucide-react';
import type { ProjectConventionsSummaryDto } from '@repo-brain/contracts';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';

export interface ConventionsCardProps {
  conventions: ProjectConventionsSummaryDto | null;
}

export function ConventionsCard({ conventions }: ConventionsCardProps) {
  if (!conventions) return null;

  return (
    <Card className="gap-4 py-5">
      <CardHeader className="pb-1">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Braces className="h-4 w-4 text-amber-400" />
          Code Naming, Logging &amp; Git Conventions
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Automatically inferred from indexed symbols, source logger usage, and Git history (0 LLM
          tokens).
        </p>
      </CardHeader>

      <CardContent className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <section className="space-y-2 rounded-lg border border-border/80 bg-background/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <FileCode2 className="h-3.5 w-3.5 text-sky-400" />
              Files &amp; Class Naming
            </span>
            <Badge variant="outline" className="text-[10px]">
              File: {conventions.fileNaming.style} ({Math.round(conventions.fileNaming.confidence * 100)}%)
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">{conventions.fileNaming.description}</p>
          <div className="space-y-1 pt-1 text-xs">
            <div>
              <span className="text-muted-foreground">Classes / Types: </span>
              <span className="font-medium text-foreground">{conventions.classNaming.style}</span>
            </div>
            {conventions.classNaming.dominantSuffixes.length > 0 ? (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {conventions.classNaming.dominantSuffixes.map((suffix) => (
                  <Badge key={suffix} variant="secondary" className="font-mono text-[10px]">
                    {suffix}
                  </Badge>
                ))}
              </div>
            ) : null}
            {conventions.classNaming.examples.length > 0 ? (
              <div className="truncate font-mono text-[11px] text-muted-foreground">
                e.g. {conventions.classNaming.examples.slice(0, 4).join(', ')}
              </div>
            ) : null}
          </div>
        </section>

        <section className="space-y-2 rounded-lg border border-border/80 bg-background/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Braces className="h-3.5 w-3.5 text-indigo-400" />
              Functions, Methods &amp; Hooks
            </span>
            <Badge variant="outline" className="text-[10px]">
              {conventions.functionNaming.style}
            </Badge>
          </div>
          {conventions.functionNaming.patterns.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {conventions.functionNaming.patterns.map((pattern) => (
                <Badge key={pattern} variant="secondary" className="text-[10px]">
                  {pattern}
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Standard camelCase functions &amp; methods</p>
          )}
          {conventions.functionNaming.examples.length > 0 ? (
            <div className="truncate font-mono text-[11px] text-muted-foreground">
              e.g. {conventions.functionNaming.examples.slice(0, 4).join(', ')}
            </div>
          ) : null}
        </section>

        <section className="space-y-2 rounded-lg border border-border/80 bg-background/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <TerminalSquare className="h-3.5 w-3.5 text-emerald-400" />
              Logging Pattern
            </span>
            <Badge variant="secondary" className="text-[10px]">
              {conventions.loggingConvention.library}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">{conventions.loggingConvention.style}</p>
          {conventions.loggingConvention.examples.length > 0 ? (
            <div className="space-y-1 rounded bg-slate-950/70 p-2 font-mono text-[10px] text-slate-300">
              {conventions.loggingConvention.examples.map((ex) => (
                <div key={ex} className="truncate" title={ex}>
                  {ex}
                </div>
              ))}
            </div>
          ) : null}
        </section>

        <section className="space-y-2 rounded-lg border border-border/80 bg-background/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <GitBranch className="h-3.5 w-3.5 text-violet-400" />
              Git Branch &amp; Commit Rules
            </span>
            {conventions.gitConventions.currentBranch ? (
              <Badge variant="outline" className="font-mono text-[10px]">
                HEAD: {conventions.gitConventions.currentBranch}
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-foreground">{conventions.gitConventions.commitFormat}</p>
          <div className="flex flex-wrap gap-1">
            {conventions.gitConventions.branchPatterns.slice(0, 4).map((pattern) => (
              <Badge key={pattern} variant="outline" className="font-mono text-[10px]">
                {pattern}
              </Badge>
            ))}
          </div>
          {conventions.gitConventions.sampleCommits.length > 0 ? (
            <div className="space-y-0.5 pt-0.5 text-[11px] text-muted-foreground">
              {conventions.gitConventions.sampleCommits.slice(0, 2).map((commit) => (
                <div key={commit} className="truncate font-mono">
                  • {commit}
                </div>
              ))}
            </div>
          ) : null}
        </section>
      </CardContent>
    </Card>
  );
}

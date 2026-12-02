import {
  Braces,
  Database,
  FileCode2,
  GitBranch,
  TerminalSquare,
} from 'lucide-react';
import type { ProjectConventionsSummaryDto } from '@repo-brain/contracts';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';

export interface ConventionsCardProps {
  conventions: ProjectConventionsSummaryDto | null;
}

export function ConventionsCard({ conventions }: ConventionsCardProps) {
  if (!conventions) return null;

  const migrationPatterns = conventions.migrationNaming?.patterns ?? [];
  const dbProfiles = conventions.dbNaming?.profiles ?? [];
  const envBranches = conventions.gitConventions.environmentBranches ?? [];

  return (
    <Card className="gap-4 py-5">
      <CardHeader className="pb-1">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Braces className="h-4 w-4 text-amber-400" />
          Code, Database &amp; Git Conventions
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Inferred statically from indexed symbols, SQL/migration files, logger calls, and Git
          history (0 LLM tokens).
        </p>
      </CardHeader>

      <CardContent className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <section className="space-y-2 rounded-lg border border-border/80 bg-background/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <FileCode2 className="h-3.5 w-3.5 text-sky-400" />
              Files &amp; Class Naming
            </span>
            <Badge variant="outline" className="text-[10px]">
              File: {conventions.fileNaming.style} (
              {Math.round(conventions.fileNaming.confidence * 100)}%)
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Braces className="h-3.5 w-3.5 text-indigo-400" />
              Functions, Methods &amp; Tests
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
            <p className="text-xs text-muted-foreground">
              Standard camelCase functions &amp; methods
            </p>
          )}
          {conventions.extraNaming ? (
            <div className="space-y-1 pt-1 text-[11px] text-muted-foreground">
              <div>
                <span className="font-medium text-foreground">Constants/Enums: </span>
                {conventions.extraNaming.constantStyle}
              </div>
              <div>
                <span className="font-medium text-foreground">Tests: </span>
                {conventions.extraNaming.testStyle}
              </div>
              <div>
                <span className="font-medium text-foreground">API Routes: </span>
                {conventions.extraNaming.apiRouteStyle}
              </div>
            </div>
          ) : null}
        </section>

        <section className="space-y-2.5 rounded-lg border border-border/80 bg-background/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Database className="h-3.5 w-3.5 text-fuchsia-400" />
              DB &amp; Migration Conventions
            </span>
            {conventions.dbNaming ? (
              <Badge variant="outline" className="text-[10px]">
                Tables: {conventions.dbNaming.tableStyle}
              </Badge>
            ) : null}
          </div>

          {migrationPatterns.length > 0 ? (
            <div className="space-y-1.5">
              {migrationPatterns.slice(0, 3).map((pat) => (
                <div
                  key={pat.pattern}
                  className="rounded border border-border/60 bg-slate-950/45 px-2.5 py-1.5 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-mono font-medium text-fuchsia-300">{pat.pattern}</code>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {pat.count} files
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                    e.g. {pat.examples.join(', ')}
                  </div>
                </div>
              ))}
            </div>
          ) : conventions.migrationNaming ? (
            <p className="text-xs text-muted-foreground">{conventions.migrationNaming.style}</p>
          ) : null}

          {dbProfiles.length > 0 ? (
            <div className="space-y-1 pt-0.5">
              {dbProfiles.slice(0, 3).map((prof) => (
                <div
                  key={prof.engineOrSchema}
                  className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground"
                >
                  <span className="font-medium text-foreground">
                    {prof.engineOrSchema} ({prof.tableCount}):
                  </span>
                  <span className="font-mono text-[10px]">
                    Tables {prof.tableStyle} · Cols {prof.columnStyle}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </section>

        <section className="space-y-2 rounded-lg border border-border/80 bg-background/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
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

        <section className="space-y-3 rounded-lg border border-border/80 bg-background/40 p-3.5 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <GitBranch className="h-3.5 w-3.5 text-violet-400" />
              Git Branch &amp; Commit Rules
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {conventions.gitConventions.currentBranch ? (
                <Badge variant="outline" className="font-mono text-[10px]">
                  HEAD: {conventions.gitConventions.currentBranch}
                </Badge>
              ) : null}
              {envBranches.map((env) => (
                <Badge
                  key={env}
                  className="border-violet-800/60 bg-violet-950/50 font-mono text-[10px] text-violet-200"
                >
                  env: {env}
                </Badge>
              ))}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="min-w-0 space-y-2 rounded-md border border-border/60 bg-slate-950/40 p-3">
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Branch Naming Structure
                </div>
                <p className="text-xs text-foreground">
                  {conventions.gitConventions.branchStructureSummary ??
                    conventions.gitConventions.branchPatterns.join(', ')}
                </p>
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {conventions.gitConventions.branchPatterns.map((pattern) => (
                    <Badge
                      key={pattern}
                      variant="outline"
                      className="max-w-full whitespace-normal break-all font-mono text-[10px]"
                    >
                      {pattern}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="space-y-1 border-t border-border/50 pt-2">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Commit Message Format
                </div>
                <p className="text-xs font-medium text-foreground">
                  {conventions.gitConventions.commitFormat}
                </p>
                {conventions.gitConventions.commitTypes.length > 0 ? (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {conventions.gitConventions.commitTypes.map((type) => (
                      <Badge key={type} variant="secondary" className="font-mono text-[10px]">
                        {type}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="min-w-0 space-y-1.5 rounded-md border border-border/60 bg-slate-950/60 p-3">
              <div className="text-[11px] font-medium text-muted-foreground">
                Recent Commit Examples ({conventions.gitConventions.sampleCommits.length})
              </div>
              {conventions.gitConventions.sampleCommits.length > 0 ? (
                <div className="space-y-1 font-mono text-[11px] text-slate-300">
                  {conventions.gitConventions.sampleCommits.slice(0, 4).map((commit) => (
                    <div key={commit} className="truncate" title={commit}>
                      • {commit}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No commits found in git history.</p>
              )}
            </div>
          </div>
        </section>
      </CardContent>
    </Card>
  );
}

import { Archive, ShieldCheck } from 'lucide-react';
import type { ArchitectureHygieneDto } from '@repo-brain/contracts';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';

export interface ArchitectureHygieneCardProps {
  hygiene: ArchitectureHygieneDto | null | undefined;
}

export function ArchitectureHygieneCard({ hygiene }: ArchitectureHygieneCardProps) {
  if (
    !hygiene ||
    (hygiene.autoResolvedConflictsCount === 0 && hygiene.autoIsolatedLegacyFilesCount === 0)
  ) {
    return null;
  }

  return (
    <Card className="gap-4 py-5">
      <CardHeader className="pb-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Auto Architecture Hygiene
          </CardTitle>
          <div className="flex flex-wrap gap-1.5">
            {hygiene.autoResolvedConflictsCount > 0 ? (
              <Badge variant="secondary">
                {hygiene.autoResolvedConflictsCount} standards auto-enforced
              </Badge>
            ) : null}
            {hygiene.autoIsolatedLegacyFilesCount > 0 ? (
              <Badge variant="outline">
                {hygiene.autoIsolatedLegacyFilesCount} legacy/dead files isolated
              </Badge>
            ) : null}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Automatically cleaned during scan so App 2 receives consistent patterns and skips dead or
          deprecated files (0 manual setup).
        </p>
      </CardHeader>

      <CardContent className="space-y-3">
        {hygiene.guardrails.length > 0 ? (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {hygiene.guardrails.map((rule) => (
              <div
                key={rule.id}
                className="space-y-1 rounded-lg border border-border/80 bg-background/40 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">{rule.preferredPattern}</span>
                  <Badge variant="outline" className="text-[10px]">
                    {rule.resolution === 'mark_legacy_ignore' ? 'legacy ignored' : 'dominant'}
                  </Badge>
                </div>
                <p className="text-muted-foreground">
                  Avoid copying: <span className="line-through">{rule.avoidPattern}</span>
                </p>
              </div>
            ))}
          </div>
        ) : null}

        {hygiene.isolatedLegacyFiles.length > 0 ? (
          <details className="text-xs text-muted-foreground">
            <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
              <Archive className="h-3.5 w-3.5 text-amber-400" />
              Isolated legacy/dead modules excluded from App 2 ({hygiene.autoIsolatedLegacyFilesCount})
            </summary>
            <ul className="mt-2 space-y-1 pl-5">
              {hygiene.isolatedLegacyFiles.map((item) => (
                <li key={item.path} className="font-mono text-[11px]">
                  <span className="text-foreground">{item.path}</span>{' '}
                  <span className="text-muted-foreground">— {item.reason}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}

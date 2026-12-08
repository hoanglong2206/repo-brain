import { Database, Plug, Target } from 'lucide-react';
import type { ProjectBusinessCapabilitiesDto } from '@repo-brain/contracts';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';

export interface ProjectCapabilitiesCardProps {
  capabilities: ProjectBusinessCapabilitiesDto | null | undefined;
}

export function ProjectCapabilitiesCard({ capabilities }: ProjectCapabilitiesCardProps) {
  if (!capabilities) return null;

  return (
    <Card className="gap-4 py-5">
      <CardHeader className="pb-1">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Target className="h-4 w-4 text-emerald-400" />
          What This Project Does
        </CardTitle>
        <p className="text-sm text-foreground">{capabilities.headline}</p>
      </CardHeader>

      <CardContent className="space-y-4">
        {capabilities.capabilities.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {capabilities.capabilities.map((cap) => (
              <section
                key={cap.domain}
                className="space-y-2 rounded-lg border border-border/80 bg-background/40 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">{cap.label}</span>
                  <div className="flex gap-1">
                    {cap.apiCount > 0 ? <Badge variant="outline">{cap.apiCount} API</Badge> : null}
                    {cap.uiCount > 0 ? <Badge variant="outline">{cap.uiCount} UI</Badge> : null}
                    {cap.backgroundCount > 0 ? (
                      <Badge variant="outline">{cap.backgroundCount} Job</Badge>
                    ) : null}
                  </div>
                </div>
                {cap.actions.length > 0 ? (
                  <ul className="list-inside list-disc text-xs text-muted-foreground">
                    {cap.actions.slice(0, 5).map((action) => (
                      <li key={action}>{action}</li>
                    ))}
                  </ul>
                ) : null}
                {cap.tables.length > 0 ? (
                  <p className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                    <Database className="h-3 w-3" />
                    {cap.tables.map((table) => (
                      <code key={table} className="rounded bg-muted px-1">
                        {table}
                      </code>
                    ))}
                  </p>
                ) : null}
              </section>
            ))}
          </div>
        ) : null}

        {capabilities.externalIntegrations.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Plug className="h-3.5 w-3.5 text-sky-400" />
            {capabilities.externalIntegrations.map((name) => (
              <Badge key={name} variant="secondary">
                {name}
              </Badge>
            ))}
          </div>
        ) : null}

        {capabilities.readmeHighlights.length > 0 ? (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium text-foreground">
              README highlights
            </summary>
            <ul className="mt-1 list-inside list-disc">
              {capabilities.readmeHighlights.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}

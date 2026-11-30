import type { TechnologyCategory, TechnologyProfileDto } from '@repo-brain/contracts';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';

const CATEGORY_LABELS: Record<TechnologyCategory, string> = {
  language: 'Languages',
  framework: 'Frameworks',
  database: 'Data & DB',
  'build-tool': 'Build tools',
  'package-manager': 'Package managers',
};

const CATEGORY_ORDER: TechnologyCategory[] = [
  'language',
  'framework',
  'database',
  'build-tool',
  'package-manager',
];

export interface TechnologyProfileCardProps {
  profile: TechnologyProfileDto | null;
}

export function TechnologyProfileCard({ profile }: TechnologyProfileCardProps) {
  if (!profile) {
    return (
      <Card>
        <CardContent className="py-5 text-sm text-muted-foreground">
          Run a full scan to detect languages, frameworks, build tools, and package managers.
        </CardContent>
      </Card>
    );
  }

  const findingsByCategory = new Map(
    CATEGORY_ORDER.map((category) => [
      category,
      profile.findings.filter((finding) => finding.category === category),
    ]),
  );

  return (
    <Card className="py-5 gap-3">
      <CardHeader className="flex flex-row items-start justify-between gap-3 pb-1">
        <div>
          <CardTitle className="text-sm font-semibold">Detected Technology Profile</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {profile.sourceFilesCount} source files detected · {profile.parserSupportedFilesCount}{' '}
            currently parsed for AST symbols
          </p>
        </div>
        <Badge variant="outline">Scanned {new Date(profile.detectedAt).toLocaleString()}</Badge>
      </CardHeader>

      <CardContent className="space-y-4">
        {CATEGORY_ORDER.map((category) => {
          const findings = findingsByCategory.get(category) ?? [];
          if (findings.length === 0) return null;

          return (
            <section key={category} className="space-y-2">
              <h3 className="text-xs font-medium text-muted-foreground">
                {CATEGORY_LABELS[category]}
              </h3>
              <div className="flex flex-wrap gap-2">
                {findings.map((finding) => (
                  <div
                    key={`${finding.category}:${finding.name}`}
                    className="min-w-52 rounded-lg border border-border bg-background/60 px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium text-foreground">{finding.name}</span>
                      <Badge variant="outline">{Math.round(finding.confidence * 100)}%</Badge>
                      {finding.fileCount !== undefined ? (
                        <Badge variant="secondary">{finding.fileCount} files</Badge>
                      ) : null}
                      {finding.category === 'language' ? (
                        <Badge variant={finding.parserSupported ? 'default' : 'outline'}>
                          {finding.parserSupported ? 'AST supported' : 'Detection only'}
                        </Badge>
                      ) : null}
                    </div>
                    <div className="mt-1 space-y-0.5">
                      {finding.evidencePaths.slice(0, 3).map((path) => (
                        <div
                          key={path}
                          className="truncate font-mono text-[10px] text-muted-foreground"
                          title={path}
                        >
                          {path}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })}

        {profile.findings.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No supported source languages or technology manifests were detected.
          </p>
        ) : null}

        {profile.warnings.length > 0 ? (
          <div className="space-y-1 rounded-md border border-amber-800/60 bg-amber-950/20 p-3">
            <h3 className="text-xs font-medium text-amber-200">Detection warnings</h3>
            {profile.warnings.map((warning) => (
              <p key={warning} className="text-xs text-amber-100/80">
                {warning}
              </p>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

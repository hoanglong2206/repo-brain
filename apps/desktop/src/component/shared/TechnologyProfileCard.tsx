import { Layers3, Sparkles } from 'lucide-react';
import type {
  ProjectArchetype,
  TechnologyCategory,
  TechnologyProfileDto,
} from '@repo-brain/contracts';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';

const CATEGORY_LABELS: Record<TechnologyCategory, string> = {
  language: 'Languages',
  framework: 'Frameworks & Runtimes',
  database: 'Databases',
  orm: 'ORM / Data Access',
  'ui-library': 'UI & Visualization',
  testing: 'Testing',
  'build-tool': 'Build Tools',
  'package-manager': 'Package Managers',
};

const CATEGORY_ORDER: TechnologyCategory[] = [
  'framework',
  'database',
  'orm',
  'ui-library',
  'build-tool',
  'package-manager',
  'testing',
  'language',
];

const ARCHETYPE_BADGE_STYLES: Record<ProjectArchetype, string> = {
  frontend: 'border-sky-700/70 bg-sky-950/60 text-sky-300',
  backend: 'border-emerald-700/70 bg-emerald-950/60 text-emerald-300',
  fullstack: 'border-indigo-700/70 bg-indigo-950/60 text-indigo-300',
  monorepo: 'border-violet-700/70 bg-violet-950/60 text-violet-300',
  desktop: 'border-cyan-700/70 bg-cyan-950/60 text-cyan-300',
  cli: 'border-amber-700/70 bg-amber-950/60 text-amber-300',
  library: 'border-slate-700 bg-slate-900 text-slate-300',
  unknown: 'border-border bg-muted/40 text-muted-foreground',
};

const SUBROLE_LABELS: Record<string, { label: string; style: string }> = {
  frontend: { label: 'Frontend UI', style: 'border-sky-800/60 bg-sky-950/40 text-sky-300' },
  backend: { label: 'Backend API', style: 'border-emerald-800/60 bg-emerald-950/40 text-emerald-300' },
  desktop: { label: 'Desktop Shell', style: 'border-cyan-800/60 bg-cyan-950/40 text-cyan-300' },
  cli: { label: 'CLI', style: 'border-amber-800/60 bg-amber-950/40 text-amber-300' },
  database: { label: 'Database Layer', style: 'border-fuchsia-800/60 bg-fuchsia-950/40 text-fuchsia-300' },
  library: { label: 'Shared Libraries', style: 'border-slate-700 bg-slate-900/70 text-slate-300' },
};

const LANGUAGE_BAR_COLORS = [
  'bg-indigo-500',
  'bg-emerald-500',
  'bg-sky-500',
  'bg-amber-500',
  'bg-violet-500',
  'bg-rose-500',
];

export interface TechnologyProfileCardProps {
  profile: TechnologyProfileDto | null;
}

export function TechnologyProfileCard({ profile }: TechnologyProfileCardProps) {
  if (!profile) {
    return (
      <Card>
        <CardContent className="py-5 text-sm text-muted-foreground">
          Run a full scan to classify project type, purpose, languages, frameworks, and databases.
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
  const languageFindings = (findingsByCategory.get('language') ?? [])
    .slice()
    .sort((a, b) => (b.fileCount ?? 0) - (a.fileCount ?? 0));
  const totalLangFiles = Math.max(
    1,
    languageFindings.reduce((acc, item) => acc + (item.fileCount ?? 0), 0),
  );
  const classification = profile.classification;

  return (
    <Card className="gap-4 py-5">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-1">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Layers3 className="h-4 w-4 text-indigo-400" />
            Project Classification &amp; Technology Stack
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {profile.sourceFilesCount} source files detected · {profile.parserSupportedFilesCount}{' '}
            indexed by AST extractors
          </p>
        </div>
        <Badge variant="outline">Scanned {new Date(profile.detectedAt).toLocaleString()}</Badge>
      </CardHeader>

      <CardContent className="space-y-5">
        {classification ? (
          <div className="space-y-3 rounded-lg border border-indigo-900/50 bg-indigo-950/15 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={ARCHETYPE_BADGE_STYLES[classification.archetype]}>
                {classification.archetypeLabel}
              </Badge>
              <Badge variant="outline" className="text-[11px]">
                {Math.round(classification.confidence * 100)}% confidence
              </Badge>
              {classification.subRoles.map((role) => {
                const badge = SUBROLE_LABELS[role];
                return (
                  <Badge key={role} variant="outline" className={badge?.style}>
                    {badge?.label ?? role}
                  </Badge>
                );
              })}
            </div>

            <div className="flex items-start gap-2 text-sm leading-relaxed text-foreground">
              <Sparkles className="mt-1 h-4 w-4 shrink-0 text-indigo-400" />
              <p>{classification.purposeSummary}</p>
            </div>

            {classification.primaryStack.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="mr-1 text-[11px] font-medium text-muted-foreground">
                  Core Stack:
                </span>
                {classification.primaryStack.map((item) => (
                  <Badge key={item} variant="secondary" className="text-xs">
                    {item}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {languageFindings.length > 0 ? (
          <section className="space-y-2">
            <h3 className="text-xs font-medium text-muted-foreground">Language Distribution</h3>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted/60">
              {languageFindings.map((lang, idx) => {
                const count = lang.fileCount ?? 0;
                const pct = (count / totalLangFiles) * 100;
                if (pct <= 0) return null;
                return (
                  <div
                    key={lang.name}
                    className={LANGUAGE_BAR_COLORS[idx % LANGUAGE_BAR_COLORS.length]}
                    style={{ width: `${Math.max(pct, 2)}%` }}
                    title={`${lang.name}: ${count} files (${Math.round(pct)}%)`}
                  />
                );
              })}
            </div>
            <div className="flex flex-wrap gap-3 pt-0.5 text-xs">
              {languageFindings.map((lang, idx) => {
                const count = lang.fileCount ?? 0;
                const pct = Math.round((count / totalLangFiles) * 100);
                return (
                  <div key={lang.name} className="flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-full ${LANGUAGE_BAR_COLORS[idx % LANGUAGE_BAR_COLORS.length]}`}
                    />
                    <span className="font-medium text-foreground">{lang.name}</span>
                    <span className="text-muted-foreground">
                      {pct}% ({count})
                    </span>
                    <Badge
                      variant={lang.parserSupported ? 'secondary' : 'outline'}
                      className="h-4 px-1.5 text-[10px]"
                    >
                      {lang.parserSupported ? 'AST' : 'Meta'}
                    </Badge>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {CATEGORY_ORDER.filter((category) => category !== 'language').map((category) => {
            const findings = findingsByCategory.get(category) ?? [];
            if (findings.length === 0) return null;

            return (
              <section
                key={category}
                className="space-y-2 rounded-lg border border-border/80 bg-background/40 p-3"
              >
                <h3 className="text-xs font-medium text-muted-foreground">
                  {CATEGORY_LABELS[category]}
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {findings.map((finding) => (
                    <Badge
                      key={`${finding.category}:${finding.name}`}
                      variant="secondary"
                      className="gap-1.5 px-2.5 py-1 text-xs"
                      title={finding.evidencePaths.slice(0, 3).join(', ')}
                    >
                      <span>{finding.name}</span>
                      <span className="text-[10px] text-muted-foreground">
                        {Math.round(finding.confidence * 100)}%
                      </span>
                    </Badge>
                  ))}
                </div>
              </section>
            );
          })}
        </div>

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

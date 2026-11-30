import { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, Input } from '@/component/ui';

export interface DomainGlossaryCardProps {
  glossary: Record<string, string>;
}

export function DomainGlossaryCard({ glossary }: DomainGlossaryCardProps) {
  const [query, setQuery] = useState('');
  const entries = useMemo(
    () =>
      Object.entries(glossary)
        .filter(([term, definition]) =>
          `${term} ${definition}`.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .sort(([left], [right]) => left.localeCompare(right)),
    [glossary, query],
  );

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold">Domain Glossary</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {Object.keys(glossary).length > 0 ? (
          <>
            <Input
              aria-label="Search domain glossary"
              placeholder="Search terms..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {entries.length > 0 ? (
              <dl className="grid gap-3 sm:grid-cols-2">
                {entries.map(([term, definition]) => (
                  <div key={term} className="rounded-md border border-border p-3">
                    <dt className="text-sm font-medium">{term}</dt>
                    <dd className="mt-1 text-xs leading-5 text-muted-foreground">{definition}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">
                No glossary entries match this search.
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            No domain terms have been compiled for this project yet.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

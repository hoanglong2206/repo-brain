import { useState } from 'react';
import { Database, Maximize2, Table2 } from 'lucide-react';
import type { DbEntityDto, TechnologyProfileDto } from '@repo-brain/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';
import { DbDiagramDialog } from './DbDiagramDialog';

export interface DatabaseOverviewCardProps {
  dbEntities: DbEntityDto[];
  technologyProfile: TechnologyProfileDto | null;
}

export function DatabaseOverviewCard({
  dbEntities,
  technologyProfile,
}: DatabaseOverviewCardProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedTable, setSelectedTable] = useState<string | null>(null);

  const dbFindings =
    technologyProfile?.findings.filter(
      (f) => f.category === 'database' || f.category === 'orm',
    ) ?? [];
  const dbEngines = dbFindings.map((f) => f.name);
  const totalRelations = dbEntities.reduce((acc, e) => acc + e.relations.length, 0);

  const handleOpenTable = (tableName?: string): void => {
    setSelectedTable(tableName ?? dbEntities[0]?.tableName ?? null);
    setDialogOpen(true);
  };

  return (
    <>
      <Card className="gap-3 py-5">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-1">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Database className="h-4 w-4 text-fuchsia-400" />
              Database &amp; Schema Intelligence
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {dbEntities.length > 0
                ? `${dbEntities.length} tables and ${totalRelations} foreign-key relations extracted statically.`
                : dbEngines.length > 0
                  ? 'Database drivers/ORMs detected in manifests; no static table schemas extracted.'
                  : 'No database engine or schema files detected in this repository.'}
            </p>
          </div>
          {dbEntities.length > 0 ? (
            <Button size="sm" onClick={() => handleOpenTable()}>
              <Maximize2 className="h-3.5 w-3.5" />
              Open DB Diagram
            </Button>
          ) : null}
        </CardHeader>

        <CardContent className="space-y-3">
          {dbEngines.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">Detected Engine / ORM:</span>
              {dbFindings.map((finding) => (
                <Badge
                  key={`${finding.category}:${finding.name}`}
                  className="border-fuchsia-800/60 bg-fuchsia-950/50 text-fuchsia-200"
                >
                  {finding.name}
                </Badge>
              ))}
            </div>
          ) : null}

          {dbEntities.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {dbEntities.slice(0, 18).map((entity) => (
                <button
                  key={`${entity.schemaName}:${entity.tableName}`}
                  type="button"
                  onClick={() => handleOpenTable(entity.tableName)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background/60 px-2.5 py-1 font-mono text-xs text-foreground transition hover:border-fuchsia-500/60 hover:bg-fuchsia-950/25"
                >
                  <Table2 className="h-3 w-3 text-fuchsia-400" />
                  <span>{entity.tableName}</span>
                  <span className="text-[10px] text-muted-foreground">
                    ({entity.columns.length})
                  </span>
                </button>
              ))}
              {dbEntities.length > 18 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => handleOpenTable()}
                >
                  +{dbEntities.length - 18} more tables...
                </Button>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {dialogOpen ? (
        <DbDiagramDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          entities={dbEntities}
          dbEngines={dbEngines}
          initialTableName={selectedTable}
        />
      ) : null}
    </>
  );
}

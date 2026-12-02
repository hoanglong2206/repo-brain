import { useMemo, useState } from 'react';
import { Database, Search } from 'lucide-react';
import type { BusinessFlowDto, DbEntityDto } from '@repo-brain/contracts';
import { Badge, Card, CardContent, Input } from '@/component/ui';

type FlowCategoryFilter = 'all' | 'api' | 'ui' | 'verified';

export interface FlowSidebarProps {
  flows: BusinessFlowDto[];
  dbEntities: DbEntityDto[];
  activeFlowId: string | undefined;
  onSelectFlow: (flowId: string) => void;
  onInspectDbEntity: (entity: DbEntityDto) => void;
}

export function FlowSidebar({
  flows,
  dbEntities,
  activeFlowId,
  onSelectFlow,
  onInspectDbEntity,
}: FlowSidebarProps) {
  const [filterText, setFilterText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<FlowCategoryFilter>('all');

  const counts = useMemo(() => {
    let api = 0;
    let ui = 0;
    let verified = 0;
    for (const flow of flows) {
      if (flow.name.startsWith('API Flow:')) api += 1;
      if (flow.name.startsWith('UI Flow:')) ui += 1;
      if (flow.verified) verified += 1;
    }
    return { api, ui, verified };
  }, [flows]);

  const filteredFlows = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return flows.filter((flow) => {
      if (categoryFilter === 'api' && !flow.name.startsWith('API Flow:')) return false;
      if (categoryFilter === 'ui' && !flow.name.startsWith('UI Flow:')) return false;
      if (categoryFilter === 'verified' && !flow.verified) return false;
      if (!q) return true;
      return (
        flow.name.toLowerCase().includes(q) ||
        flow.domain.toLowerCase().includes(q) ||
        flow.summary.toLowerCase().includes(q)
      );
    });
  }, [flows, filterText, categoryFilter]);

  const filterChips: Array<{ id: FlowCategoryFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: flows.length },
    { id: 'api', label: 'API', count: counts.api },
    { id: 'ui', label: 'UI', count: counts.ui },
    { id: 'verified', label: 'Verified', count: counts.verified },
  ];

  return (
    <Card className="flex h-[500px] min-w-0 flex-col overflow-hidden py-4 lg:col-span-4">
      <CardContent className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto px-4">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              Flows ({filteredFlows.length}/{flows.length})
            </h2>
          </div>

          {flows.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {filterChips.map((chip) => {
                if (chip.id !== 'all' && chip.count === 0) return null;
                const active = categoryFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setCategoryFilter(chip.id)}
                    className={`rounded-full border px-2 py-0.5 text-[10px] transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-950/60 text-indigo-200'
                        : 'border-border text-muted-foreground hover:border-slate-500'
                    }`}
                  >
                    {chip.label} ({chip.count})
                  </button>
                );
              })}
            </div>
          ) : null}

          {flows.length > 4 ? (
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                className="h-8 pl-8 text-xs"
                placeholder="Filter flows or routes..."
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
              />
            </div>
          ) : null}

          <div className="space-y-2">
            {filteredFlows.map((flow) => (
              <button
                key={flow.id}
                type="button"
                onClick={() => onSelectFlow(flow.id)}
                className={`w-full min-w-0 cursor-pointer overflow-hidden rounded-lg border p-3 text-left transition ${
                  flow.id === activeFlowId
                    ? 'border-indigo-500 bg-indigo-950/40'
                    : 'border-border bg-background/60 hover:border-slate-600'
                }`}
              >
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <span className="min-w-0 flex-1 break-words text-xs font-semibold leading-snug text-foreground">
                    {flow.name}
                  </span>
                  <Badge
                    variant={flow.verified ? 'default' : 'secondary'}
                    className={`shrink-0 text-[10px] ${
                      flow.verified
                        ? 'border-emerald-800 bg-emerald-950/70 text-emerald-300'
                        : ''
                    }`}
                  >
                    {flow.verified ? 'Verified' : `${flow.pathNodes.length} steps`}
                  </Badge>
                </div>
                <p className="mt-1.5 line-clamp-2 break-all text-[11px] leading-relaxed text-muted-foreground">
                  {flow.summary}
                </p>
              </button>
            ))}

            {filteredFlows.length === 0 ? (
              <div className="py-4 text-center text-xs text-muted-foreground">
                No flows match {filterText ? `"${filterText}"` : 'this filter'}.
              </div>
            ) : null}
          </div>
        </div>

        <div className="border-t border-border pt-3">
          <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Database className="h-3.5 w-3.5 text-emerald-400" />
            Extracted DB Entities ({dbEntities.length})
          </h3>
          <div className="space-y-1.5">
            {dbEntities.map((db) => (
              <button
                key={db.tableName}
                type="button"
                onClick={() => onInspectDbEntity(db)}
                className="w-full min-w-0 cursor-pointer overflow-hidden rounded border border-border bg-background/60 px-2.5 py-1.5 text-left text-xs transition hover:border-emerald-600"
              >
                <div className="truncate font-mono text-emerald-300">
                  {db.schemaName}.{db.tableName}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {db.columns.length} cols, {db.relations.length} rels
                </div>
              </button>
            ))}
            {dbEntities.length === 0 ? (
              <div className="text-[11px] text-muted-foreground">
                No Prisma, SQL, Drizzle, or JPA schema entities detected.
              </div>
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

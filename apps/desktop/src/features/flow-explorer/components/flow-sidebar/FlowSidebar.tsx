import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { BusinessFlowDto } from '@repo-brain/contracts';
import { Badge, Card, CardContent, Input } from '@/component/ui';

type FlowCategoryFilter = 'all' | 'api' | 'ui';

export interface FlowSidebarProps {
  flows: BusinessFlowDto[];
  activeFlowId: string | undefined;
  onSelectFlow: (flowId: string) => void;
}

export function FlowSidebar({
  flows,
  activeFlowId,
  onSelectFlow,
}: FlowSidebarProps) {
  const [filterText, setFilterText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<FlowCategoryFilter>('all');

  const counts = useMemo(() => {
    let api = 0;
    let ui = 0;
    for (const flow of flows) {
      if (flow.name.startsWith('API Flow:')) api += 1;
      if (flow.name.startsWith('UI Flow:')) ui += 1;
    }
    return { api, ui };
  }, [flows]);

  const filteredFlows = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return flows.filter((flow) => {
      if (categoryFilter === 'api' && !flow.name.startsWith('API Flow:')) return false;
      if (categoryFilter === 'ui' && !flow.name.startsWith('UI Flow:')) return false;
      if (!q) return true;
      return (
        flow.name.toLowerCase().includes(q) ||
        flow.domain.toLowerCase().includes(q) ||
        flow.summary.toLowerCase().includes(q) ||
        flow.pathNodes.some((node) => node.toLowerCase().includes(q))
      );
    });
  }, [flows, filterText, categoryFilter]);

  const filterChips: Array<{ id: FlowCategoryFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: flows.length },
    { id: 'api', label: 'API Flows', count: counts.api },
    { id: 'ui', label: 'UI Flows', count: counts.ui },
  ];

  return (
    <Card className="flex h-[540px] min-w-0 flex-col overflow-hidden py-4 lg:col-span-4">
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

          {flows.length > 3 ? (
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                className="h-8 pl-8 text-xs"
                placeholder="Filter by route, controller, service, or table..."
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
              />
            </div>
          ) : null}

          <div className="space-y-2">
            {filteredFlows.map((flow) => {
              const hasDbStep = flow.pathNodes.some((n) => n.startsWith('db::'));
              return (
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
                    <div className="flex shrink-0 items-center gap-1">
                      {hasDbStep ? (
                        <Badge className="border-emerald-800/70 bg-emerald-950/60 px-1.5 text-[9px] text-emerald-300">
                          DB
                        </Badge>
                      ) : null}
                      <Badge variant="secondary" className="px-1.5 text-[10px]">
                        {flow.pathNodes.length} steps
                      </Badge>
                    </div>
                  </div>
                  <p className="mt-1.5 line-clamp-2 break-all text-[11px] leading-relaxed text-muted-foreground">
                    {flow.pathNodes
                      .map((n) => (n.startsWith('route::') || n.startsWith('db::') ? n : n.split('/').pop() ?? n))
                      .join(' → ')}
                  </p>
                </button>
              );
            })}

            {filteredFlows.length === 0 ? (
              <div className="py-4 text-center text-xs text-muted-foreground">
                No flows match {filterText ? `"${filterText}"` : 'this filter'}.
              </div>
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

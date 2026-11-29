import { Database } from 'lucide-react';
import type { BusinessFlowDto, DbEntityDto } from '@repo-brain/contracts';
import { Badge, Card, CardContent } from '@/component/ui';

export interface FlowSidebarProps {
  flows: BusinessFlowDto[];
  dbEntities: DbEntityDto[];
  activeFlowId: string | undefined;
  onSelectFlow: (flowId: string) => void;
}

export function FlowSidebar({
  flows,
  dbEntities,
  activeFlowId,
  onSelectFlow,
}: FlowSidebarProps) {
  return (
    <Card className="max-h-[540px] overflow-y-auto py-5 lg:col-span-4">
      <CardContent className="space-y-4">
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">Flows ({flows.length})</h2>
          <div className="space-y-2">
            {flows.map((flow) => (
              <button
                key={flow.id}
                onClick={() => onSelectFlow(flow.id)}
                className={`w-full cursor-pointer rounded-lg border p-3 text-left transition ${
                  flow.id === activeFlowId
                    ? 'border-indigo-500 bg-indigo-950/40'
                    : 'border-border bg-background/60 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">{flow.name}</span>
                  <Badge
                    variant={flow.verified ? 'default' : 'secondary'}
                    className={
                      flow.verified
                        ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800'
                        : undefined
                    }
                  >
                    {flow.verified ? 'Verified' : flow.domain}
                  </Badge>
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{flow.summary}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-border pt-3">
          <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Database className="h-3.5 w-3.5 text-emerald-400" />
            Extracted DB Entities ({dbEntities.length})
          </h3>
          <div className="space-y-1.5">
            {dbEntities.map((db) => (
              <div
                key={db.tableName}
                className="rounded border border-border bg-background/60 px-2.5 py-1.5 text-xs"
              >
                <div className="font-mono text-emerald-300">
                  {db.schemaName}.{db.tableName}
                </div>
                <div className="text-muted-foreground">
                  {db.columns.length} cols, {db.relations.length} rels
                </div>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

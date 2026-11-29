import { Code2, Database, FileCode2, X } from 'lucide-react';
import type { SymbolNodeDto } from '@repo-brain/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';
import type { InspectedNodeInfo } from '../../types';

export interface NodeInspectorCardProps {
  inspectedNode: InspectedNodeInfo | null;
  symbols: SymbolNodeDto[];
  isLoadingSymbols: boolean;
  onClose: () => void;
}

export function NodeInspectorCard({
  inspectedNode,
  symbols,
  isLoadingSymbols,
  onClose,
}: NodeInspectorCardProps) {
  if (!inspectedNode) {
    return (
      <Card className="py-4">
        <CardContent className="text-xs text-muted-foreground">
          Click any graph node or DB entity in the sidebar to inspect exported symbols, signatures,
          or table schema.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="py-4 gap-3">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-1">
        <div className="flex min-w-0 items-center gap-2">
          {inspectedNode.kind === 'db' ? (
            <Database className="h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <FileCode2 className="h-4 w-4 shrink-0 text-indigo-400" />
          )}
          <CardTitle className="truncate font-mono text-xs font-semibold">
            {inspectedNode.filePath ?? inspectedNode.label}
          </CardTitle>
          <Badge variant="outline">{inspectedNode.kind}</Badge>
        </div>
        <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close inspector">
          <X className="h-3.5 w-3.5" />
        </Button>
      </CardHeader>

      <CardContent className="space-y-3 text-xs">
        {inspectedNode.kind === 'db' && inspectedNode.dbEntity ? (
          <>
            <div className="space-y-1">
              <div className="font-semibold text-foreground">
                Columns ({inspectedNode.dbEntity.columns.length})
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {inspectedNode.dbEntity.columns.map((column) => (
                  <div
                    key={column.name}
                    className="flex items-center justify-between rounded border border-border bg-background/60 px-2.5 py-1"
                  >
                    <span className="font-mono text-foreground">{column.name}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-muted-foreground">{column.type}</span>
                      {column.isPrimaryKey ? <Badge variant="secondary">PK</Badge> : null}
                      {column.nullable ? <Badge variant="outline">null</Badge> : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {inspectedNode.dbEntity.relations.length > 0 ? (
              <div className="space-y-1">
                <div className="font-semibold text-foreground">
                  Relations ({inspectedNode.dbEntity.relations.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {inspectedNode.dbEntity.relations.map((rel) => (
                    <Badge key={`${rel.field}-${rel.targetTable}`} variant="outline">
                      {rel.field} -&gt; {rel.targetTable} ({rel.kind})
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        ) : inspectedNode.kind === 'file' ? (
          isLoadingSymbols ? (
            <div className="text-muted-foreground">Loading extracted AST symbols...</div>
          ) : symbols.length === 0 ? (
            <div className="text-muted-foreground">
              No extracted symbols found for {inspectedNode.filePath}.
            </div>
          ) : (
            <div className="max-h-56 space-y-1.5 overflow-y-auto">
              {symbols.map((sym) => (
                <div
                  key={sym.id}
                  className="rounded border border-border bg-background/60 px-2.5 py-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-mono text-foreground">
                      <Code2 className="h-3.5 w-3.5 text-indigo-400" />
                      <span className="font-semibold">{sym.name}</span>
                      <Badge variant="secondary">{sym.kind}</Badge>
                      {sym.exported ? <Badge variant="outline">exported</Badge> : null}
                    </div>
                    <span className="text-muted-foreground">
                      L{sym.startLine}-{sym.endLine}
                    </span>
                  </div>
                  <div className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                    {sym.signature}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="text-muted-foreground">
            Logical node identifier: <code className="text-foreground">{inspectedNode.label}</code>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

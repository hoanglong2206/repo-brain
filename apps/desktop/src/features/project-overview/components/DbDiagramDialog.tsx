import { useMemo, useState } from 'react';
import { ArrowRight, Database, KeyRound, Search, Table2 } from 'lucide-react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import type { DbEntityDto } from '@repo-brain/contracts';
import {
  Badge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
} from '@/component/ui';

interface DbTableNodeData extends Record<string, unknown> {
  entity: DbEntityDto;
  selected: boolean;
}

function DbTableNode({ data }: NodeProps<Node<DbTableNodeData>>) {
  const { entity, selected } = data;
  const pkCols = entity.columns.filter((c) => c.isPrimaryKey).map((c) => c.name);

  return (
    <div
      className={`min-w-48 max-w-60 rounded-lg border px-3 py-2.5 shadow-md transition ${
        selected
          ? 'border-indigo-400 bg-indigo-950/90 text-foreground ring-2 ring-indigo-500/40'
          : 'border-slate-700 bg-slate-900/95 text-slate-200 hover:border-slate-500'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-indigo-400" />
      <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Table2 className="h-3.5 w-3.5 shrink-0 text-fuchsia-400" />
          <span className="truncate font-mono text-xs font-semibold">{entity.tableName}</span>
        </div>
        <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
          {entity.schemaName}
        </span>
      </div>
      <div className="mt-1.5 space-y-1 text-[11px] text-muted-foreground">
        {pkCols.length > 0 ? (
          <div className="flex items-center gap-1 font-mono text-[10px] text-amber-300">
            <KeyRound className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">{pkCols.join(', ')}</span>
          </div>
        ) : null}
        <div className="flex items-center justify-between text-[10px]">
          <span>{entity.columns.length} columns</span>
          <span>{entity.relations.length} relations</span>
        </div>
      </div>
      <Handle type="source" position={Position.Right} className="!bg-emerald-400" />
    </div>
  );
}

const DB_NODE_TYPES = {
  dbTable: DbTableNode,
};

export interface DbDiagramDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entities: DbEntityDto[];
  dbEngines: string[];
  initialTableName?: string | null;
}

export function DbDiagramDialog({
  open,
  onOpenChange,
  entities,
  dbEngines,
  initialTableName = null,
}: DbDiagramDialogProps) {
  const [search, setSearch] = useState('');
  const [selectedTableName, setSelectedTableName] = useState<string | null>(initialTableName);

  const filteredEntities = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entities;
    return entities.filter(
      (entity) =>
        entity.tableName.toLowerCase().includes(q) ||
        entity.schemaName.toLowerCase().includes(q) ||
        entity.columns.some((col) => col.name.toLowerCase().includes(q)),
    );
  }, [entities, search]);

  const activeEntity =
    entities.find((e) => e.tableName === selectedTableName) ??
    filteredEntities[0] ??
    entities[0] ??
    null;

  const { nodes, edges } = useMemo(
    () => buildDbDiagramGraph(filteredEntities, activeEntity?.tableName ?? null),
    [filteredEntities, activeEntity?.tableName],
  );

  const incomingRelations = useMemo(() => {
    if (!activeEntity) return [];
    const targetLower = activeEntity.tableName.toLowerCase();
    return entities.flatMap((source) =>
      source.relations
        .filter((rel) => rel.targetTable.toLowerCase() === targetLower)
        .map((rel) => ({
          sourceTable: source.tableName,
          field: rel.field,
          kind: rel.kind,
        })),
    );
  }, [entities, activeEntity]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[84vh] max-w-6xl flex-col gap-4 sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <Database className="h-5 w-5 text-fuchsia-400" />
            Database Schema Diagram
            <Badge variant="secondary">{entities.length} tables</Badge>
            {dbEngines.map((engine) => (
              <Badge key={engine} variant="outline" className="text-xs">
                {engine}
              </Badge>
            ))}
          </DialogTitle>
          <DialogDescription>
            Click any table node on the diagram or sidebar to inspect its columns, primary keys,
            and foreign-key relationships.
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[220px_minmax(0,1fr)_320px]">
          <aside className="flex min-h-0 flex-col gap-2 rounded-lg border border-border bg-background/50 p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search table or column..."
                className="h-8 pl-8 text-xs"
              />
            </div>
            <div className="min-h-0 flex-1 space-y-1 overflow-auto pr-1">
              {filteredEntities.map((entity) => {
                const isSelected = activeEntity?.tableName === entity.tableName;
                return (
                  <button
                    key={`${entity.schemaName}:${entity.tableName}`}
                    type="button"
                    onClick={() => setSelectedTableName(entity.tableName)}
                    className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                      isSelected
                        ? 'bg-indigo-950/70 text-indigo-200 ring-1 ring-indigo-500/50'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    <span className="truncate font-mono">{entity.tableName}</span>
                    <Badge variant="outline" className="h-4 shrink-0 px-1.5 text-[10px]">
                      {entity.columns.length}
                    </Badge>
                  </button>
                );
              })}
            </div>
          </aside>

          <div className="min-h-[320px] overflow-hidden rounded-lg border border-border bg-slate-950/60">
            {nodes.length > 0 ? (
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={DB_NODE_TYPES}
                fitView
                fitViewOptions={{ padding: 0.25 }}
                onNodeClick={(_event, node) => {
                  const data = node.data as DbTableNodeData | undefined;
                  if (data?.entity) {
                    setSelectedTableName(data.entity.tableName);
                  }
                }}
              >
                <Background color="#1e293b" gap={18} />
                <Controls />
                <MiniMap nodeColor="#c026d3" maskColor="rgba(2,6,23,0.78)" />
              </ReactFlow>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                No tables match your filter.
              </div>
            )}
          </div>

          <section className="flex min-h-0 flex-col gap-3 overflow-auto rounded-lg border border-border bg-background/50 p-3.5">
            {activeEntity ? (
              <>
                <div className="space-y-1 border-b border-border pb-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="truncate font-mono text-sm font-semibold text-foreground">
                      {activeEntity.tableName}
                    </h3>
                    <Badge variant="outline">{activeEntity.schemaName}</Badge>
                  </div>
                  {activeEntity.mappedSymbolId ? (
                    <p className="break-all font-mono text-[10px] text-muted-foreground">
                      {activeEntity.mappedSymbolId}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-medium text-muted-foreground">
                    Columns ({activeEntity.columns.length})
                  </h4>
                  {activeEntity.columns.length > 0 ? (
                    <div className="space-y-1.5">
                      {activeEntity.columns.map((col) => (
                        <div
                          key={col.name}
                          className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-card/60 px-2.5 py-1.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            {col.isPrimaryKey ? (
                              <KeyRound className="h-3 w-3 shrink-0 text-amber-400" />
                            ) : null}
                            <span className="truncate font-mono font-medium text-foreground">
                              {col.name}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <span className="font-mono text-[11px] text-sky-300">{col.type}</span>
                            {col.isPrimaryKey ? (
                              <Badge className="h-4 border-amber-700/70 bg-amber-950/60 px-1 text-[9px] text-amber-300">
                                PK
                              </Badge>
                            ) : null}
                            <Badge variant="outline" className="h-4 px-1 text-[9px]">
                              {col.nullable ? 'NULL' : 'NOT NULL'}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">No columns parsed for table.</p>
                  )}
                </div>

                {activeEntity.relations.length > 0 || incomingRelations.length > 0 ? (
                  <div className="space-y-2 border-t border-border pt-2.5">
                    <h4 className="text-xs font-medium text-muted-foreground">Relationships</h4>
                    <div className="space-y-1 text-xs">
                      {activeEntity.relations.map((rel, idx) => (
                        <button
                          key={`${rel.field}-${rel.targetTable}-${idx}`}
                          type="button"
                          onClick={() => setSelectedTableName(rel.targetTable)}
                          className="flex w-full items-center justify-between gap-2 rounded border border-border/60 bg-card/40 px-2 py-1 text-left hover:border-indigo-500/60"
                        >
                          <span className="flex items-center gap-1 font-mono text-[11px]">
                            <span>{rel.field}</span>
                            <ArrowRight className="h-3 w-3 text-indigo-400" />
                            <span className="text-indigo-300">{rel.targetTable}</span>
                          </span>
                          <Badge variant="outline" className="h-4 px-1 text-[9px]">
                            {rel.kind}
                          </Badge>
                        </button>
                      ))}
                      {incomingRelations.map((rel, idx) => (
                        <button
                          key={`in-${rel.sourceTable}-${rel.field}-${idx}`}
                          type="button"
                          onClick={() => setSelectedTableName(rel.sourceTable)}
                          className="flex w-full items-center justify-between gap-2 rounded border border-border/60 bg-card/40 px-2 py-1 text-left hover:border-emerald-500/60"
                        >
                          <span className="truncate font-mono text-[11px] text-emerald-300">
                            ← {rel.sourceTable}.{rel.field}
                          </span>
                          <Badge variant="outline" className="h-4 px-1 text-[9px]">
                            {rel.kind}
                          </Badge>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Select a table to inspect columns.</p>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function buildDbDiagramGraph(
  entities: DbEntityDto[],
  selectedTableName: string | null,
): { nodes: Node<DbTableNodeData>[]; edges: Edge[] } {
  const columnsPerRow = Math.max(2, Math.ceil(Math.sqrt(entities.length || 1)));
  const xSpacing = 290;
  const ySpacing = 145;

  const tableSet = new Set(entities.map((e) => e.tableName.toLowerCase()));
  const tableNameByLower = new Map(entities.map((e) => [e.tableName.toLowerCase(), e.tableName]));

  const nodes: Node<DbTableNodeData>[] = entities.map((entity, index) => {
    const col = index % columnsPerRow;
    const row = Math.floor(index / columnsPerRow);
    return {
      id: entity.tableName,
      type: 'dbTable',
      position: { x: col * xSpacing, y: row * ySpacing },
      data: {
        entity,
        selected: entity.tableName === selectedTableName,
      },
    };
  });

  const edges: Edge[] = [];
  for (const entity of entities) {
    entity.relations.forEach((rel, idx) => {
      const targetLower = rel.targetTable.toLowerCase();
      if (!tableSet.has(targetLower) || targetLower === entity.tableName.toLowerCase()) return;
      const targetId = tableNameByLower.get(targetLower) ?? rel.targetTable;
      edges.push({
        id: `${entity.tableName}->${targetId}:${rel.field}:${idx}`,
        source: entity.tableName,
        target: targetId,
        label: rel.field,
        animated: entity.tableName === selectedTableName || targetId === selectedTableName,
        markerEnd: { type: MarkerType.ArrowClosed, color: '#a855f7' },
        style: {
          stroke:
            entity.tableName === selectedTableName || targetId === selectedTableName
              ? '#c084fc'
              : '#475569',
          strokeWidth: 1.5,
        },
        labelStyle: { fill: '#cbd5e1', fontSize: 10 },
      });
    });
  }

  return { nodes, edges };
}

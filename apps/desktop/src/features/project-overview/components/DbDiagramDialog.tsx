import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Database,
  Focus,
  GitFork,
  KeyRound,
  LayoutGrid,
  Search,
  Table2,
} from 'lucide-react';
import dagre from 'dagre';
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
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
} from '@/component/ui';

type DiagramScopeMode = 'focused' | 'connected' | 'catalog';

interface DbTableNodeData extends Record<string, unknown> {
  entity: DbEntityDto;
  selected: boolean;
}

function DbTableNode({ data }: NodeProps<Node<DbTableNodeData>>) {
  const { entity, selected } = data;
  const pkCols = entity.columns.filter((c) => c.isPrimaryKey).map((c) => c.name);

  return (
    <div
      className={`w-[242px] rounded-lg border px-3 py-2.5 shadow-md transition ${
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
  const [scopeMode, setScopeMode] = useState<DiagramScopeMode>('focused');
  const [selectedPrefix, setSelectedPrefix] = useState<string>('ALL');

  const prefixGroups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entity of entities) {
      const prefix = extractTablePrefix(entity.tableName);
      counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [entities]);

  const filteredSidebarEntities = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entities.filter((entity) => {
      if (selectedPrefix !== 'ALL' && extractTablePrefix(entity.tableName) !== selectedPrefix) {
        return false;
      }
      if (!q) return true;
      return (
        entity.tableName.toLowerCase().includes(q) ||
        entity.schemaName.toLowerCase().includes(q) ||
        entity.columns.some((col) => col.name.toLowerCase().includes(q))
      );
    });
  }, [entities, search, selectedPrefix]);

  const activeEntity =
    entities.find((e) => e.tableName === selectedTableName) ??
    filteredSidebarEntities[0] ??
    entities[0] ??
    null;

  const focusedEntities = useMemo(
    () =>
      activeEntity
        ? collectConnectedNeighborhood(entities, activeEntity.tableName, 16)
        : [],
    [entities, activeEntity],
  );

  const connectedEntities = useMemo(
    () => collectConnectedEntities(entities, selectedPrefix === 'ALL' ? null : selectedPrefix, 32),
    [entities, selectedPrefix],
  );

  const diagramEntities = scopeMode === 'focused' ? focusedEntities : connectedEntities;

  const { nodes, edges } = useMemo(
    () => buildDagreDbDiagramGraph(diagramEntities, activeEntity?.tableName ?? null),
    [diagramEntities, activeEntity?.tableName],
  );

  const groupedCatalog = useMemo(() => {
    const map = new Map<string, DbEntityDto[]>();
    for (const entity of filteredSidebarEntities) {
      const prefix = extractTablePrefix(entity.tableName);
      const list = map.get(prefix) ?? [];
      list.push(entity);
      map.set(prefix, list);
    }
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [filteredSidebarEntities]);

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
      <DialogContent className="flex h-[86vh] max-w-6xl flex-col gap-3 sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <Database className="h-5 w-5 text-fuchsia-400" />
            Database Schema Diagram
            <Badge variant="secondary">{entities.length} tables</Badge>
            {dbEngines.slice(0, 4).map((engine) => (
              <Badge key={engine} variant="outline" className="text-xs">
                {engine}
              </Badge>
            ))}
          </DialogTitle>
          <DialogDescription>
            Inspect table columns and foreign-key relationships without overlapping graph clutter.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-background/40 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant={scopeMode === 'focused' ? 'default' : 'outline'}
              className="h-7 px-2.5 text-xs"
              onClick={() => setScopeMode('focused')}
            >
              <Focus className="h-3.5 w-3.5" />
              Focused Relations ({focusedEntities.length})
            </Button>
            <Button
              size="sm"
              variant={scopeMode === 'connected' ? 'default' : 'outline'}
              className="h-7 px-2.5 text-xs"
              onClick={() => setScopeMode('connected')}
            >
              <GitFork className="h-3.5 w-3.5" />
              Connected ER ({connectedEntities.length})
            </Button>
            <Button
              size="sm"
              variant={scopeMode === 'catalog' ? 'default' : 'outline'}
              className="h-7 px-2.5 text-xs"
              onClick={() => setScopeMode('catalog')}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Grouped Catalog ({filteredSidebarEntities.length})
            </Button>
          </div>

          {prefixGroups.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setSelectedPrefix('ALL')}
                className={`rounded-full border px-2 py-0.5 text-[10px] transition ${
                  selectedPrefix === 'ALL'
                    ? 'border-fuchsia-500 bg-fuchsia-950/60 text-fuchsia-200'
                    : 'border-border text-muted-foreground hover:border-slate-500'
                }`}
              >
                All ({entities.length})
              </button>
              {prefixGroups.slice(0, 6).map(([prefix, count]) => (
                <button
                  key={prefix}
                  type="button"
                  onClick={() => setSelectedPrefix(prefix)}
                  className={`rounded-full border px-2 py-0.5 font-mono text-[10px] transition ${
                    selectedPrefix === prefix
                      ? 'border-fuchsia-500 bg-fuchsia-950/60 text-fuchsia-200'
                      : 'border-border text-muted-foreground hover:border-slate-500'
                  }`}
                >
                  {prefix}_* ({count})
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[230px_minmax(0,1fr)_320px]">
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
              {filteredSidebarEntities.map((entity) => {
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
            {scopeMode === 'catalog' ? (
              <div className="h-full space-y-5 overflow-auto p-4">
                {groupedCatalog.map(([prefix, group]) => (
                  <section key={prefix} className="space-y-2">
                    <div className="flex items-center justify-between border-b border-border/60 pb-1">
                      <h4 className="font-mono text-xs font-semibold text-fuchsia-300">
                        {prefix}_* ({group.length} tables)
                      </h4>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {group.map((entity) => {
                        const isSelected = activeEntity?.tableName === entity.tableName;
                        const pkCols = entity.columns.filter((c) => c.isPrimaryKey);
                        return (
                          <button
                            key={`${entity.schemaName}:${entity.tableName}`}
                            type="button"
                            onClick={() => setSelectedTableName(entity.tableName)}
                            onDoubleClick={() => {
                              setSelectedTableName(entity.tableName);
                              setScopeMode('focused');
                            }}
                            className={`flex flex-col gap-1 rounded-lg border p-2.5 text-left transition ${
                              isSelected
                                ? 'border-indigo-400 bg-indigo-950/50'
                                : 'border-border/80 bg-slate-900/70 hover:border-slate-500'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-mono text-xs font-semibold text-foreground">
                                {entity.tableName}
                              </span>
                              <Badge variant="outline" className="h-4 shrink-0 px-1 text-[9px]">
                                {entity.columns.length} cols · {entity.relations.length} rels
                              </Badge>
                            </div>
                            {pkCols.length > 0 ? (
                              <div className="flex items-center gap-1 font-mono text-[10px] text-amber-300">
                                <KeyRound className="h-2.5 w-2.5 shrink-0" />
                                <span className="truncate">
                                  PK: {pkCols.map((c) => c.name).join(', ')}
                                </span>
                              </div>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            ) : nodes.length > 0 ? (
              <ReactFlow
                key={`${scopeMode}-${activeEntity?.tableName ?? ''}-${selectedPrefix}-${nodes.length}`}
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
              <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-sm text-muted-foreground">
                <p>
                  {scopeMode === 'connected'
                    ? 'No foreign-key relationships were found for the active filter.'
                    : 'No tables match your filter.'}
                </p>
                {scopeMode === 'connected' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setScopeMode('catalog')}
                  >
                    Switch to Grouped Catalog
                  </Button>
                ) : null}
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
                  {scopeMode === 'catalog' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="mt-1 h-7 w-full text-xs"
                      onClick={() => setScopeMode('focused')}
                    >
                      <Focus className="h-3 w-3" />
                      View Relations Diagram
                    </Button>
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
                    <h4 className="text-xs font-medium text-muted-foreground">
                      Relationships ({activeEntity.relations.length + incomingRelations.length})
                    </h4>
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

function extractTablePrefix(tableName: string): string {
  const upper = tableName.toUpperCase();
  const idx = upper.indexOf('_');
  if (idx > 0 && idx <= 8) return upper.slice(0, idx);
  return 'CORE';
}

function collectConnectedNeighborhood(
  entities: DbEntityDto[],
  centerTableName: string,
  limit: number,
): DbEntityDto[] {
  const byLower = new Map(entities.map((e) => [e.tableName.toLowerCase(), e]));
  const centerLower = centerTableName.toLowerCase();
  const center = byLower.get(centerLower);
  if (!center) return entities.slice(0, limit);

  const selected = new Map<string, DbEntityDto>([[centerLower, center]]);

  for (const rel of center.relations) {
    const target = byLower.get(rel.targetTable.toLowerCase());
    if (target && selected.size < limit) {
      selected.set(target.tableName.toLowerCase(), target);
    }
  }

  for (const candidate of entities) {
    if (selected.size >= limit) break;
    if (candidate.relations.some((rel) => rel.targetTable.toLowerCase() === centerLower)) {
      selected.set(candidate.tableName.toLowerCase(), candidate);
    }
  }

  return [...selected.values()];
}

function collectConnectedEntities(
  entities: DbEntityDto[],
  prefixFilter: string | null,
  limit: number,
): DbEntityDto[] {
  const byLower = new Map(entities.map((e) => [e.tableName.toLowerCase(), e]));
  const connected = new Map<string, DbEntityDto>();

  for (const entity of entities) {
    if (prefixFilter && extractTablePrefix(entity.tableName) !== prefixFilter) continue;
    for (const rel of entity.relations) {
      const target = byLower.get(rel.targetTable.toLowerCase());
      if (target && target.tableName.toLowerCase() !== entity.tableName.toLowerCase()) {
        connected.set(entity.tableName.toLowerCase(), entity);
        connected.set(target.tableName.toLowerCase(), target);
      }
    }
  }

  return [...connected.values()].slice(0, limit);
}

function buildDagreDbDiagramGraph(
  entities: DbEntityDto[],
  selectedTableName: string | null,
): { nodes: Node<DbTableNodeData>[]; edges: Edge[] } {
  if (entities.length === 0) return { nodes: [], edges: [] };

  const tableSet = new Set(entities.map((e) => e.tableName.toLowerCase()));
  const tableNameByLower = new Map(entities.map((e) => [e.tableName.toLowerCase(), e.tableName]));

  const edges: Edge[] = [];
  const showLabels = entities.length <= 20;

  for (const entity of entities) {
    entity.relations.forEach((rel, idx) => {
      const targetLower = rel.targetTable.toLowerCase();
      if (!tableSet.has(targetLower) || targetLower === entity.tableName.toLowerCase()) return;
      const targetId = tableNameByLower.get(targetLower) ?? rel.targetTable;
      const isHighlighted =
        entity.tableName === selectedTableName || targetId === selectedTableName;
      edges.push({
        id: `${entity.tableName}->${targetId}:${rel.field}:${idx}`,
        source: entity.tableName,
        target: targetId,
        label: showLabels ? rel.field : undefined,
        animated: isHighlighted,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: isHighlighted ? '#c084fc' : '#64748b',
        },
        style: {
          stroke: isHighlighted ? '#c084fc' : '#475569',
          strokeWidth: isHighlighted ? 2 : 1.25,
          opacity: isHighlighted || !selectedTableName ? 0.95 : 0.5,
        },
        labelStyle: { fill: '#e2e8f0', fontSize: 10 },
      });
    });
  }

  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'LR', nodesep: 42, ranksep: 120 });

  for (const entity of entities) {
    g.setNode(entity.tableName, { width: 242, height: 88 });
  }
  for (const edge of edges) {
    g.setEdge(edge.source, edge.target);
  }
  dagre.layout(g);

  const nodes: Node<DbTableNodeData>[] = entities.map((entity) => {
    const pos = g.node(entity.tableName) ?? { x: 0, y: 0 };
    return {
      id: entity.tableName,
      type: 'dbTable',
      position: { x: pos.x - 121, y: pos.y - 44 },
      data: {
        entity,
        selected: entity.tableName === selectedTableName,
      },
    };
  });

  return { nodes, edges };
}

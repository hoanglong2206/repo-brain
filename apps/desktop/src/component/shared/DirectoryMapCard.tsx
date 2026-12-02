import { useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, Folder, GitCommitHorizontal, Layers } from 'lucide-react';
import type {
  ArchitectureLayer,
  DirectoryDependencyFlowDto,
  DirectoryMapDto,
  DirectoryMapNodeDto,
} from '@repo-brain/contracts';
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/component/ui';

interface DirectoryTreeNode extends DirectoryMapNodeDto {
  children: DirectoryTreeNode[];
}

const LAYER_STYLES: Record<ArchitectureLayer, string> = {
  presentation: 'border-sky-800/70 bg-sky-950/50 text-sky-300',
  application: 'border-indigo-800/70 bg-indigo-950/50 text-indigo-300',
  domain: 'border-emerald-800/70 bg-emerald-950/50 text-emerald-300',
  infrastructure: 'border-violet-800/70 bg-violet-950/50 text-violet-300',
  data: 'border-fuchsia-800/70 bg-fuchsia-950/50 text-fuchsia-300',
  shared: 'border-amber-800/70 bg-amber-950/50 text-amber-300',
  tooling: 'border-slate-700 bg-slate-900 text-slate-300',
  unknown: 'border-border bg-muted/40 text-muted-foreground',
};

export interface DirectoryMapCardProps {
  directoryMap: DirectoryMapDto | null;
  isLoading: boolean;
  error: string | null;
}

export function DirectoryMapCard({ directoryMap, isLoading, error }: DirectoryMapCardProps) {
  const [query, setQuery] = useState('');
  const [layerFilter, setLayerFilter] = useState<ArchitectureLayer | 'all'>('all');
  const [selectedPath, setSelectedPath] = useState('.');
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set(['.']));

  const directories = useMemo(
    () => directoryMap?.directories ?? [],
    [directoryMap?.directories],
  );
  const dependencies = useMemo(
    () => directoryMap?.dependencies ?? [],
    [directoryMap?.dependencies],
  );

  const layerCounts = useMemo(() => {
    const counts = new Map<ArchitectureLayer, number>();
    for (const dir of directories) {
      const layer = dir.layer ?? 'unknown';
      counts.set(layer, (counts.get(layer) ?? 0) + 1);
    }
    return counts;
  }, [directories]);

  const tree = useMemo(() => buildDirectoryTree(directories), [directories]);
  const filteredTree = useMemo(
    () => filterDirectoryTree(tree, query.trim().toLowerCase(), layerFilter),
    [tree, query, layerFilter],
  );

  const selectedNode =
    directories.find((directory) => directory.path === selectedPath) ??
    directories.find((directory) => directory.path === '.') ??
    null;

  const toggleExpanded = (path: string): void => {
    setExpandedPaths((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <Card className="py-5 gap-3">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Layers className="h-4 w-4 text-emerald-400" />
          Architecture Directory Structure &amp; Dependency Flow
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Understand each folder&apos;s functional responsibility, architectural layer, and
          cross-module dependency direction without file-level clutter.
        </p>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Analyzing module architecture...</p>
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">
            Could not load the directory map: {error}
          </p>
        ) : !directoryMap || directoryMap.indexedFilesCount === 0 ? (
          <p className="text-sm text-muted-foreground">
            Run a full scan to map directories, architecture layers, and dependencies.
          </p>
        ) : (
          <Tabs defaultValue="layers" className="space-y-4">
            <TabsList className="h-auto flex-wrap gap-1 p-1">
              <TabsTrigger value="layers" className="text-xs">
                Folders &amp; Layers ({directoryMap.directoryCount})
              </TabsTrigger>
              <TabsTrigger value="flows" className="text-xs">
                Module Dependency Flows ({dependencies.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="layers" className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLayerFilter('all')}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                    layerFilter === 'all'
                      ? 'border-indigo-500 bg-indigo-950/60 text-indigo-200'
                      : 'border-border text-muted-foreground hover:border-slate-500'
                  }`}
                >
                  All Layers ({directories.length})
                </button>
                {([...layerCounts.entries()] as Array<[ArchitectureLayer, number]>).map(
                  ([layer, count]) => (
                    <button
                      key={layer}
                      type="button"
                      onClick={() => setLayerFilter(layer)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] capitalize transition ${
                        layerFilter === layer
                          ? LAYER_STYLES[layer]
                          : 'border-border text-muted-foreground hover:border-slate-500'
                      }`}
                    >
                      {layer} ({count})
                    </button>
                  ),
                )}
              </div>

              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,1.05fr)]">
                <section aria-label="Directory tree" className="min-w-0 space-y-3">
                  <Input
                    aria-label="Search directories"
                    placeholder="Filter folders by path or role..."
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  <div className="max-h-96 overflow-auto rounded-md border border-border p-2">
                    <DirectoryTreeList
                      nodes={filteredTree}
                      depth={0}
                      query={query.trim()}
                      layerFilter={layerFilter}
                      selectedPath={selectedNode?.path ?? null}
                      expandedPaths={expandedPaths}
                      onSelect={setSelectedPath}
                      onToggle={toggleExpanded}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {directoryMap.directoryCount} folders · {directoryMap.indexedFilesCount} indexed
                    files · {dependencies.length} cross-folder dependency links
                  </p>
                </section>

                {selectedNode ? (
                  <DirectoryDetails
                    node={selectedNode}
                    dependencies={dependencies}
                    onSelectDir={(path) => {
                      setSelectedPath(path);
                      setExpandedPaths((prev) => new Set([...prev, path]));
                    }}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">No folder matches this filter.</p>
                )}
              </div>
            </TabsContent>

            <TabsContent value="flows">
              {dependencies.length === 0 ? (
                <p className="rounded-md border border-border p-4 text-xs text-muted-foreground">
                  No cross-folder import or call dependencies were indexed yet. Run Full Scan to
                  link cross-module edges.
                </p>
              ) : (
                <div className="max-h-[420px] space-y-2 overflow-auto pr-1">
                  {dependencies.slice(0, 60).map((dep) => (
                    <div
                      key={`${dep.sourceDir}->${dep.targetDir}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/50 px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2 font-mono">
                        <span className="truncate font-medium text-indigo-300">{dep.sourceDir}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate font-medium text-emerald-300">
                          {dep.targetDir}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {dep.edgeTypes.map((type) => (
                          <Badge key={type} variant="outline" className="text-[10px]">
                            {type}
                          </Badge>
                        ))}
                        <Badge variant="secondary" className="text-[10px]">
                          {dep.edgeCount} links
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        )}
      </CardContent>
    </Card>
  );
}

function DirectoryTreeList({
  nodes,
  depth,
  query,
  layerFilter,
  selectedPath,
  expandedPaths,
  onSelect,
  onToggle,
}: {
  nodes: DirectoryTreeNode[];
  depth: number;
  query: string;
  layerFilter: ArchitectureLayer | 'all';
  selectedPath: string | null;
  expandedPaths: Set<string>;
  onSelect: (path: string) => void;
  onToggle: (path: string) => void;
}) {
  if (nodes.length === 0) {
    return <p className="px-2 py-1 text-xs text-muted-foreground">No folders match this filter.</p>;
  }

  return (
    <ul className="space-y-0.5">
      {nodes.map((node) => {
        const hasChildren = node.children.length > 0;
        const isExpanded =
          query.length > 0 || layerFilter !== 'all' || expandedPaths.has(node.path);
        const isSelected = selectedPath === node.path;
        const layer = node.layer ?? 'unknown';

        return (
          <li key={node.path}>
            <div className="flex items-center gap-1" style={{ paddingLeft: depth * 14 }}>
              {hasChildren ? (
                <button
                  type="button"
                  aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${node.path}`}
                  aria-expanded={isExpanded}
                  className="rounded p-1 text-muted-foreground hover:bg-muted"
                  onClick={() => onToggle(node.path)}
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-6 shrink-0" />
              )}
              <button
                type="button"
                className={`flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-muted ${
                  isSelected ? 'bg-muted text-foreground' : 'text-muted-foreground'
                }`}
                title={`${node.path} — ${node.purpose}`}
                onClick={() => onSelect(node.path)}
              >
                <Folder className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate font-medium">
                  {node.path === '.' ? 'Project root' : directoryName(node.path)}
                </span>
                {layer !== 'unknown' ? (
                  <Badge
                    variant="outline"
                    className={`ml-auto h-4 shrink-0 px-1.5 text-[10px] capitalize ${LAYER_STYLES[layer]}`}
                  >
                    {layer}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="ml-auto h-4 shrink-0 px-1.5 text-[10px]">
                    {node.totalFileCount}
                  </Badge>
                )}
              </button>
            </div>
            {hasChildren && isExpanded ? (
              <DirectoryTreeList
                nodes={node.children}
                depth={depth + 1}
                query={query}
                layerFilter={layerFilter}
                selectedPath={selectedPath}
                expandedPaths={expandedPaths}
                onSelect={onSelect}
                onToggle={onToggle}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function DirectoryDetails({
  node,
  dependencies,
  onSelectDir,
}: {
  node: DirectoryMapNodeDto;
  dependencies: DirectoryDependencyFlowDto[];
  onSelectDir: (path: string) => void;
}) {
  const layer = node.layer ?? 'unknown';
  const outgoing = dependencies.filter((d) => d.sourceDir === node.path).slice(0, 6);
  const incoming = dependencies.filter((d) => d.targetDir === node.path).slice(0, 6);

  return (
    <section className="min-w-0 space-y-4 rounded-md border border-border bg-background/35 p-4">
      <div className="space-y-1.5">
        <p className="break-all font-mono text-xs text-muted-foreground">{node.path}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={LAYER_STYLES[layer]}>
            Layer: {node.layerLabel ?? layer}
          </Badge>
          <Badge variant="secondary" className="capitalize">
            Role: {node.purposeCategory}
          </Badge>
          <Badge variant="outline">{node.totalFileCount} files</Badge>
        </div>
        <p className="pt-1 text-sm leading-relaxed text-foreground">{node.purpose}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 rounded-md border border-border/70 bg-card/50 p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <GitCommitHorizontal className="h-3.5 w-3.5 text-indigo-400" />
            Depends On ({outgoing.length})
          </div>
          {outgoing.length > 0 ? (
            <ul className="space-y-1">
              {outgoing.map((dep) => (
                <li key={dep.targetDir}>
                  <button
                    type="button"
                    onClick={() => onSelectDir(dep.targetDir)}
                    className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-0.5 text-left font-mono text-[11px] text-indigo-300 hover:bg-muted"
                  >
                    <span className="truncate">→ {dep.targetDir}</span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {dep.edgeCount}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-muted-foreground">No outgoing module dependencies</p>
          )}
        </div>

        <div className="space-y-1.5 rounded-md border border-border/70 bg-card/50 p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <GitCommitHorizontal className="h-3.5 w-3.5 text-emerald-400" />
            Used By ({incoming.length})
          </div>
          {incoming.length > 0 ? (
            <ul className="space-y-1">
              {incoming.map((dep) => (
                <li key={dep.sourceDir}>
                  <button
                    type="button"
                    onClick={() => onSelectDir(dep.sourceDir)}
                    className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-0.5 text-left font-mono text-[11px] text-emerald-300 hover:bg-muted"
                  >
                    <span className="truncate">← {dep.sourceDir}</span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {dep.edgeCount}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-muted-foreground">Top-level entry or leaf folder</p>
          )}
        </div>
      </div>

      <CountGroup title="Module Roles" counts={node.roleCounts} />
      <CountGroup title="Languages" counts={node.languageCounts} />
    </section>
  );
}

function CountGroup({ title, counts }: { title: string; counts: Record<string, number> }) {
  const entries = Object.entries(counts).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return null;

  return (
    <div>
      <h4 className="mb-1 text-xs font-medium text-muted-foreground">{title}</h4>
      <div className="flex flex-wrap gap-1.5">
        {entries.map(([name, count]) => (
          <Badge key={name} variant="secondary">
            {name}: {count}
          </Badge>
        ))}
      </div>
    </div>
  );
}

function buildDirectoryTree(directories: DirectoryMapNodeDto[]): DirectoryTreeNode[] {
  const nodes = new Map<string, DirectoryTreeNode>(
    directories.map((directory): [string, DirectoryTreeNode] => [
      directory.path,
      { ...directory, children: [] },
    ]),
  );

  for (const node of nodes.values()) {
    if (node.parentPath) {
      nodes.get(node.parentPath)?.children.push(node);
    }
  }

  const sortChildren = (items: DirectoryTreeNode[]): void => {
    items.sort((a, b) => a.path.localeCompare(b.path));
    for (const item of items) sortChildren(item.children);
  };

  const roots = [...nodes.values()].filter((node) => node.parentPath === null);
  sortChildren(roots);
  return roots;
}

function filterDirectoryTree(
  nodes: DirectoryTreeNode[],
  query: string,
  layerFilter: ArchitectureLayer | 'all',
): DirectoryTreeNode[] {
  if (!query && layerFilter === 'all') return nodes;

  return nodes.flatMap((node) => {
    const children = filterDirectoryTree(node.children, query, layerFilter);
    const matchesQuery =
      !query ||
      node.path.toLowerCase().includes(query) ||
      node.purpose.toLowerCase().includes(query);
    const matchesLayer = layerFilter === 'all' || (node.layer ?? 'unknown') === layerFilter;
    if (!(matchesQuery && matchesLayer) && children.length === 0) return [];
    return [{ ...node, children }];
  });
}

function directoryName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

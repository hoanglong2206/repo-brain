import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Folder,
  Layers,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type {
  ArchitectureLayer,
  DirectoryMapDto,
  DirectoryMapNodeDto,
} from '@repo-brain/contracts';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/component/ui';

interface DirectoryTreeNode extends DirectoryMapNodeDto {
  displayName: string;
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
  isRefreshing?: boolean;
  onRefresh?: () => void;
}

export function DirectoryMapCard({
  directoryMap,
  isLoading,
  error,
  isRefreshing = false,
  onRefresh,
}: DirectoryMapCardProps) {
  const [query, setQuery] = useState('');
  const [layerFilter, setLayerFilter] = useState<ArchitectureLayer | 'all'>('all');
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set(['.']));

  const directories = useMemo(
    () => directoryMap?.directories ?? [],
    [directoryMap?.directories],
  );
  const normalizedPatterns = directoryMap?.normalizedPatterns ?? [];

  const layerCounts = useMemo(() => {
    const counts = new Map<ArchitectureLayer, number>();
    for (const dir of directories) {
      const layer = dir.layer ?? 'unknown';
      counts.set(layer, (counts.get(layer) ?? 0) + 1);
    }
    return counts;
  }, [directories]);

  const tree = useMemo(() => buildCompactDirectoryTree(directories), [directories]);
  const filteredTree = useMemo(
    () => filterDirectoryTree(tree, query.trim().toLowerCase(), layerFilter),
    [tree, query, layerFilter],
  );

  const allExpandablePaths = useMemo(() => {
    const list: string[] = [];
    const walk = (nodes: DirectoryTreeNode[]): void => {
      for (const n of nodes) {
        if (n.children.length > 0) {
          list.push(n.path);
          walk(n.children);
        }
      }
    };
    walk(tree);
    return list;
  }, [tree]);

  const toggleExpanded = (path: string): void => {
    setExpandedPaths((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleCollapseAll = (): void => {
    setExpandedPaths(new Set());
  };

  const handleExpandAll = (): void => {
    setExpandedPaths(new Set(allExpandablePaths));
  };

  return (
    <Card className="gap-4 py-5">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-1">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Layers className="h-4 w-4 text-emerald-400" />
            Normalized Architecture Directory Structure
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Click any folder row to open its architectural role &amp; layer details popover.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            onClick={handleCollapseAll}
            title="Collapse all folders"
          >
            <ChevronsDownUp className="h-3.5 w-3.5" />
            Collapse All
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            onClick={handleExpandAll}
            title="Expand all folders"
          >
            <ChevronsUpDown className="h-3.5 w-3.5" />
            Expand All
          </Button>
          {onRefresh ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={isRefreshing || isLoading}
              className="h-7 px-2.5 text-xs"
              onClick={onRefresh}
              title="Refresh directory explorer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              Refresh Explorer
            </Button>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Analyzing module architecture...</p>
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">
            Could not load the directory map: {error}
          </p>
        ) : !directoryMap || directoryMap.indexedFilesCount === 0 ? (
          <p className="text-sm text-muted-foreground">
            Run a full scan to map directories and architecture layers.
          </p>
        ) : (
          <>
            {normalizedPatterns.length > 0 ? (
              <div className="space-y-2 rounded-lg border border-indigo-900/40 bg-indigo-950/15 p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                  Normalized Structural Patterns
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {normalizedPatterns.map((pat) => (
                    <div
                      key={pat.pattern}
                      className="space-y-1 rounded-md border border-border/70 bg-background/50 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <code className="truncate font-mono text-[11px] font-semibold text-indigo-300">
                          {pat.pattern}
                        </code>
                        <Badge
                          variant="outline"
                          className={`shrink-0 text-[10px] ${LAYER_STYLES[pat.layer]}`}
                        >
                          {pat.matchedCount}x
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground">{pat.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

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

            <section aria-label="Directory tree" className="space-y-3">
              <Input
                aria-label="Search directories"
                placeholder="Filter folders by name, layer, or purpose..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <div className="max-h-[420px] overflow-auto rounded-md border border-border p-2">
                <DirectoryTreeList
                  nodes={filteredTree}
                  depth={0}
                  query={query.trim()}
                  layerFilter={layerFilter}
                  expandedPaths={expandedPaths}
                  onToggle={toggleExpanded}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {directoryMap.directoryCount} folders · {directoryMap.indexedFilesCount} indexed files
              </p>
            </section>
          </>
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
  expandedPaths,
  onToggle,
}: {
  nodes: DirectoryTreeNode[];
  depth: number;
  query: string;
  layerFilter: ArchitectureLayer | 'all';
  expandedPaths: Set<string>;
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

              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-muted-foreground transition hover:bg-muted/80 hover:text-foreground"
                    title={node.path}
                  >
                    <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                    <span className="shrink-0 font-mono font-medium text-foreground">
                      {node.displayName}
                    </span>
                    <span className="hidden truncate text-[11px] text-muted-foreground sm:inline">
                      — {node.purpose}
                    </span>
                    <div className="ml-auto flex shrink-0 items-center gap-1.5">
                      {layer !== 'unknown' ? (
                        <Badge
                          variant="outline"
                          className={`h-4 px-1.5 text-[10px] capitalize ${LAYER_STYLES[layer]}`}
                        >
                          {layer}
                        </Badge>
                      ) : null}
                      <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                        {node.totalFileCount}
                      </Badge>
                    </div>
                  </button>
                </PopoverTrigger>
                <PopoverContent side="bottom" align="start" className="space-y-3">
                  <DirectoryPopoverBody node={node} />
                </PopoverContent>
              </Popover>
            </div>
            {hasChildren && isExpanded ? (
              <DirectoryTreeList
                nodes={node.children}
                depth={depth + 1}
                query={query}
                layerFilter={layerFilter}
                expandedPaths={expandedPaths}
                onToggle={onToggle}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function DirectoryPopoverBody({ node }: { node: DirectoryMapNodeDto }) {
  const layer = node.layer ?? 'unknown';

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <div className="break-all font-mono text-[11px] text-muted-foreground">{node.path}</div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className={LAYER_STYLES[layer]}>
            Layer: {node.layerLabel ?? layer}
          </Badge>
          <Badge variant="secondary" className="capitalize">
            Role: {node.purposeCategory}
          </Badge>
          <Badge variant="outline">{node.totalFileCount} files</Badge>
          {node.directFileCount > 0 ? (
            <Badge variant="outline">{node.directFileCount} direct</Badge>
          ) : null}
        </div>
        <p className="pt-0.5 text-xs leading-relaxed text-foreground">{node.purpose}</p>
      </div>

      <CountGroup title="Module Roles Inside" counts={node.roleCounts} />
      <CountGroup title="Languages" counts={node.languageCounts} />
    </div>
  );
}

function CountGroup({ title, counts }: { title: string; counts: Record<string, number> }) {
  const entries = Object.entries(counts).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return null;

  return (
    <div>
      <h4 className="mb-1 text-[11px] font-medium text-muted-foreground">{title}</h4>
      <div className="flex flex-wrap gap-1">
        {entries.map(([name, count]) => (
          <Badge key={name} variant="secondary" className="text-[10px]">
            {name}: {count}
          </Badge>
        ))}
      </div>
    </div>
  );
}

function buildCompactDirectoryTree(directories: DirectoryMapNodeDto[]): DirectoryTreeNode[] {
  const nodes = new Map<string, DirectoryTreeNode>(
    directories.map((directory): [string, DirectoryTreeNode] => [
      directory.path,
      {
        ...directory,
        displayName: directory.path === '.' ? 'Project root' : directoryName(directory.path),
        children: [],
      },
    ]),
  );

  for (const node of nodes.values()) {
    if (node.parentPath) {
      nodes.get(node.parentPath)?.children.push(node);
    }
  }

  const compressNode = (node: DirectoryTreeNode): DirectoryTreeNode => {
    node.children.sort((a, b) => a.path.localeCompare(b.path));
    node.children = node.children.map(compressNode);

    const isRootOrWorkspace =
      node.path === '.' || node.path === 'apps' || node.path === 'packages';
    if (!isRootOrWorkspace && node.directFileCount === 0 && node.children.length === 1) {
      const onlyChild = node.children[0]!;
      return {
        ...onlyChild,
        displayName: `${node.displayName}/${onlyChild.displayName}`,
      };
    }

    return node;
  };

  return [...nodes.values()].filter((node) => node.parentPath === null).map(compressNode);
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
      node.displayName.toLowerCase().includes(query) ||
      node.purpose.toLowerCase().includes(query);
    const matchesLayer = layerFilter === 'all' || (node.layer ?? 'unknown') === layerFilter;
    if (!(matchesQuery && matchesLayer) && children.length === 0) return [];
    return [{ ...node, children }];
  });
}

function directoryName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

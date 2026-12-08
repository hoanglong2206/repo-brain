import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Database,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  Layers,
  RefreshCw,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ArchitectureLayer,
  DirectoryFileItemDto,
  DirectoryMapDto,
  DirectoryMapNodeDto,
} from '@repo-brain/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from '@/component/ui';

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

const DEFAULT_EXPANDED_PATHS = ['.'] as const;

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
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(
    () => new Set(DEFAULT_EXPANDED_PATHS),
  );
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  const directories = useMemo(
    () => directoryMap?.directories ?? [],
    [directoryMap?.directories],
  );
  const normalizedPatterns = directoryMap?.normalizedPatterns ?? [];
  const selectedNode = useMemo(
    () => (selectedPath ? directories.find((dir) => dir.path === selectedPath) ?? null : null),
    [directories, selectedPath],
  );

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

  const toggleExpanded = (path: string): void => {
    setExpandedPaths((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleCollapseAll = (): void => {
    setExpandedPaths(new Set(DEFAULT_EXPANDED_PATHS));
    setSelectedPath(null);
  };

  return (
    <Card className="gap-4 py-5">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-1">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Layers className="h-4 w-4 text-emerald-400" />
            Workspace Explorer &amp; Architecture Map
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Click chevrons to expand folders &amp; config manifests; click a folder name to inspect
            its architectural role details.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            onClick={handleCollapseAll}
            title="Collapse subfolders to project root"
          >
            <ChevronsDownUp className="h-3.5 w-3.5" />
            Collapse
          </Button>
          {onRefresh ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={isRefreshing || isLoading}
              className="h-7 px-2.5 text-xs"
              onClick={onRefresh}
              title="Refresh explorer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              Refresh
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

            <section aria-label="Directory tree" className="space-y-2.5">
              <Input
                aria-label="Search directories"
                placeholder="Filter folders or config files (e.g. pom.xml, package.json, service)..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <div
                className={
                  selectedNode
                    ? 'grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_320px]'
                    : undefined
                }
              >
                <div className="max-h-[440px] overflow-auto rounded-md border border-border/80 bg-[#0b101b]/75 py-1.5 font-mono text-[12px]">
                  <DirectoryTreeList
                    nodes={filteredTree}
                    depth={0}
                    query={query.trim().toLowerCase()}
                    layerFilter={layerFilter}
                    expandedPaths={expandedPaths}
                    selectedPath={selectedNode?.path ?? null}
                    onToggle={toggleExpanded}
                    onSelect={(path) =>
                      setSelectedPath((current) => (current === path ? null : path))
                    }
                  />
                </div>

                {selectedNode ? (
                  <aside
                    aria-label="Folder architectural role details"
                    className="max-h-[440px] overflow-auto rounded-md border border-border/80 bg-[#0b101b]/90 p-3.5"
                  >
                    <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Folder Role Details
                      </span>
                      <button
                        type="button"
                        aria-label="Close folder details"
                        onClick={() => setSelectedPath(null)}
                        className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <DirectoryInspectorBody node={selectedNode} />
                  </aside>
                ) : null}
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

function FeaturedFileIcon({ file }: { file: DirectoryFileItemDto }) {
  const lower = file.name.toLowerCase();
  if (file.kind === 'schema' || lower.endsWith('.prisma') || lower.endsWith('.sql')) {
    return <Database className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
  }
  if (lower === 'package.json' || /^tsconfig/.test(lower) || lower.endsWith('.json')) {
    return <FileJson className="h-3.5 w-3.5 shrink-0 text-amber-400" />;
  }
  if (
    lower === 'pom.xml' ||
    lower.startsWith('build.gradle') ||
    lower === 'go.mod' ||
    lower === 'pyproject.toml' ||
    lower === 'cargo.toml'
  ) {
    return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-orange-400" />;
  }
  if (file.kind === 'doc' || lower.endsWith('.md')) {
    return <FileText className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
  }
  return <Settings2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />;
}

function TreeIndentGuides({ depth }: { depth: number }) {
  if (depth <= 0) return null;
  return (
    <span className="flex shrink-0 items-stretch self-stretch">
      {Array.from({ length: depth }, (_, idx) => (
        <span
          key={idx}
          className="inline-block w-3.5 shrink-0 border-l border-border/45"
        />
      ))}
    </span>
  );
}

function DirectoryTreeList({
  nodes,
  depth,
  query,
  layerFilter,
  expandedPaths,
  selectedPath,
  onToggle,
  onSelect,
}: {
  nodes: DirectoryTreeNode[];
  depth: number;
  query: string;
  layerFilter: ArchitectureLayer | 'all';
  expandedPaths: Set<string>;
  selectedPath: string | null;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
}) {
  if (nodes.length === 0) {
    return (
      <p className="px-3 py-2 font-sans text-xs text-muted-foreground">
        No folders or config files match this filter.
      </p>
    );
  }

  return (
    <ul>
      {nodes.map((node) => {
        const featuredFiles = node.featuredFiles ?? [];
        const visibleFiles = query
          ? featuredFiles.filter(
              (f) =>
                f.name.toLowerCase().includes(query) ||
                f.path.toLowerCase().includes(query) ||
                node.path.toLowerCase().includes(query),
            )
          : featuredFiles;
        const hasExpandableContent = node.children.length > 0 || visibleFiles.length > 0;
        const isExpanded =
          query.length > 0 || layerFilter !== 'all' || expandedPaths.has(node.path);
        const isSelected = selectedPath === node.path;
        const layer = node.layer ?? 'unknown';

        return (
          <li key={node.path}>
            <div
              className={`group flex h-7 items-center pr-2.5 pl-2 transition-colors ${
                isSelected ? 'bg-indigo-950/60 ring-1 ring-inset ring-indigo-500/40' : 'hover:bg-white/[0.04]'
              }`}
            >
              <TreeIndentGuides depth={depth} />

              {hasExpandableContent ? (
                <button
                  type="button"
                  aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${node.path}`}
                  aria-expanded={isExpanded}
                  className="mr-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
                  onClick={() => onToggle(node.path)}
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <span className="mr-0.5 inline-block h-5 w-5 shrink-0" />
              )}

              <button
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelect(node.path)}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-left"
                title={`${node.path} — ${node.purpose}`}
              >
                {isExpanded && hasExpandableContent ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-300/90" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                )}
                <span className="truncate font-medium text-slate-200 group-hover:text-white">
                  {node.displayName}
                </span>
                <div className="ml-auto flex shrink-0 items-center gap-1.5 font-sans">
                  {layer !== 'unknown' ? (
                    <Badge
                      variant="outline"
                      className={`h-4 px-1.5 text-[10px] capitalize ${LAYER_STYLES[layer]}`}
                    >
                      {layer}
                    </Badge>
                  ) : null}
                  <span className="min-w-4 text-right text-[10px] tabular-nums text-muted-foreground">
                    {node.totalFileCount}
                  </span>
                </div>
              </button>
            </div>

            {hasExpandableContent && isExpanded ? (
              <div>
                {node.children.length > 0 ? (
                  <DirectoryTreeList
                    nodes={node.children}
                    depth={depth + 1}
                    query={query}
                    layerFilter={layerFilter}
                    expandedPaths={expandedPaths}
                    selectedPath={selectedPath}
                    onToggle={onToggle}
                    onSelect={onSelect}
                  />
                ) : null}

                {visibleFiles.length > 0 ? (
                  <ul>
                    {visibleFiles.map((file) => (
                      <li
                        key={file.path}
                        className="flex h-6.5 items-center pr-2.5 pl-2 text-slate-300/90 transition-colors hover:bg-white/[0.04]"
                        title={file.path}
                      >
                        <TreeIndentGuides depth={depth + 1} />
                        <span className="mr-0.5 inline-block h-4 w-5 shrink-0" />
                        <div className="flex min-w-0 flex-1 items-center gap-1.5 px-1">
                          <FeaturedFileIcon file={file} />
                          <span className="truncate text-[11.5px]">{file.name}</span>
                          <span className="ml-auto shrink-0 font-sans text-[10px] text-muted-foreground/80">
                            {file.kind}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function DirectoryInspectorBody({ node }: { node: DirectoryMapNodeDto }) {
  const layer = node.layer ?? 'unknown';
  const featuredFiles = node.featuredFiles ?? [];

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

      {featuredFiles.length > 0 ? (
        <div>
          <h4 className="mb-1 text-[11px] font-medium text-muted-foreground">
            Config &amp; Key Files
          </h4>
          <div className="flex flex-wrap gap-1">
            {featuredFiles.map((file) => (
              <Badge key={file.path} variant="outline" className="font-mono text-[10px]">
                {file.name}
              </Badge>
            ))}
          </div>
        </div>
      ) : null}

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

    const hasFeaturedFiles = (node.featuredFiles?.length ?? 0) > 0;
    const isRootOrWorkspace =
      node.path === '.' || node.path === 'apps' || node.path === 'packages';
    if (
      !isRootOrWorkspace &&
      node.directFileCount === 0 &&
      !hasFeaturedFiles &&
      node.children.length === 1
    ) {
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
    const matchesFeaturedFile =
      query.length > 0 &&
      (node.featuredFiles ?? []).some(
        (f) => f.name.toLowerCase().includes(query) || f.path.toLowerCase().includes(query),
      );
    const matchesQuery =
      !query ||
      node.path.toLowerCase().includes(query) ||
      node.displayName.toLowerCase().includes(query) ||
      node.purpose.toLowerCase().includes(query) ||
      matchesFeaturedFile;
    const matchesLayer = layerFilter === 'all' || (node.layer ?? 'unknown') === layerFilter;
    if (!(matchesQuery && matchesLayer) && children.length === 0) return [];
    return [{ ...node, children }];
  });
}

function directoryName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

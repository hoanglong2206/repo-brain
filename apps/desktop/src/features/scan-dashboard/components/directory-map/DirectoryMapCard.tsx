import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Folder } from 'lucide-react';
import type { DirectoryMapDto, DirectoryMapNodeDto } from '@repo-brain/contracts';
import { Badge, Card, CardContent, CardHeader, CardTitle, Input } from '@/component/ui';

interface DirectoryTreeNode extends DirectoryMapNodeDto {
  children: DirectoryTreeNode[];
}

export interface DirectoryMapCardProps {
  directoryMap: DirectoryMapDto | null;
  isLoading: boolean;
  error: string | null;
}

export function DirectoryMapCard({ directoryMap, isLoading, error }: DirectoryMapCardProps) {
  const [query, setQuery] = useState('');
  const [selectedPath, setSelectedPath] = useState('.');
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set(['.']));

  const tree = useMemo(
    () => buildDirectoryTree(directoryMap?.directories ?? []),
    [directoryMap?.directories],
  );
  const filteredTree = useMemo(
    () => filterDirectoryTree(tree, query.trim().toLowerCase()),
    [tree, query],
  );
  const selectedNode =
    directoryMap?.directories.find((directory) => directory.path === selectedPath) ??
    directoryMap?.directories.find((directory) => directory.path === '.') ??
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
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold">Directory Map</CardTitle>
        <p className="text-xs text-muted-foreground">
          Browse indexed folders, their inferred purpose, contents, and supporting file paths.
        </p>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Building the directory map...</p>
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">
            Could not load the directory map: {error}
          </p>
        ) : !directoryMap || directoryMap.indexedFilesCount === 0 ? (
          <p className="text-sm text-muted-foreground">
            Run a full scan to build a directory map from indexed source files.
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,1fr)]">
            <section aria-label="Directory tree" className="min-w-0 space-y-3">
              <Input
                aria-label="Search directories"
                placeholder="Search folder paths..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <div className="max-h-96 overflow-auto rounded-md border border-border p-2">
                <DirectoryTreeList
                  nodes={filteredTree}
                  depth={0}
                  query={query.trim()}
                  selectedPath={selectedNode?.path ?? null}
                  expandedPaths={expandedPaths}
                  onSelect={setSelectedPath}
                  onToggle={toggleExpanded}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {directoryMap.directoryCount} folders · {directoryMap.indexedFilesCount} indexed
                files
              </p>
            </section>

            {selectedNode ? (
              <DirectoryDetails node={selectedNode} />
            ) : (
              <p className="text-sm text-muted-foreground">No folder matches this search.</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DirectoryTreeList({
  nodes,
  depth,
  query,
  selectedPath,
  expandedPaths,
  onSelect,
  onToggle,
}: {
  nodes: DirectoryTreeNode[];
  depth: number;
  query: string;
  selectedPath: string | null;
  expandedPaths: Set<string>;
  onSelect: (path: string) => void;
  onToggle: (path: string) => void;
}) {
  if (nodes.length === 0) {
    return <p className="px-2 py-1 text-xs text-muted-foreground">No folders match this search.</p>;
  }

  return (
    <ul className="space-y-0.5">
      {nodes.map((node) => {
        const hasChildren = node.children.length > 0;
        const isExpanded = query.length > 0 || expandedPaths.has(node.path);
        const isSelected = selectedPath === node.path;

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
                title={node.path}
                onClick={() => onSelect(node.path)}
              >
                <Folder className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {node.path === '.' ? 'Project root' : directoryName(node.path)}
                </span>
                <Badge variant="outline" className="ml-auto shrink-0">
                  {node.totalFileCount}
                </Badge>
              </button>
            </div>
            {hasChildren && isExpanded ? (
              <DirectoryTreeList
                nodes={node.children}
                depth={depth + 1}
                query={query}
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

function DirectoryDetails({ node }: { node: DirectoryMapNodeDto }) {
  return (
    <section className="min-w-0 space-y-4 rounded-md border border-border p-4">
      <div>
        <p className="break-all font-mono text-xs text-muted-foreground">{node.path}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">{node.purposeCategory}</h3>
          <Badge variant={node.confidence > 0 ? 'secondary' : 'outline'}>
            {Math.round(node.confidence * 100)}% confidence
          </Badge>
        </div>
        <p className="mt-1 text-sm text-foreground">{node.purpose}</p>
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        <Badge variant="outline">{node.totalFileCount} files in folder tree</Badge>
        <Badge variant="outline">{node.directFileCount} directly inside</Badge>
        {node.legacyFileCount > 0 ? (
          <Badge variant="outline">{node.legacyFileCount} legacy files</Badge>
        ) : null}
      </div>

      <CountGroup title="Languages" counts={node.languageCounts} />
      <CountGroup title="File roles" counts={node.roleCounts} />

      <div>
        <h4 className="mb-1 text-xs font-medium text-muted-foreground">Evidence files</h4>
        {node.evidencePaths.length > 0 ? (
          <ul className="space-y-1">
            {node.evidencePaths.map((path) => (
              <li key={path} className="break-all font-mono text-[10px] text-muted-foreground">
                {path}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">
            No indexed files were found in this folder.
          </p>
        )}
      </div>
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

function filterDirectoryTree(nodes: DirectoryTreeNode[], query: string): DirectoryTreeNode[] {
  if (!query) return nodes;

  return nodes.flatMap((node) => {
    const children = filterDirectoryTree(node.children, query);
    if (!node.path.toLowerCase().includes(query) && children.length === 0) return [];
    return [{ ...node, children }];
  });
}

function directoryName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

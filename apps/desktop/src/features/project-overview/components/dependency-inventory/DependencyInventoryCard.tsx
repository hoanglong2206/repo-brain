import { useMemo, useState } from 'react';
import type { DependencyInventoryDto, DependencyType } from '@repo-brain/contracts';
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/component/ui';

const DEPENDENCY_TYPE_LABELS: Record<DependencyType, string> = {
  dependencies: 'Production',
  devDependencies: 'Development',
  peerDependencies: 'Peer',
  optionalDependencies: 'Optional',
};

export interface DependencyInventoryCardProps {
  inventory: DependencyInventoryDto | null;
  isLoading: boolean;
  error: string | null;
}

export function DependencyInventoryCard({
  inventory,
  isLoading,
  error,
}: DependencyInventoryCardProps) {
  const [query, setQuery] = useState('');
  const [dependencyType, setDependencyType] = useState('all');

  const dependencies = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return (inventory?.dependencies ?? []).filter((dependency) => {
      const matchesType = dependencyType === 'all' || dependency.dependencyType === dependencyType;
      const matchesQuery =
        !normalizedQuery ||
        `${dependency.name} ${dependency.declaredVersion} ${dependency.workspaceName ?? ''} ${dependency.manifestPath}`
          .toLowerCase()
          .includes(normalizedQuery);
      return matchesType && matchesQuery;
    });
  }, [dependencyType, inventory?.dependencies, query]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold">Dependency Inventory</CardTitle>
        <p className="text-xs text-muted-foreground">
          Static package.json analysis only. No package manager, registry, or install command is
          run.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Reading package manifests...</p>
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">
            Could not load dependency inventory: {error}
          </p>
        ) : !inventory || inventory.manifestCount === 0 ? (
          <p className="text-sm text-muted-foreground">
            No package.json manifests were found. Static dependency inventory currently supports
            Node.js package manifests.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge variant="secondary">{inventory.manifestCount} manifests</Badge>
              <Badge variant="secondary">{inventory.dependencyCount} declared dependencies</Badge>
              {inventory.packageManagers.map((manager) => (
                <Badge key={manager} variant="outline">
                  {manager}
                </Badge>
              ))}
              {inventory.lockfiles.map((lockfile) => (
                <Badge key={lockfile} variant="outline" title={lockfile}>
                  {lockfile}
                </Badge>
              ))}
            </div>

            {inventory.truncated ? (
              <p role="status" className="text-xs text-amber-200">
                The inventory reached a scan limit; some entries may not be shown.
              </p>
            ) : null}
            {inventory.warnings.map((warning) => (
              <p key={warning} role="status" className="text-xs text-amber-200">
                {warning}
              </p>
            ))}

            {inventory.dependencies.length > 0 ? (
              <>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
                  <Input
                    aria-label="Search dependencies"
                    placeholder="Search package, version, workspace, or manifest..."
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  <Select value={dependencyType} onValueChange={setDependencyType}>
                    <SelectTrigger aria-label="Filter dependencies by type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All dependency types</SelectItem>
                      {Object.entries(DEPENDENCY_TYPE_LABELS).map(([type, label]) => (
                        <SelectItem key={type} value={type}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {dependencies.length > 0 ? (
                  <ul className="divide-y divide-border rounded-md border border-border">
                    {dependencies.map((dependency) => (
                      <li
                        key={`${dependency.manifestPath}:${dependency.dependencyType}:${dependency.name}`}
                        className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="break-all font-mono text-sm font-medium">
                              {dependency.name}
                            </span>
                            <Badge variant="outline">
                              {DEPENDENCY_TYPE_LABELS[dependency.dependencyType]}
                            </Badge>
                            <Badge variant="secondary">{dependency.specKind}</Badge>
                          </div>
                          <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                            {dependency.manifestPath}
                            {dependency.workspaceName ? ` · ${dependency.workspaceName}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-sm">
                          {dependency.declaredVersion}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No dependencies match the current filters.
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                No declared dependencies were found in the readable manifests.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

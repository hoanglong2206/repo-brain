import {
  ArrowRight,
  Clock,
  Cpu,
  FolderGit2,
  Gauge,
  GitBranch,
  Layers,
} from 'lucide-react';
import { MetricCard, PageHeader } from '@/component/shared';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@/component/ui';
import { useDaemonHealth, useProjects } from '@/hooks';
import { useDesktopStore } from '@/stores';

export function Dashboard() {
  const { projects } = useProjects();
  const healthQuery = useDaemonHealth();
  const scanMetricsByProject = useDesktopStore((state) => state.scanMetricsByProject);
  const openProjectWorkspace = useDesktopStore((state) => state.openProjectWorkspace);
  const setActiveRoute = useDesktopStore((state) => state.setActiveRoute);

  const sortedProjects = [...projects].sort((a, b) => {
    const aTime =
      scanMetricsByProject[a.id]?.completedAt ?? a.syncState?.lastSyncedAt ?? '';
    const bTime =
      scanMetricsByProject[b.id]?.completedAt ?? b.syncState?.lastSyncedAt ?? '';
    return bTime.localeCompare(aTime);
  });

  const recentProjects = sortedProjects.slice(0, 3);
  const totalFiles = projects.reduce((acc, p) => acc + p.filesCount, 0);
  const totalSymbols = projects.reduce((acc, p) => acc + p.symbolsCount, 0);
  const totalFlows = projects.reduce((acc, p) => acc + p.flowsCount, 0);

  const metricValues = Object.values(scanMetricsByProject).sort((a, b) =>
    b.completedAt.localeCompare(a.completedAt),
  );
  const latestMetric = metricValues[0];
  const latestFilesPerSec =
    latestMetric && latestMetric.durationMs > 0
      ? Math.round((latestMetric.filesCount / latestMetric.durationMs) * 1000)
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Intelligence"
        highlight="Dashboard"
        description="Monitor recent repository scans, indexing performance, and jump straight into any workspace."
        actions={
          <Button variant="outline" onClick={() => setActiveRoute('projects')}>
            All Repositories ({projects.length})
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <MetricCard
          label="Indexed Repositories"
          value={projects.length}
          footer={`${totalFlows} synthesized flows`}
        />
        <MetricCard
          label="Total Files & Symbols"
          value={totalFiles.toLocaleString()}
          valueClassName="text-indigo-400"
          footer={`${totalSymbols.toLocaleString()} AST symbols`}
        />
        <MetricCard
          label="Latest Scan Performance"
          value={latestMetric ? `${latestMetric.durationMs} ms` : '—'}
          valueClassName="text-emerald-400"
          footer={
            latestFilesPerSec !== null
              ? `${latestFilesPerSec.toLocaleString()} files/sec`
              : 'Run a scan to measure'
          }
        />
        <MetricCard
          label="Daemon Engine"
          value={healthQuery.isSuccess ? 'Online' : 'Offline'}
          valueClassName={healthQuery.isSuccess ? 'text-emerald-400' : 'text-rose-400'}
          footer={`Mode: ${healthQuery.data?.llmMode ?? 'unknown'}`}
        />
      </div>

      <Card className="py-5 gap-3">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Clock className="h-4 w-4 text-indigo-400" />
            Recent Scanned Repositories
          </CardTitle>
          {projects.length > 3 ? (
            <Button size="sm" variant="ghost" onClick={() => setActiveRoute('projects')}>
              View all ({projects.length})
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          ) : null}
        </CardHeader>

        <CardContent>
          {recentProjects.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No repositories scanned yet. Use <strong>Scan Repository</strong> in the sidebar to
              index your first codebase.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {recentProjects.map((proj) => {
                const metric = scanMetricsByProject[proj.id];
                return (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => openProjectWorkspace(proj.id)}
                    className="group flex cursor-pointer flex-col justify-between gap-3 rounded-xl border border-border bg-background/60 p-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-indigo-500/60 hover:bg-accent/40 hover:shadow-lg hover:shadow-indigo-950/30"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <FolderGit2 className="h-4 w-4 shrink-0 text-indigo-400" />
                          <span className="truncate font-semibold text-foreground group-hover:text-indigo-200">
                            {proj.name}
                          </span>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-300" />
                      </div>
                      <div className="truncate font-mono text-[11px] text-muted-foreground">
                        {proj.rootPath}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <Badge variant="secondary">{proj.filesCount} files</Badge>
                      <Badge variant="outline">{proj.symbolsCount} sym</Badge>
                      <Badge variant="outline">{proj.flowsCount} flows</Badge>
                      {proj.compiledAt ? (
                        <Badge className="border-emerald-800 bg-emerald-950/70 text-emerald-300">
                          Compiled
                        </Badge>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <GitBranch className="h-3 w-3 text-emerald-400" />
                        {proj.syncState?.currentBranch ?? '—'}
                      </span>
                      <span>{metric ? `${metric.durationMs}ms` : 'Ready'}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="py-5 gap-3">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Gauge className="h-4 w-4 text-emerald-400" />
            Scan Performance &amp; Index Telemetry
          </CardTitle>
        </CardHeader>
        <CardContent>
          {projects.length === 0 ? (
            <div className="text-xs text-muted-foreground">
              Performance telemetry will appear here after your first repository scan.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {sortedProjects.map((proj) => {
                const metric = scanMetricsByProject[proj.id];
                const speed =
                  metric && metric.durationMs > 0
                    ? `${Math.round((metric.filesCount / metric.durationMs) * 1000)} files/s`
                    : '—';
                return (
                  <div
                    key={proj.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Layers className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                      <span className="font-medium text-foreground">{proj.name}</span>
                      <span className="hidden truncate font-mono text-[11px] text-muted-foreground sm:inline">
                        {proj.rootPath}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Cpu className="h-3 w-3" />
                        {proj.edgesCount.toLocaleString()} edges
                      </span>
                      <span>
                        Duration:{' '}
                        <strong className="text-foreground">
                          {metric ? `${metric.durationMs}ms` : '—'}
                        </strong>
                      </span>
                      <span>
                        Throughput: <strong className="text-emerald-400">{speed}</strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

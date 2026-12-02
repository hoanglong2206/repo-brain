import { AlertCircle, CheckCircle2, FolderOpen, GitBranch, Loader2, Play, Radar, ShieldCheck } from 'lucide-react';
import { StatusBanner } from '@/component/shared';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Progress,
} from '@/component/ui';
import { useScanModal } from './hooks/use-scan-modal';

export function ScanModal() {
  const {
    open,
    projectRootInput,
    pathStatus,
    pathValidation,
    pathValidationError,
    scanProgress,
    isScanning,
    scanError,
    canBrowseDirectory,
    setProjectRootInput,
    handleBrowseDirectory,
    handleOpenChange,
    startScan,
  } = useScanModal();

  const isPathValid = pathStatus === 'valid';

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl" showCloseButton={!isScanning}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Radar className="h-5 w-5 text-indigo-400" />
            Scan Repository
          </DialogTitle>
          <DialogDescription>
            Enter a repository path, verify it is valid, and run a zero-token static Full Scan.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>1. Repository Path</span>
              {pathStatus === 'validating' ? (
                <span className="flex items-center gap-1 text-indigo-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Validating...
                </span>
              ) : pathStatus === 'valid' ? (
                <span className="flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />
                  Valid directory
                </span>
              ) : pathStatus === 'invalid' ? (
                <span className="flex items-center gap-1 text-rose-400">
                  <AlertCircle className="h-3 w-3" />
                  Invalid path
                </span>
              ) : null}
            </div>

            <div className="flex gap-2">
              <Input
                placeholder="D:/path/to/target-repository"
                value={projectRootInput}
                disabled={isScanning}
                onChange={(e) => setProjectRootInput(e.target.value)}
              />
              {canBrowseDirectory ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isScanning}
                  onClick={() => void handleBrowseDirectory()}
                >
                  <FolderOpen className="h-4 w-4" />
                  Browse
                </Button>
              ) : null}
            </div>
          </div>

          {pathStatus === 'valid' && pathValidation ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-800/60 bg-emerald-950/20 px-3 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2 text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span className="truncate font-mono">{pathValidation.resolvedPath}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {pathValidation.isGitRepo ? (
                  <Badge variant="secondary" className="gap-1">
                    <GitBranch className="h-3 w-3 text-indigo-300" />
                    {pathValidation.currentBranch ?? 'git'}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="border-amber-700 text-amber-300">
                    No .git
                  </Badge>
                )}
                {pathValidation.hasPackageJson ? <Badge variant="outline">Node / TS</Badge> : null}
                {pathValidation.hasPomXml ? <Badge variant="outline">Java / Maven</Badge> : null}
                {pathValidation.hasPrismaSchema ? <Badge variant="outline">Prisma</Badge> : null}
                {pathValidation.alreadyInitialized ? (
                  <Badge className="border-emerald-800 bg-emerald-950/70 text-emerald-300">
                    Indexed
                  </Badge>
                ) : null}
              </div>
            </div>
          ) : pathStatus === 'invalid' ? (
            <StatusBanner tone="danger">
              {pathValidation?.reason ??
                pathValidationError ??
                'Target directory path could not be validated.'}
            </StatusBanner>
          ) : null}

          <div className="flex items-start gap-3 rounded-lg border border-emerald-900/60 bg-emerald-950/25 p-3 text-xs">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <div className="space-y-0.5">
              <div className="font-medium text-emerald-300">
                Zero-Token Static Engine (<code>deterministic-only</code>)
              </div>
              <p className="text-[11px] text-muted-foreground">
                100% offline AST, DB schema &amp; Git analysis — consumes 0 LLM tokens during scan.
                Context Pack is prepared cleanly for App 2.
              </p>
            </div>
          </div>

          {isScanning ? (
            <div className="space-y-2 rounded-lg border border-border bg-background/70 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                  Phase: <span className="text-indigo-400">{scanProgress.phase}</span> —{' '}
                  {scanProgress.message}
                </span>
                <span className="text-muted-foreground">{scanProgress.percent}%</span>
              </div>
              <Progress value={scanProgress.percent} />
            </div>
          ) : null}

          {scanError ? <StatusBanner tone="danger">{scanError}</StatusBanner> : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            disabled={isScanning}
            onClick={() => handleOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" disabled={!isPathValid || isScanning} onClick={startScan}>
            {isScanning ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Scanning...
              </>
            ) : (
              <>
                <Play className="h-4 w-4" />
                Start Full Scan
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

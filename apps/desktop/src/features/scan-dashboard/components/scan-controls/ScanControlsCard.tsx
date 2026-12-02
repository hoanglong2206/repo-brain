import { AlertCircle, CheckCircle2, FolderOpen, GitBranch, Loader2, Play } from 'lucide-react';
import type { LlmMode, SyncResultDto, ValidatePathResponseDto } from '@repo-brain/contracts';
import { StatusBanner } from '@/component/shared';
import { Badge, Button, Card, CardContent, Input, Progress, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/component/ui';
import type { ScanProgressState } from '@/stores';
import type { PathValidationStatus } from '../../hooks/use-scan-dashboard';

export interface ScanControlsCardProps {
  projectRootInput: string;
  effectiveProjectRoot: string;
  llmMode: LlmMode;
  canBrowseDirectory: boolean;
  pathValidationStatus: PathValidationStatus;
  pathValidation: ValidatePathResponseDto | null;
  pathValidationError: string | null;
  scanProgress: ScanProgressState;
  isScanning: boolean;
  scanError: string | null;
  syncResult: SyncResultDto | null;
  compileSuccessInfo: { files: string[]; outputDir: string } | null;
  onProjectRootChange: (value: string) => void;
  onLlmModeChange: (mode: LlmMode) => void;
  onBrowseDirectory: () => void;
  onStartScan: () => void;
}

export function ScanControlsCard({
  projectRootInput,
  effectiveProjectRoot,
  llmMode,
  canBrowseDirectory,
  pathValidationStatus,
  pathValidation,
  pathValidationError,
  scanProgress,
  isScanning,
  scanError,
  syncResult,
  compileSuccessInfo,
  onProjectRootChange,
  onLlmModeChange,
  onBrowseDirectory,
  onStartScan,
}: ScanControlsCardProps) {
  const isPathValid = pathValidationStatus === 'valid';

  return (
    <Card className="py-5">
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="space-y-1.5 md:col-span-7">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>1. Repository Path</span>
              {pathValidationStatus === 'validating' ? (
                <span className="flex items-center gap-1 text-indigo-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Validating path...
                </span>
              ) : pathValidationStatus === 'valid' ? (
                <span className="flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />
                  Valid directory
                </span>
              ) : pathValidationStatus === 'invalid' ? (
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
                onChange={(e) => onProjectRootChange(e.target.value)}
              />
              {canBrowseDirectory ? (
                <Button variant="secondary" onClick={onBrowseDirectory}>
                  <FolderOpen className="h-4 w-4" />
                  Browse
                </Button>
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5 md:col-span-3">
            <div className="text-xs font-medium text-muted-foreground">2. Synthesis Mode</div>
            <Select
              value={llmMode}
              disabled={!isPathValid || isScanning}
              onValueChange={(value) => onLlmModeChange(value as LlmMode)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="deterministic-only">deterministic-only (Offline)</SelectItem>
                <SelectItem value="ollama-local">ollama-local (Local LLM)</SelectItem>
                <SelectItem value="cloud">cloud (Vercel AI SDK)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <div className="text-xs font-medium text-muted-foreground">3. Execute</div>
            <Button
              className="w-full"
              disabled={isScanning || !effectiveProjectRoot || !isPathValid}
              onClick={onStartScan}
            >
              <Play className="h-4 w-4" />
              {isScanning ? 'Scanning...' : 'Full Scan'}
            </Button>
          </div>
        </div>

        {pathValidationStatus === 'valid' && pathValidation ? (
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
                  No .git folder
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
        ) : pathValidationStatus === 'invalid' ? (
          <StatusBanner tone="danger">
            {pathValidation?.reason ??
              pathValidationError ??
              'Target directory path could not be validated.'}
          </StatusBanner>
        ) : null}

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

        {syncResult ? (
          <StatusBanner tone={syncResult.semanticChangeDetected ? 'warning' : 'info'}>
            Incremental Sync ({syncResult.reason}): {syncResult.changedFilesCount} file(s) changed,
            Semantic Trigger={String(syncResult.semanticChangeDetected)}, LLM invoked=
            {String(syncResult.llmInvoked)} ({syncResult.durationMs}ms)
          </StatusBanner>
        ) : null}

        {compileSuccessInfo ? (
          <StatusBanner tone="success">
            Compiled {compileSuccessInfo.files.join(', ')} into{' '}
            <code>{compileSuccessInfo.outputDir}</code>
          </StatusBanner>
        ) : null}

        {scanError ? <StatusBanner tone="danger">{scanError}</StatusBanner> : null}
      </CardContent>
    </Card>
  );
}

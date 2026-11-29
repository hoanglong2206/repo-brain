import { FolderOpen, Play } from 'lucide-react';
import type { LlmMode, SyncResultDto } from '@repo-brain/contracts';
import { StatusBanner } from '@/component/shared';
import { Button, Card, CardContent, Input, Progress, Select } from '@/component/ui';
import type { ScanProgressState } from '@/stores';

export interface ScanControlsCardProps {
  projectRootInput: string;
  effectiveProjectRoot: string;
  llmMode: LlmMode;
  canBrowseDirectory: boolean;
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
  return (
    <Card className="py-5">
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="flex gap-2 md:col-span-7">
            <Input
              placeholder="D:/DEV/Repo-Brain (Absolute path to target repository)"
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
          <div className="md:col-span-3">
            <Select value={llmMode} onChange={(e) => onLlmModeChange(e.target.value as LlmMode)}>
              <option value="deterministic-only">deterministic-only (Offline)</option>
              <option value="ollama-local">ollama-local (Local LLM)</option>
              <option value="cloud">cloud (Vercel AI SDK)</option>
            </Select>
          </div>
          <div className="md:col-span-2">
            <Button
              className="w-full"
              disabled={isScanning || !effectiveProjectRoot}
              onClick={onStartScan}
            >
              <Play className="h-4 w-4" />
              {isScanning ? 'Scanning' : 'Full Scan'}
            </Button>
          </div>
        </div>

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

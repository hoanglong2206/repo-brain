import { Cpu, FolderCheck, SlidersHorizontal } from 'lucide-react';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Switch } from '@/component/ui';
import { TOKEN_BUDGET_PRESETS } from '../types';

export interface ScanAndContextCardProps {
  autoCompileAfterScan: boolean;
  onToggleAutoCompile: (enabled: boolean) => void;
  taskBundleMaxTokens: number;
  tokenDraft: string;
  onTokenDraftChange: (value: string) => void;
  onSelectTokenPreset: (tokens: number) => void;
  onApplyTokenDraft: () => void;
  llmMode: string;
}

export function ScanAndContextCard({
  autoCompileAfterScan,
  onToggleAutoCompile,
  taskBundleMaxTokens,
  tokenDraft,
  onTokenDraftChange,
  onSelectTokenPreset,
  onApplyTokenDraft,
  llmMode,
}: ScanAndContextCardProps) {
  return (
    <Card className="h-full gap-4 py-5">
      <CardHeader className="pb-1">
        <CardTitle className="flex items-center gap-2 text-sm">
          <SlidersHorizontal className="h-4 w-4 text-emerald-400" />
          Scan &amp; App 2 Context Pipeline
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex items-start justify-between gap-4 rounded-lg border border-border/80 bg-background/40 p-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FolderCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-xs font-semibold text-foreground">
                Auto-Compile Context Pack
              </span>
              <Badge
                variant={autoCompileAfterScan ? 'default' : 'outline'}
                className={
                  autoCompileAfterScan
                    ? 'h-4 border-emerald-800 bg-emerald-950/70 px-1.5 text-[10px] text-emerald-300'
                    : 'h-4 px-1.5 text-[10px]'
                }
              >
                {autoCompileAfterScan ? 'ON' : 'OFF'}
              </Badge>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Automatically compile <code>BUSINESS_FLOWS.md</code>, <code>PROJECT_SPEC.json</code>,
              and <code>DB_SCHEMA.json</code> to <code>.repo-brain/shared/</code> right after every
              Full Scan or Rescan.
            </p>
          </div>
          <Switch
            aria-label="Toggle Auto-Compile Context Pack"
            checked={autoCompileAfterScan}
            onCheckedChange={onToggleAutoCompile}
          />
        </div>

        <div className="space-y-2 rounded-lg border border-border/80 bg-background/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              Task Bundle Token Budget
            </span>
            <span className="font-mono text-[11px] text-indigo-300">
              {taskBundleMaxTokens.toLocaleString()} tokens
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {TOKEN_BUDGET_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onSelectTokenPreset(preset)}
                className={`cursor-pointer rounded-md border px-2 py-1 font-mono text-[11px] transition ${
                  taskBundleMaxTokens === preset
                    ? 'border-indigo-500 bg-indigo-950/70 text-indigo-200'
                    : 'border-border text-muted-foreground hover:border-slate-500'
                }`}
              >
                {preset.toLocaleString()}
              </button>
            ))}
            <div className="ml-auto flex items-center gap-1.5">
              <Input
                aria-label="Custom token budget"
                value={tokenDraft}
                onChange={(e) => onTokenDraftChange(e.target.value)}
                className="h-7 w-22 font-mono text-xs"
              />
              <Button type="button" size="xs" variant="secondary" onClick={onApplyTokenDraft}>
                Set
              </Button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/25 px-3 py-2 text-xs">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Cpu className="h-3.5 w-3.5 text-emerald-400" />
            <span>Scan Engine Mode</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Badge className="border-emerald-800 bg-emerald-950/70 text-emerald-300">
              {llmMode}
            </Badge>
            <Badge variant="secondary">0 LLM Tokens / Scan</Badge>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

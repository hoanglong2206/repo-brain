import { useState } from 'react';
import { Eye, EyeOff, FileText, Lock } from 'lucide-react';
import type { ContextPackPreviewDto } from '@repo-brain/contracts';
import { CodePreviewPanel } from '@/component/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/component/ui';

export interface ContextPackPreviewCardProps {
  contextPack: ContextPackPreviewDto | null;
  isCompiling?: boolean;
  onCompile?: () => void;
}

export function ContextPackPreviewCard({
  contextPack,
  isCompiling = false,
  onCompile,
}: ContextPackPreviewCardProps) {
  const [showPreview, setShowPreview] = useState(false);

  const files = contextPack?.files ?? [];
  const existingCount = files.filter((f) => f.exists).length;

  return (
    <Card className="gap-3 py-5">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-2">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <FileText className="h-4 w-4 text-emerald-400" />
            App 2 Shared Context Artifacts (<code>.repo-brain/shared/</code>)
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Generates 3 normalized artifacts (<code>BUSINESS_FLOWS.md</code>,{' '}
            <code>PROJECT_SPEC.json</code>, <code>DB_SCHEMA.json</code>) for App 2 task routing
            and planning.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{existingCount}/3 ready</Badge>
          {onCompile ? (
            <Button
              size="sm"
              disabled={isCompiling}
              className="bg-emerald-600 text-white hover:bg-emerald-500"
              onClick={onCompile}
            >
              <Lock className="h-3.5 w-3.5" />
              {isCompiling
                ? 'Compiling...'
                : existingCount > 0
                  ? 'Compile Context Pack'
                  : 'Compile Context Pack'}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            disabled={existingCount === 0}
            onClick={() => setShowPreview((prev) => !prev)}
          >
            {showPreview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showPreview ? 'Hide Preview' : 'Preview Output'}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {contextPack?.sharedDir ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-background/40 px-3 py-2 font-mono text-[11px] text-muted-foreground">
            <span className="truncate">Output directory: {contextPack.sharedDir}</span>
            {contextPack.compiledAt ? (
              <span className="shrink-0 text-[10px]">
                Compiled {new Date(contextPack.compiledAt).toLocaleString()}
              </span>
            ) : null}
          </div>
        ) : null}

        {existingCount === 0 ? (
          <div className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
            Click <strong>Compile Context Pack</strong> to generate the 3 shared files into{' '}
            <code>.repo-brain/shared/</code>, then click <strong>Preview Output</strong> to inspect
            them.
          </div>
        ) : !showPreview ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-background/30 px-3 py-2.5 text-xs text-muted-foreground">
            <span>
              All {existingCount} Context Pack files are compiled on disk. Click{' '}
              <strong>Preview Output</strong> to inspect their contents.
            </span>
            <div className="flex flex-wrap gap-1.5">
              {files.map((f) => (
                <Badge key={f.fileName} variant="outline" className="font-mono text-[10px]">
                  {f.fileName}
                </Badge>
              ))}
            </div>
          </div>
        ) : (
          <Tabs defaultValue={files[0]?.fileName ?? 'BUSINESS_FLOWS.md'}>
            <TabsList className="h-auto flex-wrap">
              {files.map((file) => (
                <TabsTrigger key={file.fileName} value={file.fileName} className="text-xs">
                  {file.fileName}
                </TabsTrigger>
              ))}
            </TabsList>

            {files.map((file) => (
              <TabsContent key={file.fileName} value={file.fileName}>
                <CodePreviewPanel
                  title={file.fileName}
                  content={file.exists ? file.content : ''}
                  emptyText="File not compiled yet."
                  maxHeightClassName="max-h-96"
                />
              </TabsContent>
            ))}
          </Tabs>
        )}
      </CardContent>
    </Card>
  );
}

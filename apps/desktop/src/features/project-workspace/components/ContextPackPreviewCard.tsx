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
  const coreFiles = files.filter((f) => !f.fileName.startsWith('features/'));
  const shardFiles = files.filter((f) => f.fileName.startsWith('features/'));
  const existingCount = files.filter((f) => f.exists).length;
  const hasPreviewContent = files.some((f) => f.content.trim().length > 0);
  const allCompiled = files.length > 0 && existingCount === files.length;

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
          {allCompiled ? (
            <Badge className="border-emerald-500/35 bg-emerald-500/15 text-emerald-300">
              {existingCount}/{files.length} compiled
            </Badge>
          ) : hasPreviewContent ? (
            <Badge className="border-amber-500/35 bg-amber-500/15 text-amber-300">
              Draft preview ready
            </Badge>
          ) : (
            <Badge variant="secondary">{existingCount}/3 ready</Badge>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={!hasPreviewContent}
            onClick={() => setShowPreview((prev) => !prev)}
          >
            {showPreview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showPreview ? 'Hide Preview' : 'Preview Output'}
          </Button>
          {onCompile ? (
            <Button
              size="sm"
              disabled={isCompiling}
              className="bg-emerald-600 text-white hover:bg-emerald-500"
              onClick={onCompile}
            >
              <Lock className="h-3.5 w-3.5" />
              {isCompiling ? 'Compiling...' : 'Compile Context Pack'}
            </Button>
          ) : null}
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
            ) : hasPreviewContent ? (
              <span className="shrink-0 text-[10px] text-amber-300">
                Not compiled to disk yet
              </span>
            ) : null}
          </div>
        ) : null}

        {!hasPreviewContent && existingCount === 0 ? (
          <div className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
            Scan the repository first or click <strong>Compile Context Pack</strong> to generate the
            3 shared files into <code>.repo-brain/shared/</code>.
          </div>
        ) : !showPreview ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-background/30 px-3 py-2.5 text-xs text-muted-foreground">
            <span>
              {allCompiled
                ? `All ${existingCount} Context Pack files are compiled on disk. Click `
                : 'Live output preview is ready before writing files to disk. Click '}
              <strong>Preview Output</strong>
              {allCompiled
                ? ' to inspect their contents.'
                : ' to inspect the draft artifacts, then click '}
              {!allCompiled ? (
                <>
                  <strong>Compile Context Pack</strong> to write them into{' '}
                  <code>.repo-brain/shared/</code>.
                </>
              ) : null}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {coreFiles.map((f) => (
                <Badge key={f.fileName} variant="outline" className="font-mono text-[10px]">
                  {f.fileName}
                </Badge>
              ))}
              {shardFiles.length > 0 ? (
                <Badge variant="secondary" className="font-mono text-[10px]">
                  +{shardFiles.length} feature shard{shardFiles.length > 1 ? 's' : ''}
                </Badge>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {!allCompiled ? (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Preview mode: showing live output generated from indexed intelligence. Files have
                not been written to <code>.repo-brain/shared/</code> until you click{' '}
                <strong>Compile Context Pack</strong>.
              </div>
            ) : null}

            <Tabs defaultValue={files[0]?.fileName ?? 'BUSINESS_FLOWS.md'}>
              <TabsList className="h-auto flex-wrap">
                {files.map((file) => (
                  <TabsTrigger key={file.fileName} value={file.fileName} className="text-xs">
                    <span>{file.fileName}</span>
                    {!file.exists ? (
                      <span className="ml-1.5 rounded bg-amber-500/20 px-1 py-0.5 text-[9px] text-amber-300">
                        Draft
                      </span>
                    ) : null}
                  </TabsTrigger>
                ))}
              </TabsList>

              {files.map((file) => (
                <TabsContent key={file.fileName} value={file.fileName}>
                  <CodePreviewPanel
                    title={file.fileName}
                    content={file.content}
                    emptyText="No preview content available yet."
                    maxHeightClassName="max-h-96"
                  />
                </TabsContent>
              ))}
            </Tabs>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

import { FileText } from 'lucide-react';
import type { ContextPackPreviewDto } from '@repo-brain/contracts';
import { CodePreviewPanel } from '@/component/shared';
import {
  Badge,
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
}

export function ContextPackPreviewCard({ contextPack }: ContextPackPreviewCardProps) {
  if (!contextPack) return null;

  const existingCount = contextPack.files.filter((f) => f.exists).length;

  return (
    <Card className="py-5 gap-3">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <FileText className="h-4 w-4 text-emerald-400" />
          Compiled Shared Context Pack (<code>.repo-brain/shared/</code>)
        </CardTitle>
        <Badge variant="secondary">{existingCount}/5 ready</Badge>
      </CardHeader>

      <CardContent>
        {existingCount === 0 ? (
          <div className="text-sm text-muted-foreground">
            Click <strong>Compile &amp; Lock Context Pack</strong> above to generate all 5 shared
            files for App 2.
          </div>
        ) : (
          <Tabs defaultValue={contextPack.files[0]?.fileName ?? 'PLAYBOOK.md'}>
            <TabsList className="flex-wrap h-auto">
              {contextPack.files.map((file) => (
                <TabsTrigger key={file.fileName} value={file.fileName} className="text-xs">
                  {file.fileName}
                </TabsTrigger>
              ))}
            </TabsList>

            {contextPack.files.map((file) => (
              <TabsContent key={file.fileName} value={file.fileName}>
                <CodePreviewPanel
                  title={file.fileName}
                  content={file.exists ? file.content : ''}
                  emptyText="File not compiled yet."
                  maxHeightClassName="max-h-72"
                />
              </TabsContent>
            ))}
          </Tabs>
        )}
      </CardContent>
    </Card>
  );
}

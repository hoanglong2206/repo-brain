import { Plug } from 'lucide-react';
import type { ProjectSummaryDto } from '@repo-brain/contracts';
import { CodePreviewPanel } from '@/component/shared';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/component/ui';

export interface McpEndpointCardProps {
  daemonUrl: string;
  projects: ProjectSummaryDto[];
  selectedProject: ProjectSummaryDto | null;
  onSelectProjectId: (projectId: string) => void;
  llmMode: string;
}

export function McpEndpointCard({
  daemonUrl,
  projects,
  selectedProject,
  onSelectProjectId,
  llmMode,
}: McpEndpointCardProps) {
  const targetRepoPath = (selectedProject?.rootPath ?? 'D:/path/to/target-repo').replace(
    /\\/g,
    '/',
  );

  const streamableMcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'repo-brain': {
          url: `${daemonUrl}/mcp`,
          headers: {
            'x-repo-brain-project': targetRepoPath,
          },
        },
      },
    },
    null,
    2,
  );

  const stdioMcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'repo-brain': {
          command: 'node',
          args: ['apps/daemon/dist/mcp/stdio-entry.js'],
          env: {
            REPO_BRAIN_PROJECT_ROOT: targetRepoPath,
            REPO_BRAIN_LLM_MODE: llmMode,
          },
        },
      },
    },
    null,
    2,
  );

  return (
    <Card className="gap-3 py-5">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-1">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Plug className="h-4 w-4 text-indigo-400" />
            App 2 MCP Integration Template
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Select an indexed repository to pre-fill its exact project path for Cursor, Claude
            Code, or Antigravity MCP config.
          </p>
        </div>

        {projects.length > 0 && selectedProject ? (
          <Select value={selectedProject.id} onValueChange={onSelectProjectId}>
            <SelectTrigger className="h-8 w-64 font-mono text-xs" aria-label="Target repository">
              <SelectValue placeholder="Choose target repository" />
            </SelectTrigger>
            <SelectContent>
              {projects.map((proj) => (
                <SelectItem key={proj.id} value={proj.id} className="font-mono text-xs">
                  {proj.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </CardHeader>

      <CardContent>
        <Tabs defaultValue="http" className="space-y-2.5">
          <TabsList className="w-fit">
            <TabsTrigger value="http" className="text-xs">
              Streamable HTTP (Daemon Live)
            </TabsTrigger>
            <TabsTrigger value="stdio" className="text-xs">
              Stdio (Standalone Process)
            </TabsTrigger>
          </TabsList>

          <TabsContent value="http">
            <CodePreviewPanel
              title="MCP Streamable HTTP Config"
              content={streamableMcpSnippet}
              maxHeightClassName="max-h-52"
            />
          </TabsContent>

          <TabsContent value="stdio">
            <CodePreviewPanel
              title="MCP Stdio Config"
              content={stdioMcpSnippet}
              maxHeightClassName="max-h-52"
            />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

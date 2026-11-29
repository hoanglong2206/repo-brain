import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { LlmMode } from '@repo-brain/core-domain';
import { logger } from '../logger.js';
import { ProjectRegistry } from '../project-registry.js';
import { createRepoBrainMcpServer } from './mcp-server.js';

async function main(): Promise<void> {
  const llmMode = (process.env.REPO_BRAIN_LLM_MODE as LlmMode | undefined) ?? 'deterministic-only';
  const registry = new ProjectRegistry(llmMode);
  const mcpServer = createRepoBrainMcpServer(registry, process.env.REPO_BRAIN_PROJECT_ROOT);
  const transport = new StdioServerTransport();

  await mcpServer.connect(transport);
  logger.info({ component: 'daemon.mcp.stdio' }, 'repo-brain MCP Stdio Server connected');
}

main().catch((err) => {
  logger.error({ component: 'daemon.mcp.stdio', err: String(err) }, 'MCP Stdio Server failed');
  process.exit(1);
});

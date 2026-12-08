import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  type ExemplarEntry,
  type VerificationProfileEntry,
  GetGoldenExemplarsOutputSchema,
  GetProjectPlaybookOutputSchema,
  GetVerificationProfileOutputSchema,
  PlanTaskContextOutputSchema,
  QueryImpactSubgraphOutputSchema,
} from '@repo-brain/contracts';
import type { ManagedProject, ProjectRegistry } from '../project-registry.js';
import { createCorrelationId, logger } from '../logger.js';
import { buildTaskContextBundle } from '../task-bundle.js';

export function createRepoBrainMcpServer(
  registry: ProjectRegistry,
  projectRootOverride?: string,
): McpServer {
  const server = new McpServer({
    name: 'repo-brain',
    version: '0.1.0',
  });

  const getProject = (): ManagedProject => registry.resolveProjectForMcp(projectRootOverride);

  server.tool(
    'get_project_playbook',
    'Read compiled architecture playbook, domain glossary, and verified flows for the target repository.',
    {
      domains: z.array(z.string()).optional(),
    },
    async ({ domains }) => {
      const correlationId = createCorrelationId('mcp');
      const project = getProject();
      const sharedDir = join(project.rootPath, '.repo-brain', 'shared');
      const flowsPackPath = join(sharedDir, 'BUSINESS_FLOWS.md');
      const legacyPlaybookPath = join(sharedDir, 'PLAYBOOK.md');

      let playbookMarkdown = existsSync(flowsPackPath)
        ? readFileSync(flowsPackPath, 'utf8')
        : existsSync(legacyPlaybookPath)
          ? readFileSync(legacyPlaybookPath, 'utf8')
          : `# ${project.name} Business Flows (Uncompiled)\n\n${project.metadata.architectureSummary ?? 'Run scan and compile to generate BUSINESS_FLOWS.md.'}`;

      if (domains && domains.length > 0) {
        playbookMarkdown = filterPlaybookByDomains(playbookMarkdown, sharedDir, domains);
      }

      const flows = await project.repository.getBusinessFlows();
      const availableDomains = Array.from(new Set(flows.map((f) => f.domain)));

      const payload = GetProjectPlaybookOutputSchema.parse({
        projectRoot: project.rootPath,
        playbookMarkdown,
        domains: domains ?? availableDomains,
        compiledAt: project.metadata.compiledAt,
      });

      logger.info({ component: 'daemon.mcp', tool: 'get_project_playbook', correlationId });
      return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
      };
    },
  );

  server.tool(
    'query_impact_subgraph',
    'Query FTS5 + 2-hop BFS impact subgraph with co-change enrichment, hotspot warnings, legacy_ignore filtering, and Token Budget Guard.',
    {
      query: z.string().min(1),
      entryFiles: z.array(z.string()).optional(),
      depth: z.number().int().min(1).max(5).default(2),
      maxTokens: z.number().int().min(200).max(50000).default(6000),
    },
    async ({ query, entryFiles, depth, maxTokens }) => {
      const correlationId = createCorrelationId('mcp');
      const project = getProject();
      const result = await project.queryImpactSubgraph.execute({
        query,
        entryFiles,
        depth,
        maxTokens,
      });

      if (!result.ok) {
        return {
          isError: true,
          content: [{ type: 'text', text: result.error.message }],
        };
      }

      const payload = QueryImpactSubgraphOutputSchema.parse(result.value);
      logger.info({
        component: 'daemon.mcp',
        tool: 'query_impact_subgraph',
        correlationId,
        estimatedTokens: payload.estimatedTokens,
        truncated: payload.truncated,
      });

      return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
      };
    },
  );

  server.tool(
    'get_golden_exemplars',
    'Fetch 1-2 clean, recent Golden Exemplars representing a target implementation category (e.g. api-endpoint, domain-service, ui-component).',
    {
      category: z.string().min(1),
    },
    async ({ category }) => {
      const correlationId = createCorrelationId('mcp');
      const project = getProject();
      const sharedDir = join(project.rootPath, '.repo-brain', 'shared');
      const specPath = join(sharedDir, 'PROJECT_SPEC.json');
      const legacyExPath = join(sharedDir, 'EXEMPLARS.json');

      let exemplars: ExemplarEntry[] = project.metadata.exemplars;
      if (existsSync(specPath)) {
        const parsed = JSON.parse(readFileSync(specPath, 'utf8')) as {
          exemplars?: ExemplarEntry[];
        };
        exemplars = parsed.exemplars ?? exemplars;
      } else if (existsSync(legacyExPath)) {
        const parsed = JSON.parse(readFileSync(legacyExPath, 'utf8')) as {
          exemplars?: ExemplarEntry[];
        };
        exemplars = parsed.exemplars ?? exemplars;
      }

      const needle = category.toLowerCase();
      const filtered = exemplars.filter(
        (ex) =>
          ex.category.toLowerCase().includes(needle) ||
          ex.title.toLowerCase().includes(needle),
      );

      const payload = GetGoldenExemplarsOutputSchema.parse({
        category,
        exemplars: filtered.length > 0 ? filtered : exemplars.slice(0, 2),
      });

      logger.info({ component: 'daemon.mcp', tool: 'get_golden_exemplars', correlationId });
      return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
      };
    },
  );

  server.tool(
    'get_verification_profile',
    'Return lint, typecheck, test, and build verification commands mapped to affected file paths.',
    {
      affectedPaths: z.array(z.string()).min(1),
    },
    async ({ affectedPaths }) => {
      const correlationId = createCorrelationId('mcp');
      const project = getProject();
      const sharedDir = join(project.rootPath, '.repo-brain', 'shared');
      const specPath = join(sharedDir, 'PROJECT_SPEC.json');
      const legacyVerPath = join(sharedDir, 'VERIFICATION.json');

      let profiles: VerificationProfileEntry[] = project.metadata.verificationProfiles;
      if (existsSync(specPath)) {
        const parsed = JSON.parse(readFileSync(specPath, 'utf8')) as {
          verificationProfiles?: VerificationProfileEntry[];
        };
        profiles = parsed.verificationProfiles ?? profiles;
      } else if (existsSync(legacyVerPath)) {
        const parsed = JSON.parse(readFileSync(legacyVerPath, 'utf8')) as {
          profiles?: VerificationProfileEntry[];
        };
        profiles = parsed.profiles ?? profiles;
      } else if (profiles.length === 0) {
        profiles = await project.workspaceReader.detectVerificationProfiles(project.rootPath);
      }

      const matchedProfiles = profiles.filter((profile) => {
        if (profile.scopeGlob === '**/*') return true;
        const prefix = profile.scopeGlob.replace(/\/\*\*$/, '').replace(/\*+$/, '');
        return affectedPaths.some((p) => p.replace(/\\/g, '/').startsWith(prefix));
      });

      const payload = GetVerificationProfileOutputSchema.parse({
        affectedPaths,
        matchedProfiles: matchedProfiles.length > 0 ? matchedProfiles : profiles,
      });

      logger.info({ component: 'daemon.mcp', tool: 'get_verification_profile', correlationId });
      return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
      };
    },
  );

  server.tool(
    'plan_task_context',
    'Build a unified, token-budgeted Pre-Plan Feature Bundle (matched flows, key signatures & security guards, DB impact & next migration sequence, whereToCreate slots, exemplars, and verification commands) for a coding task.',
    {
      task: z.string().min(1),
      entryFiles: z.array(z.string()).optional(),
      maxTokens: z.number().int().min(400).max(50000).default(5000),
    },
    async ({ task, entryFiles, maxTokens }) => {
      const correlationId = createCorrelationId('mcp');
      const project = getProject();
      try {
        const bundle = await buildTaskContextBundle(project, { task, entryFiles, maxTokens });
        const payload = PlanTaskContextOutputSchema.parse(bundle);
        logger.info({
          component: 'daemon.mcp',
          tool: 'plan_task_context',
          correlationId,
          estimatedTokens: payload.estimatedTokens,
          matchedFlows: payload.matchedFlows.length,
        });
        return {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: err instanceof Error ? err.message : 'Failed to build task context bundle.',
            },
          ],
        };
      }
    },
  );

  return server;
}

function filterPlaybookByDomains(markdown: string, sharedDir: string, domains: string[]): string {
  const needles = domains.map((d) => d.trim().toLowerCase()).filter(Boolean);
  if (needles.length === 0) return markdown;
  const matchesNeedles = (text: string): boolean => {
    const lower = text.toLowerCase();
    return needles.some((needle) => lower.includes(needle));
  };

  const lines = markdown.split(/\r?\n/);
  const kept: string[] = [];
  let currentH2 = '';
  let featureBlock: string[] = [];

  const flushFeatureBlock = () => {
    if (featureBlock.length === 0) return;
    if (matchesNeedles(featureBlock.join('\n'))) {
      kept.push(...featureBlock);
    }
    featureBlock = [];
  };

  for (const line of lines) {
    if (line.startsWith('## ')) {
      flushFeatureBlock();
      currentH2 = line;
      kept.push(line);
      continue;
    }

    if (currentH2.startsWith('## 4.') && line.startsWith('### ')) {
      flushFeatureBlock();
      featureBlock.push(line);
      continue;
    }

    if (featureBlock.length > 0) {
      featureBlock.push(line);
      continue;
    }

    if (currentH2.startsWith('## 2.') && line.startsWith('|')) {
      const isHeader = line.startsWith('| Feature') || line.startsWith('| :---');
      if (isHeader || matchesNeedles(line)) {
        kept.push(line);
      }
      continue;
    }

    if (currentH2.startsWith('## 5.') && line.startsWith('- ')) {
      if (matchesNeedles(line)) kept.push(line);
      continue;
    }

    kept.push(line);
  }
  flushFeatureBlock();

  const featuresDir = join(sharedDir, 'features');
  const shardContents: string[] = [];
  if (existsSync(featuresDir)) {
    for (const fileName of readdirSync(featuresDir).sort()) {
      if (!fileName.endsWith('.md')) continue;
      if (matchesNeedles(fileName)) {
        shardContents.push(readFileSync(join(featuresDir, fileName), 'utf8'));
      }
    }
  }

  return shardContents.length > 0
    ? `${kept.join('\n').trimEnd()}\n\n${shardContents.join('\n\n')}`
    : kept.join('\n');
}

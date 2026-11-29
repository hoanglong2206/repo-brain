import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  type ExemplarEntry,
  type VerificationProfileEntry,
  GetGoldenExemplarsOutputSchema,
  GetProjectPlaybookOutputSchema,
  GetVerificationProfileOutputSchema,
  ProposeLearnedRuleOutputSchema,
  QueryImpactSubgraphOutputSchema,
} from '@repo-brain/contracts';
import type { ManagedProject, ProjectRegistry } from '../project-registry.js';
import { createCorrelationId, logger } from '../logger.js';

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
    'Read compiled architecture playbook, domain glossary, and approved learned rules for the target repository.',
    {
      domains: z.array(z.string()).optional(),
    },
    async ({ domains }) => {
      const correlationId = createCorrelationId('mcp');
      const project = getProject();
      const sharedDir = join(project.rootPath, '.repo-brain', 'shared');
      const playbookPath = join(sharedDir, 'PLAYBOOK.md');
      const rulesPath = join(sharedDir, 'LEARNED_RULES.md');

      let playbookMarkdown = existsSync(playbookPath)
        ? readFileSync(playbookPath, 'utf8')
        : `# ${project.name} Playbook (Uncompiled)\n\n${project.metadata.architectureSummary ?? 'Run scan and compile to generate PLAYBOOK.md.'}`;

      if (domains && domains.length > 0) {
        const lines = playbookMarkdown.split('\n');
        const filtered = lines.filter(
          (line) =>
            line.startsWith('#') ||
            domains.some((d) => line.toLowerCase().includes(d.toLowerCase())),
        );
        if (filtered.length > 0) {
          playbookMarkdown = filtered.join('\n');
        }
      }

      const learnedRulesMarkdown = existsSync(rulesPath)
        ? readFileSync(rulesPath, 'utf8')
        : '*(No compiled learned rules yet.)*';

      const flows = await project.repository.getBusinessFlows();
      const availableDomains = Array.from(new Set(flows.map((f) => f.domain)));

      const payload = GetProjectPlaybookOutputSchema.parse({
        projectRoot: project.rootPath,
        playbookMarkdown,
        learnedRulesMarkdown,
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
      const exPath = join(project.rootPath, '.repo-brain', 'shared', 'EXEMPLARS.json');

      let exemplars: ExemplarEntry[] = project.metadata.exemplars;
      if (existsSync(exPath)) {
        const parsed = JSON.parse(readFileSync(exPath, 'utf8')) as {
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
      const verPath = join(project.rootPath, '.repo-brain', 'shared', 'VERIFICATION.json');

      let profiles: VerificationProfileEntry[] = project.metadata.verificationProfiles;
      if (existsSync(verPath)) {
        const parsed = JSON.parse(readFileSync(verPath, 'utf8')) as {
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
    'propose_learned_rule',
    'Queue a new rule learned from a PR review comment into Pending Rules for human approval on the Desktop UI.',
    {
      prContext: z.string().min(1),
      reviewComment: z.string().min(1),
      suggestedScope: z.string().min(1),
    },
    async ({ prContext, reviewComment, suggestedScope }) => {
      const correlationId = createCorrelationId('mcp');
      const project = getProject();
      const result = await project.proposeLearnedRule.execute({
        prContext,
        reviewComment,
        suggestedScope,
      });

      if (!result.ok) {
        return {
          isError: true,
          content: [{ type: 'text', text: result.error.message }],
        };
      }

      const payload = ProposeLearnedRuleOutputSchema.parse({
        rule: result.value,
        queuedForReview: true,
      });

      logger.info({
        component: 'daemon.mcp',
        tool: 'propose_learned_rule',
        correlationId,
        ruleId: payload.rule.id,
      });

      return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
      };
    },
  );

  return server;
}

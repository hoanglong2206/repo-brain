import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  ConventionsPack,
  ExemplarsPack,
  GitRulesPack,
  VerificationPack,
} from '@repo-brain/contracts';
import type { CompileOutput, ContextPackInput, IContextCompiler } from '@repo-brain/core-domain';

export class SharedContextCompiler implements IContextCompiler {
  async compile(input: ContextPackInput): Promise<CompileOutput> {
    const sharedDir = join(input.projectRoot, '.repo-brain', 'shared');
    await mkdir(sharedDir, { recursive: true });

    const compiledAt = new Date().toISOString();

    const conventions: ConventionsPack = {
      version: '1.0.0',
      generatedAt: compiledAt,
      activeNamingRules: input.namingRules,
      legacyIgnore: input.legacyIgnore,
      conflictsResolved: input.conflictsResolved,
    };

    const gitRules: GitRulesPack = {
      version: '1.0.0',
      generatedAt: compiledAt,
      branchPatterns: input.gitRules.branchPatterns,
      commitMessageRegex: input.gitRules.commitMessageRegex,
      commitTypes: input.gitRules.commitTypes,
      prChecklist: input.gitRules.prChecklist,
    };

    const exemplars: ExemplarsPack = {
      version: '1.0.0',
      generatedAt: compiledAt,
      exemplars: input.exemplars,
    };

    const verification: VerificationPack = {
      version: '1.0.0',
      generatedAt: compiledAt,
      profiles: input.verificationProfiles,
    };

    const playbookMd = renderPlaybookMarkdown(input, compiledAt);

    const filesToWrite: Array<[string, string]> = [
      ['PLAYBOOK.md', playbookMd],
      ['CONVENTIONS.json', JSON.stringify(conventions, null, 2) + '\n'],
      ['GIT_RULES.json', JSON.stringify(gitRules, null, 2) + '\n'],
      ['EXEMPLARS.json', JSON.stringify(exemplars, null, 2) + '\n'],
      ['VERIFICATION.json', JSON.stringify(verification, null, 2) + '\n'],
    ];

    const generatedFiles: string[] = [];
    for (const [fileName, content] of filesToWrite) {
      const targetPath = join(sharedDir, fileName);
      await writeFile(targetPath, content, 'utf8');
      generatedFiles.push(fileName);
    }

    return {
      outputDir: sharedDir,
      generatedFiles,
      compiledAt,
    };
  }
}

function renderPlaybookMarkdown(input: ContextPackInput, compiledAt: string): string {
  const flowsSection =
    input.businessFlows.length > 0
      ? input.businessFlows
          .map(
            (flow) =>
              `### ${flow.name} (${flow.domain})${flow.verified ? ' [VERIFIED]' : ''}\n- **Summary:** ${flow.summary}\n- **Path:** ${flow.pathNodes.join(' -> ')}`,
          )
          .join('\n\n')
      : '*(No business flows synthesized yet)*';

  const classification = input.technologyProfile?.classification;
  const classificationLines = classification
    ? [
        `- **Project Type:** ${classification.archetypeLabel}`,
        `- **Purpose:** ${classification.purposeSummary}`,
        ...(classification.primaryStack.length > 0
          ? [`- **Primary Stack:** ${classification.primaryStack.join(', ')}`]
          : []),
      ]
    : [];

  const dbSection =
    input.dbEntities && input.dbEntities.length > 0
      ? input.dbEntities
          .map((entity) => {
            const cols = entity.columns
              .slice(0, 10)
              .map((c) => `${c.name}: ${c.type}${c.isPrimaryKey ? ' (PK)' : ''}`)
              .join(', ');
            const rels =
              entity.relations.length > 0
                ? ` | Relations: ${entity.relations.map((r) => `${r.field} -> ${r.targetTable}`).join(', ')}`
                : '';
            return `- **${entity.schemaName}.${entity.tableName}** (${entity.columns.length} cols): ${cols || 'no scalar columns'}${rels}`;
          })
          .join('\n')
      : '';

  return [
    `# ${input.projectName} — Architecture Playbook`,
    '',
    `> Compiled by \`repo-brain\` at \`${compiledAt}\``,
    '',
    '## 1. Architecture Overview',
    input.architectureOverview,
    '',
    ...classificationLines,
    `- **Active Files Indexed:** ${input.filesCount}`,
    `- **Symbols Indexed:** ${input.symbolsCount}`,
    `- **Database Entities:** ${input.dbEntitiesCount}`,
    '',
    '## 2. Verified & Synthesized Business Flows',
    flowsSection,
    ...(dbSection ? ['', '## 3. Database Schema Overview', dbSection] : []),
    '',
  ].join('\n');
}

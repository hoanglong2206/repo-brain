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
    const learnedRulesMd = renderLearnedRulesMarkdown(input, compiledAt);

    const filesToWrite: Array<[string, string]> = [
      ['PLAYBOOK.md', playbookMd],
      ['CONVENTIONS.json', JSON.stringify(conventions, null, 2) + '\n'],
      ['GIT_RULES.json', JSON.stringify(gitRules, null, 2) + '\n'],
      ['EXEMPLARS.json', JSON.stringify(exemplars, null, 2) + '\n'],
      ['VERIFICATION.json', JSON.stringify(verification, null, 2) + '\n'],
      ['LEARNED_RULES.md', learnedRulesMd],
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
  const glossaryEntries = Object.entries(input.domainGlossary);
  const glossarySection =
    glossaryEntries.length > 0
      ? glossaryEntries.map(([term, desc]) => `- **${term}**: ${desc}`).join('\n')
      : '- *(No domain glossary entries compiled yet)*';

  const flowsSection =
    input.businessFlows.length > 0
      ? input.businessFlows
          .map(
            (flow) =>
              `### ${flow.name} (${flow.domain})${flow.verified ? ' [VERIFIED]' : ''}\n- **Summary:** ${flow.summary}\n- **Path:** ${flow.pathNodes.join(' -> ')}`,
          )
          .join('\n\n')
      : '*(No business flows synthesized yet)*';

  return [
    `# ${input.projectName} — Architecture Playbook`,
    '',
    `> Compiled by \`repo-brain\` at \`${compiledAt}\``,
    '',
    '## 1. Architecture Overview',
    input.architectureOverview,
    '',
    `- **Active Files Indexed:** ${input.filesCount}`,
    `- **Symbols Indexed:** ${input.symbolsCount}`,
    `- **Database Entities:** ${input.dbEntitiesCount}`,
    `- **Legacy Ignore Paths:** ${input.legacyIgnore.length}`,
    '',
    '## 2. Domain Glossary',
    glossarySection,
    '',
    '## 3. Verified & Synthesized Business Flows',
    flowsSection,
    '',
  ].join('\n');
}

function renderLearnedRulesMarkdown(input: ContextPackInput, compiledAt: string): string {
  const header = [
    `# ${input.projectName} — Approved Learned Rules`,
    '',
    `> Updated at \`${compiledAt}\`. Only rules approved by human reviewers are compiled here.`,
    '',
  ];

  if (input.approvedLearnedRules.length === 0) {
    return [...header, '*(No approved learned rules yet.)*', ''].join('\n');
  }

  const body = input.approvedLearnedRules.map((rule) =>
    [
      `## ${rule.title}`,
      `- **ID:** \`${rule.id}\``,
      `- **Scope:** \`${rule.scopeGlob}\``,
      `- **Source PR:** ${rule.sourcePr}`,
      `- **Rule:** ${rule.ruleText}`,
      '',
    ].join('\n'),
  );

  return [...header, ...body].join('\n');
}

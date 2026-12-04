import { basename } from 'node:path';
import { simpleGit } from 'simple-git';
import type {
  CoChangePair,
  ConflictItem,
  GitDiffEntry,
  GitMiningOptions,
  GitMiningResult,
  GitRulesSummary,
  IGitMiner,
  NamingConventionRule,
} from '@repo-brain/core-domain';

interface ParsedCommitRecord {
  sha: string;
  dateIso: string;
  subject: string;
  files: string[];
}

export class GitIntelligenceMiner implements IGitMiner {
  async mineRepository(
    repoRoot: string,
    files: string[],
    options: GitMiningOptions,
  ): Promise<GitMiningResult> {
    const git = simpleGit(repoRoot);
    let currentBranch = 'main';
    let headSha: string | null = null;
    let commits: ParsedCommitRecord[] = [];
    let branchNames: string[] = [];

    try {
      const isRepo = await git.checkIsRepo();
      if (isRepo) {
        try {
          const revBranch = await git.raw(['rev-parse', '--abbrev-ref', 'HEAD']);
          currentBranch = revBranch.trim() || 'main';
        } catch {
          currentBranch = 'main';
        }

        try {
          const revHead = await git.raw(['rev-parse', 'HEAD']);
          headSha = revHead.trim() || null;
        } catch {
          headSha = null;
        }

        if (headSha) {
          const maxCommits = options.maxCommits ?? 300;
          const rawLog = await git.raw([
            'log',
            `-n`,
            String(maxCommits),
            '--name-only',
            '--pretty=format:__RB_COMMIT__|%H|%aI|%s',
          ]);
          commits = parseGitLogOutput(rawLog);
        }

        try {
          const branchSummary = await git.branchLocal();
          branchNames = branchSummary.all;
        } catch {
          branchNames = [];
        }
      }
    } catch {
      // Target may be a non-git directory or an empty git repo without commits yet
    }

    const nowMs = Date.now();
    const recencyWindowMs = options.recencyWindowDays * 24 * 60 * 60 * 1000;

    const fileRecencyScores: Record<string, number> = {};
    const fileFixCounts: Record<string, number> = {};
    const fileCommitCounts: Record<string, number> = {};
    const pairCounts = new Map<string, { count: number; lastSeenAt: string }>();

    for (const commit of commits) {
      const commitMs = Date.parse(commit.dateIso) || nowMs;
      const ageMs = Math.max(0, nowMs - commitMs);
      const recencyWeight = ageMs <= recencyWindowMs ? 1 : Math.exp(-(ageMs - recencyWindowMs) / recencyWindowMs);

      const isFixCommit = isHotspotFixCommit(commit.subject, options.hotspotCommitPrefixes);

      const uniqueFiles = Array.from(new Set(commit.files.map((f) => normalizeGitPath(f))));
      for (const file of uniqueFiles) {
        fileCommitCounts[file] = (fileCommitCounts[file] ?? 0) + 1;
        fileRecencyScores[file] = Math.max(fileRecencyScores[file] ?? 0, recencyWeight);
        if (isFixCommit) {
          fileFixCounts[file] = (fileFixCounts[file] ?? 0) + 1;
        }
      }

      // Limit pairwise co-change explosion on huge monolithic commits (> 30 files)
      if (uniqueFiles.length >= 2 && uniqueFiles.length <= 30) {
        for (let i = 0; i < uniqueFiles.length; i++) {
          for (let j = i + 1; j < uniqueFiles.length; j++) {
            const a = uniqueFiles[i]!;
            const b = uniqueFiles[j]!;
            const [fileA, fileB] = a < b ? [a, b] : [b, a];
            const key = `${fileA}|||${fileB}`;
            const prev = pairCounts.get(key);
            if (!prev) {
              pairCounts.set(key, { count: 1, lastSeenAt: commit.dateIso });
            } else {
              prev.count += 1;
              if (commit.dateIso > prev.lastSeenAt) prev.lastSeenAt = commit.dateIso;
            }
          }
        }
      }
    }

    const fileHotspotScores: Record<string, number> = {};
    for (const file of files) {
      const total = fileCommitCounts[file] ?? 0;
      const fixes = fileFixCounts[file] ?? 0;
      fileHotspotScores[file] = total > 0 ? Number((fixes / Math.max(total, 1)).toFixed(3)) : 0;
      if (fileRecencyScores[file] === undefined) {
        fileRecencyScores[file] = 0.5;
      }
    }

    const coChanges: CoChangePair[] = [];
    for (const [key, stat] of pairCounts.entries()) {
      const [fileA, fileB] = key.split('|||');
      if (!fileA || !fileB) continue;
      const countA = fileCommitCounts[fileA] ?? 1;
      const countB = fileCommitCounts[fileB] ?? 1;
      // Conditional probability max(P(B|A), P(A|B))
      const confidence = Math.min(1, Number((stat.count / Math.min(countA, countB)).toFixed(3)));
      if (stat.count >= 2 || confidence >= 0.5) {
        coChanges.push({
          fileA,
          fileB,
          coCommitCount: stat.count,
          confidenceScore: confidence,
          lastSeenAt: stat.lastSeenAt,
        });
      }
    }

    const { namingRules, conflicts: namingConflicts } = analyzeNamingAndConflicts(
      files,
      fileRecencyScores,
    );
    const { gitRules, gitConflict } = inferGitRules(commits, branchNames, fileRecencyScores);
    const conflicts = gitConflict ? [...namingConflicts, gitConflict] : namingConflicts;

    return {
      currentBranch,
      headSha,
      coChanges,
      fileHotspotScores,
      fileRecencyScores,
      namingRules,
      gitRules,
      conflicts,
    };
  }

  async getDiffSince(
    repoRoot: string,
    fromSha: string | null,
  ): Promise<{ currentBranch: string; headSha: string | null; entries: GitDiffEntry[] }> {
    const git = simpleGit(repoRoot);
    let currentBranch: string;
    let headSha: string | null;

    try {
      currentBranch = (await git.raw(['rev-parse', '--abbrev-ref', 'HEAD'])).trim() || 'main';
    } catch {
      currentBranch = 'main';
    }

    try {
      headSha = (await git.raw(['rev-parse', 'HEAD'])).trim() || null;
    } catch {
      headSha = null;
    }

    if (!fromSha || !headSha || fromSha === headSha) {
      return { currentBranch, headSha, entries: [] };
    }

    const rawDiff = await git.raw(['diff', '--name-status', fromSha, 'HEAD']);
    const entries: GitDiffEntry[] = [];

    for (const line of rawDiff.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parts = trimmed.split(/\t+/);
      const statusCode = parts[0] ?? '';

      if (statusCode.startsWith('R') && parts[1] && parts[2]) {
        entries.push({
          status: 'renamed',
          previousPath: normalizeGitPath(parts[1]),
          filePath: normalizeGitPath(parts[2]),
        });
      } else if (statusCode === 'A' && parts[1]) {
        entries.push({ status: 'added', filePath: normalizeGitPath(parts[1]) });
      } else if (statusCode === 'D' && parts[1]) {
        entries.push({ status: 'deleted', filePath: normalizeGitPath(parts[1]) });
      } else if (parts[1]) {
        entries.push({ status: 'modified', filePath: normalizeGitPath(parts[1]) });
      }
    }

    return { currentBranch, headSha, entries };
  }

  async getCommitRange(
    repoRoot: string,
    fromSha: string | null,
    toSha: string | null,
  ): Promise<Array<{ sha: string; subject: string }>> {
    if (!fromSha) return [];
    const git = simpleGit(repoRoot);
    const range = toSha ? `${fromSha}..${toSha}` : `${fromSha}..HEAD`;
    try {
      const raw = await git.raw(['log', '-n', '30', '--no-merges', '--pretty=format:%h|%s', range]);
      return raw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const sep = line.indexOf('|');
          if (sep < 0) return { sha: line.slice(0, 7), subject: line };
          return {
            sha: line.slice(0, sep).trim(),
            subject: line.slice(sep + 1).trim(),
          };
        })
        .filter((entry) => Boolean(entry.subject));
    } catch {
      return [];
    }
  }
}

function normalizeGitPath(rawPath: string): string {
  let clean = rawPath.trim();
  if (clean.startsWith('"') && clean.endsWith('"') && clean.length >= 2) {
    clean = clean.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return clean.replace(/\\/g, '/');
}

function isHotspotFixCommit(subject: string, configuredPrefixes: string[]): boolean {
  const trimmed = subject.trim();
  const lower = trimmed.toLowerCase();
  if (configuredPrefixes.some((p) => lower.startsWith(p.toLowerCase()))) {
    return true;
  }
  // Support bracketed prefixes (`[fix]: ...`, `[hotfix] ...`) and scoped Conventional Commits (`fix(auth): ...`, `fix!: ...`)
  return /^(?:\[(?:fix|hotfix|bugfix)\]|(?:fix|hotfix|bugfix)(?:\([^)]+\))?[!:]?)(?:[:\s]|$)/i.test(
    trimmed,
  );
}

function parseGitLogOutput(raw: string): ParsedCommitRecord[] {
  const records: ParsedCommitRecord[] = [];
  let current: ParsedCommitRecord | null = null;

  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('__RB_COMMIT__|')) {
      if (current) records.push(current);
      const [, sha = '', dateIso = '', ...subjectParts] = line.split('|');
      current = {
        sha,
        dateIso,
        subject: subjectParts.join('|'),
        files: [],
      };
    } else if (current && line.trim()) {
      current.files.push(normalizeGitPath(line));
    }
  }
  if (current) records.push(current);
  return records;
}

function analyzeNamingAndConflicts(
  files: string[],
  recencyScores: Record<string, number>,
): { namingRules: NamingConventionRule[]; conflicts: ConflictItem[] } {
  const kebabFiles: string[] = [];
  const camelOrPascalFiles: string[] = [];

  for (const file of files) {
    const name = basename(file).replace(/\.[^.]+$/, '');
    if (!name || name.startsWith('.')) continue;
    if (/^[a-z0-9]+(-[a-z0-9]+)*(\.[a-z0-9-]+)*$/.test(name)) {
      kebabFiles.push(file);
    } else if (/[A-Z]/.test(name) || /_/.test(name)) {
      camelOrPascalFiles.push(file);
    }
  }

  const avgRecency = (list: string[]): number => {
    if (list.length === 0) return 0;
    const sum = list.reduce((acc, f) => acc + (recencyScores[f] ?? 0.5), 0);
    return Number((sum / list.length).toFixed(2));
  };

  const totalTyped = Math.max(1, kebabFiles.length + camelOrPascalFiles.length);
  const kebabConf = Number((kebabFiles.length / totalTyped).toFixed(2));

  const namingRules: NamingConventionRule[] = [
    {
      scope: '**/*.{ts,tsx,js,jsx}',
      pattern: kebabFiles.length >= camelOrPascalFiles.length ? '^[a-z0-9-]+(\\.[a-z0-9-]+)*$' : '^[A-Za-z0-9]+$',
      description:
        kebabFiles.length >= camelOrPascalFiles.length
          ? 'kebab-case filenames across modules'
          : 'PascalCase/camelCase filenames',
      confidence: Math.max(kebabConf, Number((1 - kebabConf).toFixed(2))),
    },
  ];

  const conflicts: ConflictItem[] = [];
  if (kebabFiles.length > 0 && camelOrPascalFiles.length > 0) {
    const kebabScore = avgRecency(kebabFiles);
    const otherScore = avgRecency(camelOrPascalFiles);
    const kebabDominates = kebabFiles.length >= camelOrPascalFiles.length;

    conflicts.push({
      id: 'conflict_filename_casing',
      category: 'naming',
      title: 'Inconsistent filename casing convention detected',
      description:
        'Repository contains both kebab-case and PascalCase/camelCase/snake_case source files.',
      dominantPattern: kebabDominates ? 'kebab-case (e.g. user-service.ts)' : 'PascalCase/camelCase',
      legacyPattern: kebabDominates ? 'PascalCase/camelCase/snake_case' : 'kebab-case',
      dominantFiles: (kebabDominates ? kebabFiles : camelOrPascalFiles).slice(0, 15),
      legacyFiles: (kebabDominates ? camelOrPascalFiles : kebabFiles).slice(0, 15),
      recencyScoreDominant: kebabDominates ? kebabScore : otherScore,
      recencyScoreLegacy: kebabDominates ? otherScore : kebabScore,
      resolution: 'pending',
    });
  }

  return { namingRules, conflicts };
}

function inferGitRules(
  commits: ParsedCommitRecord[],
  branchNames: string[],
  recencyScores: Record<string, number>,
): { gitRules: GitRulesSummary; gitConflict: ConflictItem | null } {
  const conventionalRe =
    /^(?:(feat|fix|refactor|docs|test|chore|perf|build)(?:\([a-z0-9-]+\))?!?:|\[(feat|fix|refactor|docs|test|chore|hotfix|bugfix)\]\s*:?)\s+.+/i;
  const conventionalCommits = commits.filter((c) => conventionalRe.test(c.subject));
  const nonConventionalCommits = commits.filter((c) => !conventionalRe.test(c.subject));
  const conventionalCount = conventionalCommits.length;
  const usesConventional = commits.length === 0 || conventionalCount >= commits.length * 0.4;
  const usesBracketed = commits.some((c) => /^\[[a-z0-9-]+\]/i.test(c.subject.trim()));

  const detectedSlashBranches = branchNames.filter((b) => b.includes('/')).slice(0, 6);
  const detectedUnderscoreBranches = branchNames
    .filter((b) => /^(feat|feature|fix|hotfix|chore|refactor)_/i.test(b))
    .slice(0, 6);
  const branchPatterns =
    detectedSlashBranches.length > 0 || detectedUnderscoreBranches.length > 0
      ? Array.from(
          new Set([
            ...detectedSlashBranches.map((b) => `${b.split('/')[0]}/<short-description>`),
            ...detectedUnderscoreBranches.map((b) => `${b.split('_')[0]}_<snake_case_topic>`),
          ]),
        )
      : ['feat/<short-description>', 'fix/<short-description>', 'refactor/<short-description>', 'chore/<short-description>'];

  let gitConflict: ConflictItem | null = null;
  if (commits.length >= 4 && conventionalCount > 0 && nonConventionalCommits.length > 0) {
    const ratio = conventionalCount / commits.length;
    if (ratio >= 0.2 && ratio <= 0.8) {
      const avgFilesRecency = (records: ParsedCommitRecord[]): number => {
        const touched = records.flatMap((r) => r.files);
        if (touched.length === 0) return 0.5;
        const sum = touched.reduce((acc, f) => acc + (recencyScores[f] ?? 0.5), 0);
        return Number((sum / touched.length).toFixed(2));
      };

      const dominantFiles = Array.from(
        new Set(conventionalCommits.flatMap((c) => c.files)),
      ).slice(0, 10);
      const legacyFiles = Array.from(
        new Set(nonConventionalCommits.flatMap((c) => c.files)),
      ).slice(0, 10);

      gitConflict = {
        id: 'conflict_git_commit_convention',
        category: 'git-convention',
        title: 'Mixed commit message conventions detected',
        description: `Commit history mixes Conventional Commits (${conventionalCount}) and freeform messages (${nonConventionalCommits.length}).`,
        dominantPattern: 'Conventional Commits (feat/fix/refactor/chore: ...)',
        legacyPattern: 'Freeform commit messages',
        dominantFiles,
        legacyFiles,
        recencyScoreDominant: avgFilesRecency(conventionalCommits),
        recencyScoreLegacy: avgFilesRecency(nonConventionalCommits),
        resolution: 'pending',
      };
    }
  }

  return {
    gitRules: {
      branchPatterns,
      commitMessageRegex: usesConventional
        ? usesBracketed
          ? '^(\\[(feat|fix|refactor|docs|test|chore|hotfix)\\]|(feat|fix|refactor|docs|test|chore|perf|build)(\\([a-z0-9-]+\\))?):? .+$'
          : '^(feat|fix|refactor|docs|test|chore|perf|build)(\\([a-z0-9-]+\\))?: .+$'
        : '^.{5,}$',
      commitTypes: ['feat', 'fix', 'refactor', 'docs', 'test', 'chore'],
      prChecklist: [
        'Ensure typecheck, lint, and tests pass for affected packages.',
        'Exclude legacy_ignore modules from new architectural patterns.',
      ],
    },
    gitConflict,
  };
}

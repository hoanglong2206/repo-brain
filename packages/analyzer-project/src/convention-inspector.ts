import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import type {
  FileNode,
  GitRulesSummary,
  ProjectConventionsSummary,
  SymbolNode,
} from '@repo-brain/core-domain';

const execFileAsync = promisify(execFile);

const LOGGING_FILE_LIMIT = 40;
const MAX_READ_BYTES = 64 * 1024;

export interface InspectConventionsInput {
  projectRoot: string;
  files: FileNode[];
  symbols: SymbolNode[];
  gitRules?: GitRulesSummary;
  currentBranch?: string | null;
}

export class ConventionInspector {
  async analyze(input: InspectConventionsInput): Promise<ProjectConventionsSummary> {
    const fileNaming = analyzeFileNaming(input.files);
    const classNaming = analyzeClassNaming(input.symbols);
    const functionNaming = analyzeFunctionNaming(input.symbols);
    const [loggingConvention, gitConventions] = await Promise.all([
      analyzeLoggingConvention(input.projectRoot, input.files),
      analyzeGitConventions(input.projectRoot, input.gitRules, input.currentBranch ?? null),
    ]);

    return {
      fileNaming,
      classNaming,
      functionNaming,
      loggingConvention,
      gitConventions,
    };
  }
}

function analyzeFileNaming(files: FileNode[]): ProjectConventionsSummary['fileNaming'] {
  const buckets: Record<'kebab-case' | 'PascalCase' | 'camelCase' | 'snake_case', string[]> = {
    'kebab-case': [],
    PascalCase: [],
    camelCase: [],
    snake_case: [],
  };

  for (const file of files) {
    const base = basename(file.path).replace(/\.[^.]+$/, '');
    if (!base || base.startsWith('.')) continue;

    if (/^[a-z0-9]+(-[a-z0-9]+)+(\.[a-z0-9-]+)*$/.test(base) || /^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(base)) {
      buckets['kebab-case'].push(file.path);
    } else if (/^[A-Z][A-Za-z0-9]*$/.test(base)) {
      buckets.PascalCase.push(file.path);
    } else if (/^[a-z][a-z0-9]*([A-Z][A-Za-z0-9]*)+$/.test(base)) {
      buckets.camelCase.push(file.path);
    } else if (/^[a-z0-9]+(_[a-z0-9]+)+$/.test(base)) {
      buckets.snake_case.push(file.path);
    } else if (/^[a-z0-9]+$/.test(base)) {
      buckets['kebab-case'].push(file.path);
    }
  }

  const ranked = Object.entries(buckets).sort(([, a], [, b]) => b.length - a.length);
  const total = ranked.reduce((acc, [, list]) => acc + list.length, 0);
  const [topStyle, topFiles] = ranked[0] ?? ['kebab-case', []];
  const confidence = total > 0 ? Number((topFiles.length / total).toFixed(2)) : 0;

  const descriptions: Record<string, string> = {
    'kebab-case': 'Lowercase words joined by hyphens (e.g. order-service.ts)',
    PascalCase: 'UpperCamelCase per module/component/class (e.g. OrderController.java)',
    camelCase: 'lowerCamelCase filenames (e.g. orderService.ts)',
    snake_case: 'Lowercase words joined by underscores (e.g. order_service.py)',
  };

  return {
    style: total > 0 ? topStyle : 'Mixed / Insufficient files',
    description: descriptions[topStyle] ?? 'Mixed filename conventions',
    confidence,
    examples: topFiles.slice(0, 4),
  };
}

const KNOWN_CLASS_SUFFIXES = [
  'Controller',
  'Service',
  'Repository',
  'UseCase',
  'Entity',
  'Dto',
  'Schema',
  'Builder',
  'Analyzer',
  'Extractor',
  'Inspector',
  'Compiler',
  'Registry',
  'Card',
  'Dialog',
  'Modal',
  'Store',
  'Handler',
  'Manager',
  'Provider',
];

function analyzeClassNaming(symbols: SymbolNode[]): ProjectConventionsSummary['classNaming'] {
  const typeSymbols = symbols.filter(
    (s) => s.kind === 'class' || s.kind === 'interface' || s.kind === 'type',
  );
  if (typeSymbols.length === 0) {
    return {
      style: 'No class/interface symbols indexed',
      dominantSuffixes: [],
      examples: [],
    };
  }

  const pascalCount = typeSymbols.filter((s) => /^[A-Z][A-Za-z0-9]*$/.test(s.name)).length;
  const iPrefixedInterfaces = typeSymbols.filter(
    (s) => s.kind === 'interface' && /^I[A-Z]/.test(s.name),
  ).length;

  const suffixCounts = new Map<string, number>();
  for (const sym of typeSymbols) {
    for (const suffix of KNOWN_CLASS_SUFFIXES) {
      if (sym.name.endsWith(suffix) && sym.name.length > suffix.length) {
        suffixCounts.set(suffix, (suffixCounts.get(suffix) ?? 0) + 1);
      }
    }
  }

  const dominantSuffixes = [...suffixCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([suffix]) => `*${suffix}`);

  const pascalRatio = Math.round((pascalCount / typeSymbols.length) * 100);
  const styleParts = [`PascalCase (${pascalRatio}%)`];
  if (iPrefixedInterfaces >= 2) {
    styleParts.push(`I* interface prefix (${iPrefixedInterfaces})`);
  }

  const uniqueExamples = Array.from(new Set(typeSymbols.map((s) => s.name))).slice(0, 6);
  return {
    style: styleParts.join(' · '),
    dominantSuffixes,
    examples: uniqueExamples,
  };
}

function analyzeFunctionNaming(symbols: SymbolNode[]): ProjectConventionsSummary['functionNaming'] {
  const fnSymbols = symbols.filter(
    (s) => s.kind === 'function' || s.kind === 'method' || s.kind === 'component',
  );
  if (fnSymbols.length === 0) {
    return {
      style: 'No function/method symbols indexed',
      patterns: [],
      examples: [],
    };
  }

  const camelFns = fnSymbols.filter((s) => /^[a-z][A-Za-z0-9]*$/.test(s.name));
  const snakeFns = fnSymbols.filter((s) => /^[a-z][a-z0-9]*_[a-z0-9_]+$/.test(s.name));
  const componentFns = fnSymbols.filter(
    (s) => s.kind === 'component' || /^[A-Z][A-Za-z0-9]*$/.test(s.name),
  );

  const nonCompCount = Math.max(1, camelFns.length + snakeFns.length);
  const dominantStyle =
    camelFns.length >= snakeFns.length
      ? `camelCase (${Math.round((camelFns.length / nonCompCount) * 100)}%)`
      : `snake_case (${Math.round((snakeFns.length / nonCompCount) * 100)}%)`;

  const patterns: string[] = [];
  const hookCount = fnSymbols.filter((s) => /^use[A-Z]/.test(s.name)).length;
  const handlerCount = fnSymbols.filter((s) => /^(handle|on)[A-Z]/.test(s.name)).length;
  const queryCount = fnSymbols.filter((s) => /^(get|find|list|fetch|load|read)[A-Z]/.test(s.name)).length;
  const factoryCount = fnSymbols.filter((s) => /^(build|create|parse|extract|compute)[A-Z]/.test(s.name)).length;

  if (hookCount > 0) patterns.push(`use* React Hooks (${hookCount})`);
  if (componentFns.length > 0) patterns.push(`PascalCase UI Components (${componentFns.length})`);
  if (handlerCount > 0) patterns.push(`handle*/on* Handlers (${handlerCount})`);
  if (queryCount > 0) patterns.push(`get*/find*/load* Queries (${queryCount})`);
  if (factoryCount > 0) patterns.push(`build*/create*/parse* Helpers (${factoryCount})`);

  const examples = Array.from(new Set(fnSymbols.map((s) => `${s.name}()`))).slice(0, 6);
  return {
    style: dominantStyle,
    patterns,
    examples,
  };
}

async function analyzeLoggingConvention(
  projectRoot: string,
  files: FileNode[],
): Promise<ProjectConventionsSummary['loggingConvention']> {
  const sourceCandidates = files
    .filter(
      (f) =>
        !f.path.includes('__tests__') &&
        !f.path.includes('.test.') &&
        !f.path.includes('.spec.') &&
        /\.(ts|tsx|js|jsx|java|py|go)$/i.test(f.path),
    )
    .sort((a, b) => {
      const score = (p: string) =>
        /logger|log|server|daemon|controller|service|use-cases/i.test(p) ? 0 : 1;
      return score(a.path) - score(b.path);
    })
    .slice(0, LOGGING_FILE_LIMIT);

  const hits = {
    pino: { paths: new Set<string>(), examples: [] as string[] },
    winston: { paths: new Set<string>(), examples: [] as string[] },
    slf4j: { paths: new Set<string>(), examples: [] as string[] },
    python: { paths: new Set<string>(), examples: [] as string[] },
    console: { paths: new Set<string>(), examples: [] as string[] },
  };

  for (const file of sourceCandidates) {
    let content: string;
    try {
      content = await readFile(join(projectRoot, file.path), 'utf8');
    } catch {
      continue;
    }
    if (content.length > MAX_READ_BYTES) {
      content = content.slice(0, MAX_READ_BYTES);
    }

    if (/\bfrom\s+['"]pino['"]|require\(['"]pino['"]\)|pino\s*\(/.test(content)) {
      hits.pino.paths.add(file.path);
      collectLogLines(content, /\b(logger|log)\.(info|warn|error|debug)\(/, hits.pino.examples);
    }
    if (/\bfrom\s+['"]winston['"]|createLogger\s*\(/.test(content)) {
      hits.winston.paths.add(file.path);
      collectLogLines(content, /\b(logger|log)\.(info|warn|error|debug)\(/, hits.winston.examples);
    }
    if (/@Slf4j\b|LoggerFactory\.getLogger|org\.slf4j\.Logger/.test(content)) {
      hits.slf4j.paths.add(file.path);
      collectLogLines(content, /\b(log|logger|LOG)\.(info|warn|error|debug)\(/, hits.slf4j.examples);
    }
    if (/\bimport\s+logging\b|logging\.getLogger/.test(content)) {
      hits.python.paths.add(file.path);
      collectLogLines(content, /\b(logger|logging)\.(info|warning|error|debug)\(/, hits.python.examples);
    }
    if (/\bconsole\.(log|info|warn|error)\(/.test(content)) {
      hits.console.paths.add(file.path);
      collectLogLines(content, /\bconsole\.(log|info|warn|error)\(/, hits.console.examples);
    }
  }

  if (hits.pino.paths.size > 0) {
    return {
      library: 'Pino (Structured JSON Logger)',
      style: 'Structured metadata object + message (e.g. logger.info({ component }, msg))',
      evidencePaths: [...hits.pino.paths].slice(0, 4),
      examples: hits.pino.examples.slice(0, 3),
    };
  }
  if (hits.slf4j.paths.size > 0) {
    return {
      library: 'SLF4J / Logback (Java)',
      style: '@Slf4j or LoggerFactory.getLogger(...) with parameterized {} placeholders',
      evidencePaths: [...hits.slf4j.paths].slice(0, 4),
      examples: hits.slf4j.examples.slice(0, 3),
    };
  }
  if (hits.winston.paths.size > 0) {
    return {
      library: 'Winston',
      style: 'Logger instance with levels (info, warn, error)',
      evidencePaths: [...hits.winston.paths].slice(0, 4),
      examples: hits.winston.examples.slice(0, 3),
    };
  }
  if (hits.python.paths.size > 0) {
    return {
      library: 'Python stdlib logging',
      style: 'logging.getLogger(__name__)',
      evidencePaths: [...hits.python.paths].slice(0, 4),
      examples: hits.python.examples.slice(0, 3),
    };
  }
  if (hits.console.paths.size > 0) {
    return {
      library: 'Standard console.*',
      style: 'console.log / console.warn / console.error',
      evidencePaths: [...hits.console.paths].slice(0, 4),
      examples: hits.console.examples.slice(0, 3),
    };
  }

  return {
    library: 'None detected',
    style: 'No explicit logging calls detected in sampled source files',
    evidencePaths: [],
    examples: [],
  };
}

function collectLogLines(content: string, pattern: RegExp, target: string[]): void {
  if (target.length >= 3) return;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (pattern.test(line) && line.length <= 120 && !target.includes(line)) {
      target.push(line);
      if (target.length >= 3) break;
    }
  }
}

async function analyzeGitConventions(
  projectRoot: string,
  gitRules: GitRulesSummary | undefined,
  fallbackBranch: string | null,
): Promise<ProjectConventionsSummary['gitConventions']> {
  let currentBranch = fallbackBranch;
  let commitSubjects: string[] = [];
  let branchNames: string[] = [];

  try {
    const { stdout: branchOut } = await execFileAsync(
      'git',
      ['rev-parse', '--abbrev-ref', 'HEAD'],
      { cwd: projectRoot, timeout: 1500 },
    );
    if (branchOut.trim()) currentBranch = branchOut.trim();

    const { stdout: branchesOut } = await execFileAsync(
      'git',
      ['branch', '--format=%(refname:short)'],
      { cwd: projectRoot, timeout: 1500 },
    );
    branchNames = branchesOut
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    const { stdout: logOut } = await execFileAsync(
      'git',
      ['log', '-n', '20', '--pretty=format:%s'],
      { cwd: projectRoot, timeout: 1500 },
    );
    commitSubjects = logOut
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    // Directory may not have git history yet; fall back gracefully
  }

  const conventionalRegex = /^(feat|fix|refactor|docs|test|chore|perf|build|ci)(\([a-z0-9-_/]+\))?(!)?:\s+.+/i;
  const conventionalHits = commitSubjects.filter((s) => conventionalRegex.test(s));
  const detectedTypes = Array.from(
    new Set(
      conventionalHits
        .map((s) => s.match(/^([a-z]+)/i)?.[1]?.toLowerCase())
        .filter((t): t is string => Boolean(t)),
    ),
  );

  const isConventional =
    commitSubjects.length > 0
      ? conventionalHits.length >= commitSubjects.length * 0.4
      : Boolean(gitRules?.commitMessageRegex.includes('feat|fix'));

  const slashBranches = branchNames.filter((b) => b.includes('/'));
  const branchPatterns =
    slashBranches.length > 0
      ? Array.from(new Set(slashBranches.map((b) => `${b.split('/')[0]}/<short-description>`)))
      : (gitRules?.branchPatterns ?? [
          'feat/<short-description>',
          'fix/<short-description>',
          'refactor/<short-description>',
          'chore/<short-description>',
        ]);

  return {
    currentBranch,
    branchPatterns: branchPatterns.slice(0, 6),
    commitFormat: isConventional
      ? 'Conventional Commits (<type>(<scope>): <subject>)'
      : commitSubjects.length > 0
        ? 'Freeform / Descriptive commit messages'
        : 'Conventional Commits (recommended default)',
    commitTypes:
      detectedTypes.length > 0
        ? detectedTypes
        : (gitRules?.commitTypes ?? ['feat', 'fix', 'refactor', 'docs', 'test', 'chore']),
    sampleCommits: commitSubjects.slice(0, 5),
  };
}

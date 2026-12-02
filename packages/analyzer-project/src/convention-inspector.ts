import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import type {
  DbEntity,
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
  dbEntities?: DbEntity[];
  gitRules?: GitRulesSummary;
  currentBranch?: string | null;
}

export class ConventionInspector {
  async analyze(input: InspectConventionsInput): Promise<ProjectConventionsSummary> {
    const fileNaming = analyzeFileNaming(input.files);
    const classNaming = analyzeClassNaming(input.symbols);
    const functionNaming = analyzeFunctionNaming(input.symbols);
    const migrationNaming = analyzeMigrationNaming(input.files);
    const dbNaming = analyzeDbNaming(input.dbEntities ?? []);
    const extraNaming = analyzeExtraNaming(input.files, input.symbols);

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
      migrationNaming,
      dbNaming,
      extraNaming,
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
    if (file.path.endsWith('.sql') || file.path.includes('migration')) continue;
    const base = basename(file.path).replace(/\.[^.]+$/, '');
    if (!base || base.startsWith('.')) continue;

    if (
      /^[a-z0-9]+(-[a-z0-9]+)+(\.[a-z0-9-]+)*$/.test(base) ||
      /^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(base)
    ) {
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
    examples: topFiles.slice(0, 4).map((p) => basename(p)),
  };
}

const KNOWN_CLASS_SUFFIXES = [
  'Controller',
  'ServiceImpl',
  'Service',
  'Repository',
  'UseCase',
  'Entity',
  'Mapper',
  'Dto',
  'Request',
  'Response',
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
  const implPairs = typeSymbols.filter((s) => s.name.endsWith('Impl')).length;

  const suffixCounts = new Map<string, number>();
  for (const sym of typeSymbols) {
    for (const suffix of KNOWN_CLASS_SUFFIXES) {
      if (sym.name.endsWith(suffix) && sym.name.length > suffix.length) {
        suffixCounts.set(suffix, (suffixCounts.get(suffix) ?? 0) + 1);
        break;
      }
    }
  }

  const dominantSuffixes = [...suffixCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([suffix, count]) => `*${suffix} (${count})`);

  const pascalRatio = Math.round((pascalCount / typeSymbols.length) * 100);
  const styleParts = [`PascalCase (${pascalRatio}%)`];
  if (iPrefixedInterfaces >= 2) {
    styleParts.push(`I* interface prefix (${iPrefixedInterfaces})`);
  }
  if (implPairs >= 2) {
    styleParts.push(`Interface + *Impl separation (${implPairs})`);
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
  const factoryCount = fnSymbols.filter((s) =>
    /^(build|create|parse|extract|compute|save|update|delete)[A-Z]/.test(s.name),
  ).length;

  if (hookCount > 0) patterns.push(`use* React Hooks (${hookCount})`);
  if (componentFns.length > 0) patterns.push(`PascalCase UI Components (${componentFns.length})`);
  if (handlerCount > 0) patterns.push(`handle*/on* Handlers (${handlerCount})`);
  if (queryCount > 0) patterns.push(`get*/find*/load* Queries (${queryCount})`);
  if (factoryCount > 0) patterns.push(`create*/build*/update* Commands (${factoryCount})`);

  const examples = Array.from(new Set(fnSymbols.map((s) => `${s.name}()`))).slice(0, 6);
  return {
    style: dominantStyle,
    patterns,
    examples,
  };
}

interface MigrationMatcherSpec {
  pattern: string;
  description: string;
  test: (filePath: string, fileName: string) => boolean;
}

const MIGRATION_MATCHERS: MigrationMatcherSpec[] = [
  {
    pattern: '<NN>.ddl_<table_or_scope>.sql',
    description: 'Numbered DDL table definition scripts',
    test: (_p, name) => /^\d+[._]ddl[._-].+\.sql$/i.test(name),
  },
  {
    pattern: '<NN>.dml_<scope>.sql',
    description: 'Numbered DML seed/data scripts',
    test: (_p, name) => /^\d+[._]dml[._-].+\.sql$/i.test(name),
  },
  {
    pattern: '<V|R><version>__<description>.sql',
    description: 'Flyway versioned/repeatable SQL migrations',
    test: (_p, name) => /^[VR]\d+(?:[._]\d+)*__.+\.sql$/i.test(name),
  },
  {
    pattern: '<YYYYMMDDHHMM>_<name>.sql',
    description: 'Timestamp-prefixed SQL migrations',
    test: (_p, name) => /^\d{8,14}[_-].+\.sql$/i.test(name),
  },
  {
    pattern: '<NN>_<name>.sql',
    description: 'Sequence-numbered SQL scripts',
    test: (_p, name) => /^\d{1,4}[_.-](?!ddl|dml).+\.sql$/i.test(name),
  },
  {
    pattern: 'prisma/schema.prisma + migrations/*',
    description: 'Prisma schema & generated migration folders',
    test: (path, name) =>
      name.toLowerCase() === 'schema.prisma' || path.toLowerCase().includes('prisma/migrations/'),
  },
  {
    pattern: '*changelog*.(xml|yaml|yml)',
    description: 'Liquibase changelog manifests',
    test: (_p, name) => /changelog.*\.(xml|ya?ml)$/i.test(name),
  },
];

function analyzeMigrationNaming(
  files: FileNode[],
): NonNullable<ProjectConventionsSummary['migrationNaming']> {
  const migrationFiles = files.filter((f) => {
    const lower = f.path.toLowerCase();
    const name = basename(lower);
    const isSql = name.endsWith('.sql');
    const isPrisma = name === 'schema.prisma' || lower.includes('prisma/migrations/');
    const isChangelog = /changelog.*\.(xml|ya?ml)$/i.test(name);
    const isMigrationScript =
      /(?:^|\/)(?:db\.migration|migrations?)\//.test(lower) && /\.(sql|ts|js|xml|ya?ml)$/i.test(name);
    return isSql || isPrisma || isChangelog || isMigrationScript;
  });

  if (migrationFiles.length === 0) {
    return {
      detected: false,
      style: 'No migration or SQL schema files detected',
      examples: [],
      patterns: [],
    };
  }

  const matchedGroups: Array<{
    pattern: string;
    description: string;
    count: number;
    examples: string[];
  }> = [];
  const matchedFilePaths = new Set<string>();

  for (const spec of MIGRATION_MATCHERS) {
    const hits = migrationFiles.filter((f) => spec.test(f.path, basename(f.path)));
    if (hits.length > 0) {
      for (const hit of hits) matchedFilePaths.add(hit.path);
      matchedGroups.push({
        pattern: spec.pattern,
        description: spec.description,
        count: hits.length,
        examples: hits.slice(0, 3).map((f) => basename(f.path)),
      });
    }
  }

  const unmatched = migrationFiles.filter((f) => !matchedFilePaths.has(f.path));
  if (unmatched.length > 0) {
    matchedGroups.push({
      pattern: 'Custom / Feature SQL scripts',
      description: 'Standalone SQL or migration files outside strict version prefixes',
      count: unmatched.length,
      examples: unmatched.slice(0, 3).map((f) => basename(f.path)),
    });
  }

  matchedGroups.sort((a, b) => b.count - a.count);
  const top = matchedGroups[0];
  const styleSummary =
    matchedGroups.length > 1
      ? matchedGroups
          .slice(0, 2)
          .map((g) => g.pattern)
          .join(' + ')
      : top?.pattern ?? 'SQL / Schema files';

  return {
    detected: true,
    style: styleSummary,
    examples: top?.examples ?? migrationFiles.slice(0, 3).map((f) => basename(f.path)),
    patterns: matchedGroups,
  };
}

function classifySqlIdentifier(name: string): string {
  if (/^[A-Z0-9_]+$/.test(name) && name.includes('_')) return 'UPPER_SNAKE_CASE';
  if (/^[a-z0-9_]+$/.test(name) && name.includes('_')) return 'snake_case';
  if (/^[A-Z][A-Za-z0-9]*$/.test(name)) return 'PascalCase';
  if (/^[a-z][A-Za-z0-9]*$/.test(name)) return 'camelCase';
  if (/^[A-Z0-9]+$/.test(name)) return 'UPPERCASE';
  return 'lowercase';
}

function pickMajorityIdentifierStyle(items: string[]): string {
  if (items.length === 0) return 'N/A';
  const counts = new Map<string, number>();
  for (const item of items) {
    const cls = classifySqlIdentifier(item);
    counts.set(cls, (counts.get(cls) ?? 0) + 1);
  }
  const [top = 'mixed', topCount = 0] =
    [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  const pct = Math.round((topCount / items.length) * 100);
  return `${top} (${pct}%)`;
}

function analyzeDbNaming(
  dbEntities: DbEntity[],
): NonNullable<ProjectConventionsSummary['dbNaming']> {
  if (dbEntities.length === 0) {
    return {
      tableStyle: 'No DB tables extracted',
      columnStyle: 'N/A',
      examples: [],
      profiles: [],
    };
  }

  const bySchema = new Map<string, DbEntity[]>();
  for (const entity of dbEntities) {
    const key = entity.schemaName || 'default';
    const list = bySchema.get(key) ?? [];
    list.push(entity);
    bySchema.set(key, list);
  }

  // If all entities sit under one generic schema (`public` / `jpa`), check if distinct naming/prefix families exist (e.g. `CM_*` UPPER_SNAKE vs `qrtz_*` lowercase)
  const profiles: NonNullable<ProjectConventionsSummary['dbNaming']>['profiles'] = [];
  if (bySchema.size > 1) {
    for (const [schema, group] of [...bySchema.entries()].sort((a, b) => b[1].length - a[1].length)) {
      const tNames = group.map((e) => e.tableName);
      const cNames = group.flatMap((e) => e.columns.map((c) => c.name));
      profiles.push({
        engineOrSchema: `Schema "${schema}"`,
        tableCount: group.length,
        tableStyle: pickMajorityIdentifierStyle(tNames),
        columnStyle: pickMajorityIdentifierStyle(cNames),
        examples: tNames.slice(0, 4),
      });
    }
  } else {
    const byCaseStyle = new Map<string, DbEntity[]>();
    for (const entity of dbEntities) {
      const style = classifySqlIdentifier(entity.tableName);
      const list = byCaseStyle.get(style) ?? [];
      list.push(entity);
      byCaseStyle.set(style, list);
    }

    for (const [style, group] of [...byCaseStyle.entries()].sort(
      (a, b) => b[1].length - a[1].length,
    )) {
      const tNames = group.map((e) => e.tableName);
      const cNames = group.flatMap((e) => e.columns.map((c) => c.name));
      profiles.push({
        engineOrSchema: `${style} tables`,
        tableCount: group.length,
        tableStyle: pickMajorityIdentifierStyle(tNames),
        columnStyle: pickMajorityIdentifierStyle(cNames),
        examples: tNames.slice(0, 4),
      });
    }
  }

  const allTableNames = dbEntities.map((e) => e.tableName);
  const allColNames = dbEntities.flatMap((e) => e.columns.map((c) => c.name));

  return {
    tableStyle: pickMajorityIdentifierStyle(allTableNames),
    columnStyle: pickMajorityIdentifierStyle(allColNames),
    examples: allTableNames.slice(0, 5),
    profiles,
  };
}

function analyzeExtraNaming(
  files: FileNode[],
  symbols: SymbolNode[],
): NonNullable<ProjectConventionsSummary['extraNaming']> {
  const constantFiles = files.filter(
    (f) => f.roleTag === 'constant' || /\/(constant|constants|enum)\//i.test(f.path),
  );
  const constantStyle =
    constantFiles.length > 0
      ? `Dedicated constant/enum files (${constantFiles.length}) — PascalCase types / UPPER_SNAKE_CASE values`
      : 'Inline or co-located constants';

  const testFiles = files.filter(
    (f) =>
      f.roleTag === 'test' ||
      /\.(test|spec)\.(ts|tsx|js|jsx)$/i.test(f.path) ||
      /Test\.java$/i.test(f.path),
  );
  const javaTests = testFiles.filter((f) => f.path.endsWith('.java')).length;
  const dotTest = testFiles.filter((f) => /\.test\./i.test(f.path)).length;
  const dotSpec = testFiles.filter((f) => /\.spec\./i.test(f.path)).length;
  const testStyle =
    testFiles.length === 0
      ? 'No test files indexed'
      : javaTests >= dotTest && javaTests >= dotSpec
        ? `*Test.java (${javaTests} files)`
        : dotTest >= dotSpec
          ? `*.test.ts/tsx (${dotTest} files)`
          : `*.spec.ts/tsx (${dotSpec} files)`;

  const routeNames = symbols.filter((s) => s.kind === 'route').map((s) => s.name);
  const versionedRoutes = routeNames.filter((r) => /\/v\d+\//.test(r)).length;
  const kebabRoutes = routeNames.filter((r) => /\/[a-z0-9]+-[a-z0-9]+/.test(r)).length;
  const apiRouteStyle =
    routeNames.length === 0
      ? 'No HTTP routes indexed'
      : `${versionedRoutes > 0 ? 'Versioned (/v1/...) ' : ''}${kebabRoutes > 0 ? 'kebab-case paths' : 'RESTful paths'} (${routeNames.length} routes)`;

  return {
    constantStyle,
    testStyle,
    apiRouteStyle,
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
      collectLogLines(
        content,
        /\b(logger|logging)\.(info|warning|error|debug)\(/,
        hits.python.examples,
      );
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

const ENVIRONMENT_BRANCHES = new Set([
  'main',
  'master',
  'develop',
  'dev',
  'sit',
  'uat',
  'staging',
  'stage',
  'prod',
  'production',
  'release',
]);

async function analyzeGitConventions(
  projectRoot: string,
  gitRules: GitRulesSummary | undefined,
  fallbackBranch: string | null,
): Promise<ProjectConventionsSummary['gitConventions']> {
  let currentBranch = fallbackBranch;
  let commitSubjects: string[] = [];
  let rawBranches: string[] = [];

  try {
    const { stdout: branchOut } = await execFileAsync(
      'git',
      ['rev-parse', '--abbrev-ref', 'HEAD'],
      { cwd: projectRoot, timeout: 1500 },
    );
    if (branchOut.trim()) currentBranch = branchOut.trim();

    const { stdout: branchesOut } = await execFileAsync(
      'git',
      ['branch', '-a', '--format=%(refname:short)'],
      { cwd: projectRoot, timeout: 1500 },
    );
    rawBranches = branchesOut
      .split(/\r?\n/)
      .map((s) => s.trim().replace(/^origin\//, ''))
      .filter((s) => Boolean(s) && s !== 'HEAD');

    const { stdout: logOut } = await execFileAsync(
      'git',
      ['log', '-n', '50', '--pretty=format:%s'],
      { cwd: projectRoot, timeout: 1500 },
    );
    commitSubjects = logOut
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    // Directory may not have git history yet
  }

  const mergedBranchNames: string[] = [];
  for (const subject of commitSubjects) {
    const mergeBranch = /^Merge branch '([^']+)'/.exec(subject);
    if (mergeBranch?.[1]) mergedBranchNames.push(mergeBranch[1]);
    const mergePr = /^Merge pull request #\d+ from [^/]+\/(.+)$/.exec(subject);
    if (mergePr?.[1]) mergedBranchNames.push(mergePr[1]);
  }

  const observedBranches = Array.from(new Set([...rawBranches, ...mergedBranchNames]));
  const environmentBranches = observedBranches.filter((b) =>
    ENVIRONMENT_BRANCHES.has(b.toLowerCase()),
  );
  const topicBranches = observedBranches.filter((b) => !ENVIRONMENT_BRANCHES.has(b.toLowerCase()));

  const detectedPatterns = new Set<string>();
  for (const branch of topicBranches) {
    if (branch.includes('/')) {
      const prefix = branch.split('/')[0];
      if (prefix) detectedPatterns.add(`${prefix}/<feature_slug>`);
      continue;
    }

    const underscorePrefix = /^(feat|feature|fix|bugfix|hotfix|refactor|chore|docs|release|web|task)_([a-z0-9_]+)$/i.exec(
      branch,
    );
    if (underscorePrefix?.[1]) {
      const hasEnvSuffix = /_(sit|uat|dev|prod)$/i.test(branch);
      detectedPatterns.add(
        hasEnvSuffix
          ? `${underscorePrefix[1].toLowerCase()}_<topic>_<env>`
          : `${underscorePrefix[1].toLowerCase()}_<snake_case_topic>`,
      );
      continue;
    }

    const hyphenPrefix = /^(feat|feature|fix|bugfix|hotfix|refactor|chore)-([a-z0-9-]+)$/i.exec(
      branch,
    );
    if (hyphenPrefix?.[1]) {
      detectedPatterns.add(`${hyphenPrefix[1].toLowerCase()}-<kebab-topic>`);
      continue;
    }

    if (/^[a-z0-9]+(_[a-z0-9]+)+$/.test(branch)) {
      detectedPatterns.add('<domain_or_feature_snake_case>');
    } else if (/^[a-z0-9]+(-[a-z0-9]+)+$/.test(branch)) {
      detectedPatterns.add('<domain-or-feature-kebab-case>');
    }
  }

  const branchPatterns =
    detectedPatterns.size > 0
      ? [...detectedPatterns].slice(0, 6)
      : environmentBranches.length > 0
        ? environmentBranches.map((e) => e)
        : (gitRules?.branchPatterns ?? ['main']);

  const branchStructureSummary = buildBranchStructureSummary(
    [...detectedPatterns],
    environmentBranches,
    topicBranches.length,
  );

  // Inspect non-merge commits for commit message convention
  const nonMergeCommits = commitSubjects.filter(
    (s) =>
      !s.startsWith('Merge branch ') &&
      !s.startsWith('Merge pull request ') &&
      !s.startsWith('Merge remote-tracking '),
  );
  const samplePool = nonMergeCommits.length > 0 ? nonMergeCommits : commitSubjects;

  const bracketedTagRegex = /^\[([a-zA-Z0-9_-]+)\](?:\s*:\s*|\s+).+/;
  const conventionalRegex =
    /^(feat|fix|refactor|docs|test|chore|perf|build|ci)(\([a-z0-9-_/]+\))?(!)?:\s+.+/i;
  const ticketRegex = /^(?:\[([A-Z]{2,10}-\d+)\]|([A-Z]{2,10}-\d+)[:\s]|#(\d+))/;

  const bracketedHits = samplePool.filter((s) => bracketedTagRegex.test(s) && !ticketRegex.test(s));
  const conventionalHits = samplePool.filter((s) => conventionalRegex.test(s));
  const ticketHits = samplePool.filter((s) => ticketRegex.test(s));

  const bracketTags = Array.from(
    new Set(
      bracketedHits
        .map((s) => bracketedTagRegex.exec(s)?.[1]?.toLowerCase())
        .filter((t): t is string => Boolean(t)),
    ),
  );
  const conventionalTypes = Array.from(
    new Set(
      conventionalHits
        .map((s) => conventionalRegex.exec(s)?.[1]?.toLowerCase())
        .filter((t): t is string => Boolean(t)),
    ),
  );
  const ticketPrefixes = Array.from(
    new Set(
      ticketHits
        .map((s) => {
          const m = ticketRegex.exec(s);
          const raw = m?.[1] ?? m?.[2];
          return raw ? `[${raw.split('-')[0]}-*]` : m?.[3] ? '#issue' : null;
        })
        .filter((t): t is string => Boolean(t)),
    ),
  );

  const totalSamples = samplePool.length;
  let commitFormat = 'No commits found yet';
  let commitTypes: string[] = gitRules?.commitTypes ?? [];

  if (totalSamples > 0) {
    const bracketPct = Math.round((bracketedHits.length / totalSamples) * 100);
    const convPct = Math.round((conventionalHits.length / totalSamples) * 100);
    const ticketPct = Math.round((ticketHits.length / totalSamples) * 100);

    if (bracketPct >= convPct && bracketPct >= ticketPct && bracketPct >= 30) {
      commitFormat = `Bracketed Tag Prefix (${bracketPct}% of ${totalSamples} commits): [<type>]: <message>`;
      commitTypes = bracketTags.map((t) => `[${t}]`);
    } else if (convPct >= ticketPct && convPct >= 30) {
      commitFormat = `Conventional Commits (${convPct}% of ${totalSamples} commits): <type>(<scope>): <subject>`;
      commitTypes = conventionalTypes;
    } else if (ticketPct >= 30) {
      commitFormat = `Ticket-Prefixed Commits (${ticketPct}% of ${totalSamples} commits): ${ticketPrefixes.join(', ')} <message>`;
      commitTypes = ticketPrefixes;
    } else {
      commitFormat = `Freeform / Mixed Descriptive (${totalSamples} recent commits analyzed)`;
    }
  }

  return {
    currentBranch,
    branchPatterns,
    observedBranches: observedBranches.slice(0, 12),
    environmentBranches,
    branchStructureSummary,
    commitFormat,
    commitTypes,
    sampleCommits: samplePool.slice(0, 5),
  };
}

function buildBranchStructureSummary(
  patterns: string[],
  envBranches: string[],
  topicCount: number,
): string {
  const parts: string[] = [];
  if (patterns.length > 0) {
    parts.push(`Topic naming: ${patterns.slice(0, 3).join(', ')}`);
  } else if (topicCount === 0 && envBranches.length > 0) {
    parts.push('Direct commits to environment branches (no topic branch prefix observed)');
  }
  if (envBranches.length > 0) {
    parts.push(`Environments: ${envBranches.join(', ')}`);
  }
  return parts.join(' · ') || 'Standard single-branch workflow';
}

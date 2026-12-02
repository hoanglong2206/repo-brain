import type { CodeEdge, DbEntity, FileNode, SymbolNode } from '../entities/graph.js';
import type { IDbExtractor } from '../ports/db-extractor.js';
import type { ILanguageExtractor, ImportBinding } from '../ports/language-extractor.js';

export const DEFAULT_EXCLUDE_DIRS = [
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  'build',
  '.turbo',
  '.repo-brain',
  'coverage',
  'target',
  'vendor',
  'obj',
  '__pycache__',
  '.venv',
  'venv',
];

export interface FileExtractionBundle {
  fileNode: FileNode;
  symbols: SymbolNode[];
  edges: CodeEdge[];
  dbEntities: DbEntity[];
  imports: string[];
  importBindings: ImportBinding[];
  tableHints: string[];
  patternTags: string[];
}

export async function extractSingleFile(params: {
  relativePath: string;
  content: string;
  contentHash: string;
  hotspotScore: number;
  isLegacy: boolean;
  nowIso: string;
  languageExtractors: ILanguageExtractor[];
  dbExtractors: IDbExtractor[];
}): Promise<FileExtractionBundle> {
  const {
    relativePath,
    content,
    contentHash,
    hotspotScore,
    isLegacy,
    nowIso,
    languageExtractors,
    dbExtractors,
  } = params;

  let lang = detectFallbackLanguage(relativePath);
  let roleTag = detectFallbackRoleTag(relativePath);
  const symbols: SymbolNode[] = [];
  const edges: CodeEdge[] = [];
  const dbEntities: DbEntity[] = [];
  let imports: string[] = [];
  let importBindings: ImportBinding[] = [];
  let tableHints: string[] = [];
  let patternTags: string[] = [];

  for (const extractor of languageExtractors) {
    if (extractor.supportsFile(relativePath)) {
      const result = await extractor.extract(relativePath, content);
      lang = result.language;
      roleTag = result.roleTag;
      symbols.push(...result.symbols);
      edges.push(...result.edges);
      imports = result.imports;
      importBindings =
        result.importBindings ??
        result.imports.map((specifier) => ({ specifier, importedNames: [] }));
      tableHints = result.tableHints ?? [];
      patternTags = result.patternTags ?? [];
      break;
    }
  }

  for (const dbExtractor of dbExtractors) {
    if (dbExtractor.supportsFile(relativePath)) {
      const parsed = await dbExtractor.extract(relativePath, content);
      if (parsed.length > 0) {
        dbEntities.push(...parsed);
        roleTag = 'db-schema';
      }
    }
  }

  return {
    fileNode: {
      path: relativePath.replace(/\\/g, '/'),
      lang,
      contentHash,
      roleTag,
      isLegacy,
      hotspotScore,
      updatedAt: nowIso,
    },
    symbols,
    edges,
    dbEntities,
    imports,
    importBindings,
    tableHints,
    patternTags,
  };
}

export function computeSemanticFingerprint(
  symbols: SymbolNode[],
  edges: CodeEdge[],
  dbEntities: DbEntity[],
): string {
  const exportedSigs = symbols
    .filter((s) => s.exported || s.kind === 'route')
    .map((s) => `${s.filePath}::${s.kind}::${s.name}::${s.signature}`)
    .sort();

  const routeEdges = edges
    .filter((e) => e.edgeType === 'EXPOSES_ROUTE' || e.edgeType === 'USES_TABLE')
    .map((e) => `${e.sourceId}->${e.targetId}:${e.edgeType}`)
    .sort();

  const dbSigs = dbEntities
    .map(
      (d) =>
        `${d.schemaName}.${d.tableName}(${d.columns.map((c) => `${c.name}:${c.type}`).join(',')})`,
    )
    .sort();

  return [...exportedSigs, '|', ...routeEdges, '|', ...dbSigs].join('\n');
}

function detectFallbackLanguage(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs')) {
    return 'javascript';
  }
  if (lower.endsWith('.java')) return 'java';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.cs')) return 'csharp';
  if (lower.endsWith('.c')) return 'c';
  if (lower.endsWith('.h')) return 'c/c++';
  if (lower.endsWith('.cc') || lower.endsWith('.cpp') || lower.endsWith('.hpp')) return 'c++';
  if (lower.endsWith('.php')) return 'php';
  if (lower.endsWith('.rb')) return 'ruby';
  if (lower.endsWith('.kt') || lower.endsWith('.kts')) return 'kotlin';
  if (lower.endsWith('.swift')) return 'swift';
  if (lower.endsWith('.scala')) return 'scala';
  if (lower.endsWith('.dart')) return 'dart';
  if (lower.endsWith('.ex') || lower.endsWith('.exs')) return 'elixir';
  if (lower.endsWith('.prisma')) return 'prisma';
  if (lower.endsWith('.sql')) return 'sql';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.md')) return 'markdown';
  return 'unknown';
}

function detectFallbackRoleTag(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.includes('controller') || lower.includes('/routes/') || lower.includes('/http/')) {
    return 'controller';
  }
  if (lower.includes('service') || lower.includes('use-case')) return 'service';
  if (lower.includes('repository') || lower.includes('prisma') || lower.endsWith('.sql')) {
    return 'persistence';
  }
  if (lower.includes('.test.') || lower.includes('.spec.')) return 'test';
  if (lower.includes('/features/') || lower.endsWith('.tsx')) return 'ui';
  return 'module';
}

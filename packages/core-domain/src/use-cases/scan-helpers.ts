import type { CodeEdge, DbEntity, FileNode, SymbolNode } from '../entities/graph.js';
import type { IDbExtractor } from '../ports/db-extractor.js';
import type {
  ApiCallHint,
  ILanguageExtractor,
  ImportBinding,
} from '../ports/language-extractor.js';

export const AST_CACHE_VERSION = 'v3';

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
  reExports: string[];
  tableHints: string[];
  symbolTableHints: Record<string, string[]>;
  patternTags: string[];
  apiCallHints?: ApiCallHint[];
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
  let reExports: string[] = [];
  let tableHints: string[] = [];
  let symbolTableHints: Record<string, string[]> = {};
  let patternTags: string[] = [];
  let apiCallHints: ApiCallHint[] = [];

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
      reExports = result.reExports ?? [];
      tableHints = result.tableHints ?? [];
      symbolTableHints = result.symbolTableHints ?? {};
      patternTags = result.patternTags ?? [];
      apiCallHints = result.apiCallHints ?? [];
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
    reExports,
    tableHints,
    symbolTableHints,
    patternTags,
    apiCallHints,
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

/**
 * Deduplicate and fuse DB entities extracted across SQL DDL, ALTER scripts,
 * Prisma/Drizzle schemas, and JPA @Entity classes into one canonical entry per table.
 */
function isDefaultSchema(schemaName: string): boolean {
  const lower = schemaName.toLowerCase();
  return lower === 'public' || lower === 'jpa' || lower === 'alter';
}

function bareTableKey(rawTableName: string): string {
  const clean = rawTableName.trim().toLowerCase();
  const dotIdx = clean.lastIndexOf('.');
  return dotIdx >= 0 ? clean.slice(dotIdx + 1) : clean;
}

/**
 * Deduplicate and fuse DB entities extracted across SQL DDL, ALTER scripts,
 * Prisma/Drizzle schemas, Liquibase changelogs, and JPA @Entity classes.
 * Distinct explicit schemas with colliding table names (e.g. auth.users vs billing.users)
 * are preserved separately instead of overwriting each other.
 */
export function mergeDbEntities(entities: DbEntity[]): DbEntity[] {
  if (entities.length === 0) return [];

  const explicitSchemasByBareTable = new Map<string, Set<string>>();
  for (const entity of entities) {
    const bare = bareTableKey(entity.tableName);
    if (!isDefaultSchema(entity.schemaName)) {
      const set = explicitSchemasByBareTable.get(bare) ?? new Set<string>();
      set.add(entity.schemaName.toLowerCase());
      explicitSchemasByBareTable.set(bare, set);
    }
  }

  const collidingBareTables = new Set<string>();
  for (const [bare, schemas] of explicitSchemasByBareTable) {
    if (schemas.size > 1) collidingBareTables.add(bare);
  }

  const resolveMergeKey = (entity: DbEntity): string => {
    const bare = bareTableKey(entity.tableName);
    if (collidingBareTables.has(bare)) {
      const schemaKey = entity.schemaName.toLowerCase();
      return `${schemaKey}::${bare}`;
    }
    return bare;
  };

  const aliasToCanonicalKey = new Map<string, string>();
  const canonicalDisplayName = new Map<string, string>();

  for (const entity of entities) {
    const bare = bareTableKey(entity.tableName);
    const mergeKey = resolveMergeKey(entity);
    const bareNameWithoutSchema = entity.tableName.includes('.')
      ? entity.tableName.split('.').pop()!
      : entity.tableName;
    const desiredName = collidingBareTables.has(bare)
      ? `${entity.schemaName}.${bareNameWithoutSchema}`
      : bareNameWithoutSchema;

    const prevName = canonicalDisplayName.get(mergeKey);
    const isSqlOrSchema = entity.schemaName !== 'jpa' && entity.schemaName !== 'alter';
    if (!prevName || isSqlOrSchema) {
      canonicalDisplayName.set(mergeKey, desiredName);
    }

    if (entity.mappedSymbolId?.includes('::')) {
      const symbolName = entity.mappedSymbolId.split('::').pop() ?? '';
      if (symbolName && !collidingBareTables.has(bare)) {
        aliasToCanonicalKey.set(symbolName.toLowerCase(), mergeKey);
      }
    }
    aliasToCanonicalKey.set(`${entity.schemaName.toLowerCase()}.${bare}`, mergeKey);
    if (!collidingBareTables.has(bare)) {
      aliasToCanonicalKey.set(bare, mergeKey);
      aliasToCanonicalKey.set(bare.replace(/_/g, ''), mergeKey);
    }
  }

  const mergedMap = new Map<string, DbEntity>();

  for (const incoming of entities) {
    const mergeKey = resolveMergeKey(incoming);
    const existing = mergedMap.get(mergeKey);

    if (!existing) {
      mergedMap.set(mergeKey, {
        tableName: canonicalDisplayName.get(mergeKey) ?? incoming.tableName,
        schemaName: incoming.schemaName,
        mappedSymbolId: incoming.mappedSymbolId,
        columns: incoming.columns.map((c) => ({ ...c })),
        relations: incoming.relations.map((r) => ({
          ...r,
          targetTable: resolveAliasTable(r.targetTable, aliasToCanonicalKey, canonicalDisplayName),
        })),
      });
      continue;
    }

    const incomingIsAuthoritative =
      incoming.schemaName !== 'jpa' && incoming.schemaName !== 'alter';
    if (incomingIsAuthoritative && (existing.schemaName === 'jpa' || existing.schemaName === 'alter' || existing.schemaName === 'public')) {
      existing.schemaName = incoming.schemaName;
    }
    if (incomingIsAuthoritative && incoming.mappedSymbolId && existing.mappedSymbolId?.endsWith('.java::' + (existing.mappedSymbolId.split('::').pop() ?? ''))) {
      existing.mappedSymbolId = incoming.mappedSymbolId;
    } else if (!existing.mappedSymbolId && incoming.mappedSymbolId) {
      existing.mappedSymbolId = incoming.mappedSymbolId;
    }

    for (const col of incoming.columns) {
      const prevCol = existing.columns.find((c) => c.name.toLowerCase() === col.name.toLowerCase());
      if (!prevCol) {
        existing.columns.push({ ...col });
      } else {
        prevCol.isPrimaryKey = prevCol.isPrimaryKey || col.isPrimaryKey;
        prevCol.nullable = prevCol.nullable && col.nullable;
        if (prevCol.type === 'KEY' && col.type !== 'KEY') {
          prevCol.type = col.type;
        } else if (incomingIsAuthoritative && col.type !== 'KEY') {
          prevCol.type = col.type;
        }
      }
    }

    for (const rel of incoming.relations) {
      const resolvedTarget = resolveAliasTable(
        rel.targetTable,
        aliasToCanonicalKey,
        canonicalDisplayName,
      );
      const duplicate = existing.relations.some(
        (r) =>
          r.field.toLowerCase() === rel.field.toLowerCase() &&
          r.targetTable.toLowerCase() === resolvedTarget.toLowerCase(),
      );
      if (!duplicate) {
        existing.relations.push({
          field: rel.field,
          targetTable: resolvedTarget,
          kind: rel.kind,
        });
      }
    }
  }

  return [...mergedMap.values()];
}

function resolveAliasTable(
  rawTarget: string,
  aliasToLower: Map<string, string>,
  displayNameByLower: Map<string, string>,
): string {
  const lower = rawTarget.toLowerCase();
  const matchedKey = aliasToLower.get(lower) ?? aliasToLower.get(lower.replace(/_/g, ''));
  if (!matchedKey) return rawTarget;
  return displayNameByLower.get(matchedKey) ?? rawTarget;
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
  if (lower.endsWith('.xml') || lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'db-schema';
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

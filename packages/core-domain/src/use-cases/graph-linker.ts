import type { CodeEdge, DbEntity, FileNode, SymbolNode } from '../entities/graph.js';
import type { ImportBinding } from '../ports/language-extractor.js';

export interface FileLinkMetadata {
  imports: string[];
  importBindings: ImportBinding[];
  tableHints: string[];
}

export interface LinkCrossFileGraphInput {
  files: FileNode[];
  symbols: SymbolNode[];
  rawEdges: CodeEdge[];
  dbEntities: DbEntity[];
  fileMetaMap: Map<string, FileLinkMetadata>;
  pathAliases?: Record<string, string[]>;
}

const CANDIDATE_EXTENSIONS = [
  '',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
];

export function linkCrossFileGraph(input: LinkCrossFileGraphInput): CodeEdge[] {
  const fileSet = new Set(input.files.map((f) => normalizePosix(f.path)));
  const symbolsByFile = new Map<string, SymbolNode[]>();
  const symbolByFileAndName = new Map<string, Map<string, SymbolNode>>();
  const javaClassesByName = new Map<string, SymbolNode[]>();

  for (const sym of input.symbols) {
    const normFile = normalizePosix(sym.filePath);
    const list = symbolsByFile.get(normFile) ?? [];
    list.push(sym);
    symbolsByFile.set(normFile, list);

    let nameMap = symbolByFileAndName.get(normFile);
    if (!nameMap) {
      nameMap = new Map();
      symbolByFileAndName.set(normFile, nameMap);
    }
    nameMap.set(sym.name, sym);

    // Also allow looking up Class.method by bare method name or class name
    const dotIdx = sym.name.indexOf('.');
    if (dotIdx > 0) {
      const bareMethod = sym.name.slice(dotIdx + 1);
      if (!nameMap.has(bareMethod)) {
        nameMap.set(bareMethod, sym);
      }
    }

    if (normFile.endsWith('.java') && (sym.kind === 'class' || sym.kind === 'interface')) {
      const clsList = javaClassesByName.get(sym.name) ?? [];
      clsList.push(sym);
      javaClassesByName.set(sym.name, clsList);
    }
  }

  const dbByLowerName = new Map<string, DbEntity>();
  for (const entity of input.dbEntities) {
    dbByLowerName.set(entity.tableName.toLowerCase(), entity);
  }

  const pathAliases = input.pathAliases ?? {};

  const resolveModuleTarget = (fromFile: string, specifier: string): string | null => {
    const cleanSpec = specifier.trim();
    if (!cleanSpec) return null;

    // 1. Relative specifier
    if (cleanSpec.startsWith('.')) {
      const base = joinPosix(dirnamePosix(fromFile), cleanSpec);
      return matchFileCandidate(base, fileSet);
    }

    // 2. Path alias or workspace package mapping
    for (const [aliasPattern, targets] of Object.entries(pathAliases)) {
      if (aliasPattern.endsWith('/*')) {
        const prefix = aliasPattern.slice(0, -1);
        if (cleanSpec.startsWith(prefix)) {
          const rest = cleanSpec.slice(prefix.length);
          for (const targetPattern of targets) {
            const targetBase = targetPattern.endsWith('/*')
              ? `${targetPattern.slice(0, -1)}${rest}`
              : `${targetPattern}${rest}`;
            const found = matchFileCandidate(targetBase, fileSet);
            if (found) return found;
          }
        }
      } else if (aliasPattern === cleanSpec) {
        for (const target of targets) {
          const found = matchFileCandidate(target, fileSet);
          if (found) return found;
        }
      }
    }

    // 3. Java package import (e.g. com.example.orders.OrderService)
    if (/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+\.[A-Z][A-Za-z0-9_]*$/.test(cleanSpec)) {
      const javaRelSuffix = `/${cleanSpec.replace(/\./g, '/')}.java`;
      for (const candidate of fileSet) {
        if (candidate.endsWith(javaRelSuffix) || candidate === javaRelSuffix.slice(1)) {
          return candidate;
        }
      }
      const simpleName = cleanSpec.split('.').pop();
      if (simpleName) {
        const matchedClass = javaClassesByName.get(simpleName)?.[0];
        if (matchedClass) return normalizePosix(matchedClass.filePath);
      }
    }

    // 4. Direct project-relative path (already normalized by an extractor)
    return matchFileCandidate(cleanSpec, fileSet);
  };

  const resolveImportedSymbol = (
    sourceFile: string,
    identifier: string,
    preferredKind?: 'interface' | 'class',
  ): SymbolNode | null => {
    const sameFileSym = symbolByFileAndName.get(sourceFile)?.get(identifier);
    if (sameFileSym && (!preferredKind || sameFileSym.kind === preferredKind)) {
      return sameFileSym;
    }

    const meta = input.fileMetaMap.get(sourceFile);
    if (meta) {
      for (const binding of meta.importBindings) {
        const directMatch =
          binding.importedNames.includes(identifier) ||
          binding.importedNames.some((n) => n === `* as ${identifier}` || n.endsWith(` as ${identifier}`));
        const nsPrefixMatch =
          identifier.includes('.') &&
          binding.importedNames.some((n) => n === `* as ${identifier.split('.')[0]}`);

        if (!directMatch && !nsPrefixMatch) continue;

        const targetFile = resolveModuleTarget(sourceFile, binding.specifier);
        if (!targetFile) continue;

        const lookupName = nsPrefixMatch ? identifier.split('.').slice(1).join('.') : identifier;
        const targetMap = symbolByFileAndName.get(targetFile);
        const found = targetMap?.get(lookupName);
        if (found) return found;

        // Re-export / barrel fallback: follow 1 level of index.ts imports
        const targetMeta = input.fileMetaMap.get(targetFile);
        if (targetMeta) {
          for (const nestedSpec of targetMeta.imports) {
            const nestedFile = resolveModuleTarget(targetFile, nestedSpec);
            if (!nestedFile) continue;
            const nestedFound = symbolByFileAndName.get(nestedFile)?.get(lookupName);
            if (nestedFound) return nestedFound;
          }
        }
      }

      // Check bare imports (Java package / wildcard import)
      for (const spec of meta.imports) {
        const targetFile = resolveModuleTarget(sourceFile, spec);
        if (!targetFile) continue;
        const found = symbolByFileAndName.get(targetFile)?.get(identifier);
        if (found) return found;
      }
    }

    if (sourceFile.endsWith('.java')) {
      const samePkgDir = dirnamePosix(sourceFile);
      for (const candidate of fileSet) {
        if (candidate.endsWith('.java') && dirnamePosix(candidate) === samePkgDir) {
          const found = symbolByFileAndName.get(candidate)?.get(identifier);
          if (found) return found;
        }
      }
    }

    return null;
  };

  const resolvedEdges: CodeEdge[] = [];
  const edgeKeys = new Set<string>();

  const pushEdge = (edge: CodeEdge): void => {
    const key = `${edge.sourceId}::${edge.edgeType}::${edge.targetId}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    resolvedEdges.push(edge);
  };

  for (const edge of input.rawEdges) {
    const sourceFile = extractFileFromNodeId(edge.sourceId);

    if (edge.edgeType === 'IMPORTS' && sourceFile) {
      const resolvedFile = resolveModuleTarget(sourceFile, edge.targetId);
      if (resolvedFile) {
        const primaryTarget = symbolsByFile.get(resolvedFile)?.find((s) => s.exported) ?? symbolsByFile.get(resolvedFile)?.[0];
        const sourceAnchor = symbolsByFile.get(sourceFile)?.[0]?.id ?? edge.sourceId;
        pushEdge({
          sourceId: sourceAnchor,
          targetId: primaryTarget?.id ?? `${resolvedFile}::__module__`,
          edgeType: 'IMPORTS',
          weight: edge.weight,
        });
        continue;
      }
    }

    if (edge.edgeType === 'CALLS' && sourceFile) {
      const resolvedTarget = resolveImportedSymbol(sourceFile, edge.targetId);
      if (resolvedTarget) {
        pushEdge({
          sourceId: edge.sourceId,
          targetId: resolvedTarget.id,
          edgeType: 'CALLS',
          weight: edge.weight,
        });
        continue;
      }
    }

    if (edge.edgeType === 'IMPLEMENTS' && sourceFile) {
      const resolvedIface = resolveImportedSymbol(sourceFile, edge.targetId, 'interface');
      if (resolvedIface) {
        pushEdge({
          sourceId: edge.sourceId,
          targetId: resolvedIface.id,
          edgeType: 'IMPLEMENTS',
          weight: edge.weight,
        });
        continue;
      }
    }

    pushEdge(edge);
  }

  // Emit USES_TABLE edges connecting code modules/symbols to DbEntities
  for (const file of input.files) {
    const normFile = normalizePosix(file.path);
    const meta = input.fileMetaMap.get(normFile);
    const fileSymbols = symbolsByFile.get(normFile) ?? [];
    const anchorSymbol = fileSymbols.find((s) => s.exported) ?? fileSymbols[0];
    const sourceId = anchorSymbol?.id ?? `${normFile}::__module__`;

    if (meta) {
      for (const hint of meta.tableHints) {
        const matched = dbByLowerName.get(hint.toLowerCase());
        if (matched) {
          pushEdge({
            sourceId,
            targetId: matched.mappedSymbolId ?? `db::${matched.tableName}`,
            edgeType: 'USES_TABLE',
            weight: 0.9,
          });
        }
      }
    }
  }

  return resolvedEdges;
}

function extractFileFromNodeId(nodeId: string): string | null {
  const idx = nodeId.indexOf('::');
  if (idx <= 0) return null;
  const candidate = nodeId.slice(0, idx);
  if (candidate === 'route' || candidate === 'db') return null;
  return normalizePosix(candidate);
}

function matchFileCandidate(basePath: string, fileSet: Set<string>): string | null {
  const clean = normalizePosix(basePath).replace(/\.(js|jsx|mjs|cjs)$/, '');
  for (const ext of CANDIDATE_EXTENSIONS) {
    const candidate = `${clean}${ext}`;
    if (fileSet.has(candidate)) {
      return candidate;
    }
  }
  if (fileSet.has(normalizePosix(basePath))) {
    return normalizePosix(basePath);
  }
  return null;
}

function normalizePosix(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0 && stack[stack.length - 1] !== '..') {
        stack.pop();
      } else {
        stack.push('..');
      }
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

function dirnamePosix(filePath: string): string {
  const norm = normalizePosix(filePath);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(0, idx) : '';
}

function joinPosix(dir: string, rel: string): string {
  return normalizePosix(dir ? `${dir}/${rel}` : rel);
}

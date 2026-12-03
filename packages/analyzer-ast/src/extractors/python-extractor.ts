import { posix as pathPosix } from 'node:path';
import type {
  AstExtractionResult,
  CodeEdge,
  ILanguageExtractor,
  ImportBinding,
  SymbolNode,
} from '@repo-brain/core-domain';

const PY_KEYWORDS = new Set([
  'if',
  'elif',
  'else',
  'for',
  'while',
  'with',
  'try',
  'except',
  'return',
  'raise',
  'print',
  'len',
  'range',
  'str',
  'int',
  'float',
  'bool',
  'list',
  'dict',
  'set',
  'tuple',
  'super',
]);

export class PythonLanguageExtractor implements ILanguageExtractor {
  readonly id = 'python-fastapi-django';

  supportsFile(filePath: string): boolean {
    return filePath.toLowerCase().endsWith('.py');
  }

  async extract(filePath: string, content: string): Promise<AstExtractionResult> {
    const normalizedPath = filePath.replace(/\\/g, '/');
    const lines = content.split(/\r?\n/);
    const symbols: SymbolNode[] = [];
    const seenSymbolIds = new Set<string>();
    const edges: CodeEdge[] = [];
    const edgeKeys = new Set<string>();
    const imports: string[] = [];
    const importBindings: ImportBinding[] = [];
    const tableHints = new Set<string>();
    const symbolTableHints = new Map<string, Set<string>>();
    const fileNodeId = `${normalizedPath}::__module__`;

    const pushEdge = (edge: CodeEdge): void => {
      const key = `${edge.sourceId}::${edge.edgeType}::${edge.targetId}`;
      if (edgeKeys.has(key)) return;
      edgeKeys.add(key);
      edges.push(edge);
    };

    const addHint = (scopeId: string, tbl: string): void => {
      const clean = tbl.replace(/[`"']/g, '').trim();
      if (!clean || clean.length <= 2 || /^(select|where|values|set|dual)$/i.test(clean)) return;
      tableHints.add(clean);
      if (scopeId !== fileNodeId) {
        const set = symbolTableHints.get(scopeId) ?? new Set<string>();
        set.add(clean);
        symbolTableHints.set(scopeId, set);
      }
    };

    let currentClass: { name: string; indent: number } | null = null;
    let currentScope: { id: string; indent: number } = { id: fileNodeId, indent: -1 };
    let pendingDecorators: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i] ?? '';
      const trimmed = rawLine.trim();
      const lineNumber = i + 1;
      if (!trimmed || trimmed.startsWith('#')) continue;

      const indent = rawLine.length - rawLine.trimStart().length;

      if (currentScope.id !== fileNodeId && indent <= currentScope.indent && !trimmed.startsWith('@')) {
        currentScope = { id: fileNodeId, indent: -1 };
      }
      if (currentClass && indent <= currentClass.indent && !trimmed.startsWith('@')) {
        currentClass = null;
      }

      // Imports
      const fromImport = /^from\s+([.\w]+)\s+import\s+(.+)$/.exec(trimmed);
      if (fromImport?.[1] && fromImport[2]) {
        const spec = fromImport[1];
        const names = fromImport[2]
          .replace(/[()]/g, '')
          .split(',')
          .map((p) => p.trim().split(/\s+as\s+/)[0]?.trim() ?? '')
          .filter(Boolean);
        const resolved = resolvePythonImport(normalizedPath, spec);
        imports.push(resolved);
        importBindings.push({ specifier: resolved, importedNames: names });
        pushEdge({ sourceId: fileNodeId, targetId: resolved, edgeType: 'IMPORTS', weight: 1 });
        continue;
      }

      const plainImport = /^import\s+([\w.,\s]+)$/.exec(trimmed);
      if (plainImport?.[1]) {
        for (const item of plainImport[1].split(',')) {
          const mod = item.trim().split(/\s+as\s+/)[0]?.trim();
          if (!mod) continue;
          const resolved = resolvePythonImport(normalizedPath, mod);
          imports.push(resolved);
          importBindings.push({ specifier: resolved, importedNames: [mod.split('.').pop() ?? mod] });
          pushEdge({ sourceId: fileNodeId, targetId: resolved, edgeType: 'IMPORTS', weight: 1 });
        }
        continue;
      }

      if (trimmed.startsWith('@')) {
        pendingDecorators.push(trimmed);
        continue;
      }

      // Class declaration
      const classMatch = /^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(([^)]*)\))?\s*:/.exec(trimmed);
      if (classMatch?.[1]) {
        const className = classMatch[1];
        const bases = classMatch[2] ?? '';
        const id = `${normalizedPath}::${className}`;
        if (!seenSymbolIds.has(id)) {
          seenSymbolIds.add(id);
          symbols.push({
            id,
            filePath: normalizedPath,
            name: className,
            kind: 'class',
            signature: trimmed.replace(/:$/, '').slice(0, 240),
            startLine: lineNumber,
            endLine: lineNumber,
            exported: !className.startsWith('_'),
          });
        }
        currentClass = { name: className, indent };
        currentScope = { id, indent };
        if (/models\.Model|Base\b|SQLModel/.test(bases)) {
          addHint(id, className);
        }
        pendingDecorators = [];
        continue;
      }

      // Function / method declaration (supports nested parens like Depends(get_current_user) in params)
      const defMatch =
        /^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)(?:\s*->\s*([^:]+))?\s*:$/.exec(
          trimmed,
        );
      if (defMatch?.[1]) {
        const fnName = defMatch[1];
        const params = defMatch[2]?.trim() ?? '';
        const ret = defMatch[3]?.trim() ? ` -> ${defMatch[3].trim()}` : '';
        const fullName = currentClass ? `${currentClass.name}.${fnName}` : fnName;
        const symId = `${normalizedPath}::${fullName}`;
        const guards = extractPythonGuards(pendingDecorators, params);

        if (!seenSymbolIds.has(symId)) {
          seenSymbolIds.add(symId);
          symbols.push({
            id: symId,
            filePath: normalizedPath,
            name: fullName,
            kind: currentClass ? 'method' : 'function',
            signature: `def ${fullName}(${params})${ret}${guards.length > 0 ? ` [guards: ${guards.join(', ')}]` : ''}`.slice(
              0,
              240,
            ),
            startLine: lineNumber,
            endLine: lineNumber,
            exported: !fnName.startsWith('_'),
          });
        }

        // FastAPI / Flask route decorators
        for (const dec of pendingDecorators) {
          const routeDec =
            /^@[A-Za-z_][A-Za-z0-9_.]*\.(get|post|put|delete|patch|route)\s*\(\s*['"]([^'"]+)['"]/.exec(
              dec,
            );
          if (routeDec?.[1] && routeDec[2]) {
            const verb = routeDec[1] === 'route' ? 'REQUEST' : routeDec[1].toUpperCase();
            const routeName = `${verb} ${routeDec[2]}`;
            const routeId = `${normalizedPath}::${routeName}`;
            if (!seenSymbolIds.has(routeId)) {
              seenSymbolIds.add(routeId);
              symbols.push({
                id: routeId,
                filePath: normalizedPath,
                name: routeName,
                kind: 'route',
                signature: `${routeName}${guards.length > 0 ? ` [guards: ${guards.join(', ')}]` : ''}`.slice(
                  0,
                  240,
                ),
                startLine: lineNumber,
                endLine: lineNumber,
                exported: true,
              });
            }
            pushEdge({
              sourceId: symId,
              targetId: `route::${routeName}`,
              edgeType: 'EXPOSES_ROUTE',
              weight: 1,
            });
          }
        }

        currentScope = { id: symId, indent };
        pendingDecorators = [];
        continue;
      }

      pendingDecorators = [];

      // Django `path("orders/", order_view)`
      const djangoPath = /\b(?:path|re_path)\s*\(\s*['"]([^'"]+)['"]\s*,\s*([A-Za-z_][A-Za-z0-9_.]*)/.exec(
        trimmed,
      );
      if (djangoPath?.[1] && djangoPath[2]) {
        const cleanPath = djangoPath[1].startsWith('/') ? djangoPath[1] : `/${djangoPath[1]}`;
        const routeName = `REQUEST ${cleanPath}`;
        const routeId = `${normalizedPath}::${routeName}`;
        if (!seenSymbolIds.has(routeId)) {
          seenSymbolIds.add(routeId);
          symbols.push({
            id: routeId,
            filePath: normalizedPath,
            name: routeName,
            kind: 'route',
            signature: routeName,
            startLine: lineNumber,
            endLine: lineNumber,
            exported: true,
          });
        }
        pushEdge({
          sourceId: currentScope.id,
          targetId: `route::${routeName}`,
          edgeType: 'EXPOSES_ROUTE',
          weight: 1,
        });
        pushEdge({
          sourceId: currentScope.id,
          targetId: djangoPath[2].split('.').pop() ?? djangoPath[2],
          edgeType: 'CALLS',
          weight: 0.9,
        });
      }

      // __tablename__ / SQL / ORM hints
      const tblAttr = /^__tablename__\s*=\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]/.exec(trimmed);
      if (tblAttr?.[1]) addHint(currentScope.id, tblAttr[1]);

      const sqlRe = /\b(?:FROM|INTO|UPDATE|JOIN)\s+[`"]?([A-Za-z_][A-Za-z0-9_]*)[`"]?/gi;
      let sqlMatch: RegExpExecArray | null;
      while ((sqlMatch = sqlRe.exec(trimmed)) !== null) {
        if (sqlMatch[1]) addHint(currentScope.id, sqlMatch[1]);
      }

      const ormQuery = /\.(?:query|select)\s*\(\s*([A-Z][A-Za-z0-9_]*)/.exec(trimmed);
      if (ormQuery?.[1]) addHint(currentScope.id, ormQuery[1]);

      // Call expressions
      const callRe = /\b((?:[A-Za-z_][A-Za-z0-9_]*\.)?[A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
      let callMatch: RegExpExecArray | null;
      while ((callMatch = callRe.exec(trimmed)) !== null) {
        const rawCallee = callMatch[1];
        if (!rawCallee) continue;
        const callee = rawCallee.startsWith('self.') ? rawCallee.slice(5) : rawCallee;
        const bare = callee.split('.').pop() ?? callee;
        if (PY_KEYWORDS.has(callee) || PY_KEYWORDS.has(bare)) continue;
        pushEdge({ sourceId: currentScope.id, targetId: callee, edgeType: 'CALLS', weight: 0.8 });
      }
    }

    const symbolTableHintsRecord: Record<string, string[]> = {};
    for (const [symId, set] of symbolTableHints) {
      if (set.size > 0) symbolTableHintsRecord[symId] = [...set];
    }

    const roleTag = inferPythonRoleTag(normalizedPath, content, symbols);
    return {
      language: 'python',
      roleTag,
      symbols,
      edges,
      imports,
      importBindings,
      tableHints: [...tableHints],
      symbolTableHints: symbolTableHintsRecord,
      patternTags: [],
    };
  }
}

function extractPythonGuards(decorators: string[], params: string): string[] {
  const guards = new Set<string>();
  for (const dec of decorators) {
    if (/@(?:login_required|permission_required|requires_auth|auth_required|jwt_required)\b/.test(dec)) {
      guards.add(dec.split('(')[0] ?? dec);
    }
  }
  const dependsRe = /Depends\(\s*([A-Za-z_][A-Za-z0-9_.]*)\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = dependsRe.exec(params)) !== null) {
    if (m[1] && /(auth|user|role|perm|guard|token)/i.test(m[1])) {
      guards.add(`Depends(${m[1]})`);
    }
  }
  return [...guards];
}

function resolvePythonImport(fromFile: string, moduleSpec: string): string {
  if (!moduleSpec.startsWith('.')) {
    return moduleSpec.replace(/\./g, '/');
  }
  const dir = pathPosix.dirname(fromFile);
  const rel = moduleSpec.replace(/^\.+/, '').replace(/\./g, '/');
  return rel ? pathPosix.normalize(pathPosix.join(dir, rel)) : dir;
}

function inferPythonRoleTag(filePath: string, content: string, symbols: SymbolNode[]): string {
  const lower = filePath.toLowerCase();
  if (lower.includes('test_') || lower.includes('_test.py') || lower.includes('/tests/')) {
    return 'test';
  }
  if (
    symbols.some((s) => s.kind === 'route') ||
    lower.includes('router') ||
    lower.includes('views.py') ||
    lower.includes('controller')
  ) {
    return 'controller';
  }
  if (
    lower.includes('repository') ||
    lower.includes('models.py') ||
    content.includes('__tablename__') ||
    content.includes('sqlalchemy')
  ) {
    return 'persistence';
  }
  if (lower.includes('service') || lower.includes('use_case')) return 'service';
  return 'module';
}

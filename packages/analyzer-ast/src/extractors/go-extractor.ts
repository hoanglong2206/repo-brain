import type {
  AstExtractionResult,
  CodeEdge,
  ILanguageExtractor,
  ImportBinding,
  SymbolNode,
} from '@repo-brain/core-domain';

const GO_KEYWORDS = new Set([
  'if',
  'for',
  'switch',
  'select',
  'return',
  'make',
  'new',
  'len',
  'cap',
  'append',
  'copy',
  'delete',
  'close',
  'panic',
  'recover',
  'print',
  'println',
]);

export class GoLanguageExtractor implements ILanguageExtractor {
  readonly id = 'go-std-gin';

  supportsFile(filePath: string): boolean {
    return filePath.toLowerCase().endsWith('.go');
  }

  async extract(filePath: string, content: string): Promise<AstExtractionResult> {
    const normalizedPath = filePath.replace(/\\/g, '/');
    const cleaned = content
      .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
      .replace(/\/\/[^\r\n]*/g, '');
    const lines = cleaned.split(/\r?\n/);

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

    let inImportBlock = false;
    let braceDepth = 0;
    let activeScopeId = fileNodeId;
    let activeScopeDepth = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]?.trim() ?? '';
      const lineNumber = i + 1;
      if (!line) continue;

      if (inImportBlock) {
        if (line === ')') {
          inImportBlock = false;
          continue;
        }
        const pkgMatch = /^(?:([A-Za-z_][A-Za-z0-9_]*)\s+)?["']([^"']+)["']/.exec(line);
        if (pkgMatch?.[2]) {
          const spec = pkgMatch[2];
          const alias = pkgMatch[1] ?? spec.split('/').pop() ?? spec;
          imports.push(spec);
          importBindings.push({ specifier: spec, importedNames: [alias] });
          pushEdge({ sourceId: fileNodeId, targetId: spec, edgeType: 'IMPORTS', weight: 1 });
        }
        continue;
      }

      if (line.startsWith('import (')) {
        inImportBlock = true;
        continue;
      }
      const singleImport = /^import\s+(?:([A-Za-z_][A-Za-z0-9_]*)\s+)?["']([^"']+)["']/.exec(line);
      if (singleImport?.[2]) {
        const spec = singleImport[2];
        const alias = singleImport[1] ?? spec.split('/').pop() ?? spec;
        imports.push(spec);
        importBindings.push({ specifier: spec, importedNames: [alias] });
        pushEdge({ sourceId: fileNodeId, targetId: spec, edgeType: 'IMPORTS', weight: 1 });
        continue;
      }

      const depthBefore = braceDepth;
      const opens = countChar(line, '{');
      const closes = countChar(line, '}');
      const depthAfter = Math.max(0, depthBefore + opens - closes);

      // type Name struct / interface
      const typeMatch = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+(struct|interface)\b/.exec(line);
      if (typeMatch?.[1] && typeMatch[2]) {
        const typeName = typeMatch[1];
        const id = `${normalizedPath}::${typeName}`;
        if (!seenSymbolIds.has(id)) {
          seenSymbolIds.add(id);
          symbols.push({
            id,
            filePath: normalizedPath,
            name: typeName,
            kind: typeMatch[2] === 'interface' ? 'interface' : 'class',
            signature: line.replace(/\{$/, '').trim().slice(0, 240),
            startLine: lineNumber,
            endLine: lineNumber,
            exported: /^[A-Z]/.test(typeName),
          });
        }
        braceDepth = depthAfter;
        continue;
      }

      // func (r *Receiver) Method(...) / func Name(...)
      const funcMatch =
        /^func\s+(?:\(\s*[A-Za-z_][A-Za-z0-9_]*\s+\*?([A-Za-z_][A-Za-z0-9_]*)\s*\)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)(?:\s*([^{]+))?/.exec(
          line,
        );
      if (funcMatch?.[2]) {
        const receiverType = funcMatch[1];
        const fnName = funcMatch[2];
        const params = funcMatch[3]?.trim() ?? '';
        const ret = funcMatch[4]?.trim() ? ` ${funcMatch[4].trim()}` : '';
        const fullName = receiverType ? `${receiverType}.${fnName}` : fnName;
        const symId = `${normalizedPath}::${fullName}`;

        if (!seenSymbolIds.has(symId)) {
          seenSymbolIds.add(symId);
          symbols.push({
            id: symId,
            filePath: normalizedPath,
            name: fullName,
            kind: receiverType ? 'method' : 'function',
            signature: `func ${fullName}(${params})${ret}`.slice(0, 240),
            startLine: lineNumber,
            endLine: lineNumber,
            exported: /^[A-Z]/.test(fnName),
          });
        }
        if (opens > closes) {
          activeScopeId = symId;
          activeScopeDepth = depthBefore;
        }
        braceDepth = depthAfter;
        continue;
      }

      const callerId = depthBefore > activeScopeDepth ? activeScopeId : fileNodeId;

      // Gin / Echo / Fiber / Chi / net-http routes
      const goRouteRe =
        /\b([A-Za-z_][A-Za-z0-9_.]*)\.(GET|POST|PUT|DELETE|PATCH|HandleFunc|Get|Post|Put|Delete|Patch)\s*\(\s*["']([^"']+)["']\s*,\s*([^)]+)\)/.exec(
          line,
        );
      if (goRouteRe?.[2] && goRouteRe[3] && goRouteRe[4]) {
        const verb = goRouteRe[2] === 'HandleFunc' ? 'REQUEST' : goRouteRe[2].toUpperCase();
        const routeName = `${verb} ${goRouteRe[3]}`;
        const args = goRouteRe[4]
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean);
        const handlerExpr = args[args.length - 1] ?? '';
        const middlewares = args.slice(0, -1);
        const routeId = `${normalizedPath}::${routeName}`;

        if (!seenSymbolIds.has(routeId)) {
          seenSymbolIds.add(routeId);
          symbols.push({
            id: routeId,
            filePath: normalizedPath,
            name: routeName,
            kind: 'route',
            signature: `${routeName}${middlewares.length > 0 ? ` [guards: ${middlewares.join(', ')}]` : ''}`.slice(
              0,
              240,
            ),
            startLine: lineNumber,
            endLine: lineNumber,
            exported: true,
          });
        }
        pushEdge({
          sourceId: callerId,
          targetId: `route::${routeName}`,
          edgeType: 'EXPOSES_ROUTE',
          weight: 1,
        });
        const cleanHandler = handlerExpr.replace(/^\w+\./, '');
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(cleanHandler)) {
          pushEdge({
            sourceId: callerId,
            targetId: cleanHandler,
            edgeType: 'CALLS',
            weight: 0.9,
          });
        }
      }

      // GORM .Table("...") & SQL hints
      const gormTbl = /\.Table\s*\(\s*["']([A-Za-z_][A-Za-z0-9_]*)["']/.exec(line);
      if (gormTbl?.[1]) addHint(callerId, gormTbl[1]);

      const sqlRe = /\b(?:FROM|INTO|UPDATE|JOIN)\s+[`"]?([A-Za-z_][A-Za-z0-9_]*)[`"]?/gi;
      let sqlMatch: RegExpExecArray | null;
      while ((sqlMatch = sqlRe.exec(line)) !== null) {
        if (sqlMatch[1]) addHint(callerId, sqlMatch[1]);
      }

      // Call expressions
      const callRe = /\b((?:[A-Za-z_][A-Za-z0-9_]*\.)?[A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
      let callMatch: RegExpExecArray | null;
      while ((callMatch = callRe.exec(line)) !== null) {
        const rawCallee = callMatch[1];
        if (!rawCallee) continue;
        const bare = rawCallee.split('.').pop() ?? rawCallee;
        if (GO_KEYWORDS.has(rawCallee) || GO_KEYWORDS.has(bare)) continue;
        pushEdge({ sourceId: callerId, targetId: bare, edgeType: 'CALLS', weight: 0.8 });
      }

      braceDepth = depthAfter;
      if (braceDepth <= activeScopeDepth) {
        activeScopeId = fileNodeId;
        activeScopeDepth = 0;
      }
    }

    const symbolTableHintsRecord: Record<string, string[]> = {};
    for (const [symId, set] of symbolTableHints) {
      if (set.size > 0) symbolTableHintsRecord[symId] = [...set];
    }

    const roleTag = inferGoRoleTag(normalizedPath, content, symbols);
    return {
      language: 'go',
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

function countChar(text: string, ch: string): number {
  let c = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ch) c += 1;
  }
  return c;
}

function inferGoRoleTag(filePath: string, content: string, symbols: SymbolNode[]): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('_test.go')) return 'test';
  if (
    symbols.some((s) => s.kind === 'route') ||
    lower.includes('handler') ||
    lower.includes('controller') ||
    lower.includes('router')
  ) {
    return 'controller';
  }
  if (
    lower.includes('repository') ||
    lower.includes('store') ||
    content.includes('gorm.io') ||
    content.includes('database/sql')
  ) {
    return 'persistence';
  }
  if (lower.includes('service') || lower.includes('usecase')) return 'service';
  return 'module';
}

import { posix as pathPosix } from 'node:path';
import type {
  AstExtractionResult,
  CodeEdge,
  ILanguageExtractor,
  ImportBinding,
  SymbolKind,
  SymbolNode,
} from '@repo-brain/core-domain';

const SUPPORTED_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs'];

const CONTROL_FLOW_KEYWORDS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'return',
  'throw',
  'typeof',
  'await',
  'new',
  'super',
  'import',
  'require',
]);

export class TypeScriptLanguageExtractor implements ILanguageExtractor {
  readonly id = 'typescript-javascript';

  supportsFile(filePath: string): boolean {
    const lower = filePath.toLowerCase();
    if (lower.endsWith('.d.ts')) return false;
    return SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  }

  async extract(filePath: string, content: string): Promise<AstExtractionResult> {
    const normalizedPath = filePath.replace(/\\/g, '/');
    const symbols: SymbolNode[] = [];
    const edges: CodeEdge[] = [];
    const imports: string[] = [];
    const importBindings: ImportBinding[] = [];
    const fileNodeId = `${normalizedPath}::__module__`;

    const masked = maskCommentsAndStrings(content);
    const lines = content.split(/\r?\n/);
    const maskedLines = masked.split(/\r?\n/);

    // 1. Extract static ESM imports + bindings (supports multi-line imports)
    const importRegex = /\bimport\s+(type\s+)?([\s\S]*?)['"]([^'"]+)['"]/g;
    let importMatch: RegExpExecArray | null;
    while ((importMatch = importRegex.exec(content)) !== null) {
      const isTypeOnly = Boolean(importMatch[1]);
      const clause = (importMatch[2] ?? '').trim();
      const spec = importMatch[3];
      if (!spec) continue;
      // Verify match starts outside a comment by checking masked text at match index
      if (masked[importMatch.index] !== 'i') continue;

      imports.push(spec);
      importBindings.push({
        specifier: spec,
        importedNames: parseImportClause(clause),
        isTypeOnly,
      });
      edges.push({
        sourceId: fileNodeId,
        targetId: resolveImportTarget(normalizedPath, spec),
        edgeType: 'IMPORTS',
        weight: 1,
      });
    }

    // 2. Line-by-line brace-depth-aware declaration & call extraction
    let braceDepth = 0;
    let activeClass: { name: string; depth: number; exported: boolean; id: string } | null = null;
    let activeScopeId: string = fileNodeId;
    let activeScopeDepth = 0;
    const seenSymbolIds = new Set<string>();

    const pushSymbol = (
      name: string,
      kind: SymbolKind,
      signature: string,
      startLine: number,
      endLine: number,
      exported: boolean,
    ): SymbolNode => {
      const id = `${normalizedPath}::${name}`;
      const sym: SymbolNode = {
        id,
        filePath: normalizedPath,
        name,
        kind,
        signature: signature.slice(0, 240),
        startLine,
        endLine: Math.max(startLine, endLine),
        exported,
      };
      if (!seenSymbolIds.has(id)) {
        seenSymbolIds.add(id);
        symbols.push(sym);
      }
      return sym;
    };

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i] ?? '';
      const maskedLine = maskedLines[i] ?? '';
      const trimmed = rawLine.trim();
      const maskedTrimmed = maskedLine.trim();
      const lineNum = i + 1;

      if (!maskedTrimmed) {
        continue;
      }

      const depthBefore = braceDepth;
      const opens = countChar(maskedLine, '{');
      const closes = countChar(maskedLine, '}');
      const depthAfter = Math.max(0, depthBefore + opens - closes);

      // Exit active scope if brace closed
      if (activeClass && depthBefore <= activeClass.depth && i > 0 && closes > 0 && depthAfter <= activeClass.depth) {
        // Class closes at end of this line if depth dropped back
      }

      if (depthBefore === 0) {
        const fnMatch =
          /^(export\s+(?:default\s+)?)?(async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\(([^)]*)\)(?:\s*:\s*([^={]+))?/.exec(
            trimmed,
          );
        if (fnMatch?.[3]) {
          const name = fnMatch[3];
          const exported = Boolean(fnMatch[1]);
          const params = fnMatch[4]?.trim() ?? '';
          const ret = fnMatch[5]?.trim() ? `: ${fnMatch[5].trim()}` : '';
          const isComponent = normalizedPath.endsWith('.tsx') && /^[A-Z]/.test(name);
          const endLine = findBlockEndLine(maskedLines, i);
          const sym = pushSymbol(
            name,
            isComponent ? 'component' : 'function',
            `function ${name}(${params})${ret}`,
            lineNum,
            endLine,
            exported,
          );
          if (opens > closes) {
            activeScopeId = sym.id;
            activeScopeDepth = depthBefore;
          }
          extractCallsFromLine(rawLine, maskedLine, sym.id, fileNodeId, lineNum, pushSymbol, edges);
          braceDepth = depthAfter;
          continue;
        }

        const classMatch =
          /^(export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:[^{]*?\bimplements\s+([^{]+))?/.exec(
            trimmed,
          );
        if (classMatch?.[2]) {
          const className = classMatch[2];
          const exported = Boolean(classMatch[1]);
          const endLine = findBlockEndLine(maskedLines, i);
          const sym = pushSymbol(
            className,
            'class',
            `class ${className}`,
            lineNum,
            endLine,
            exported,
          );

          if (classMatch[3]) {
            for (const iface of classMatch[3].split(',')) {
              const target = iface.trim().split(/[\s<]/)[0];
              if (target) {
                edges.push({
                  sourceId: sym.id,
                  targetId: target,
                  edgeType: 'IMPLEMENTS',
                  weight: 1,
                });
              }
            }
          }

          if (opens > closes) {
            activeClass = { name: className, depth: depthBefore, exported, id: sym.id };
            activeScopeId = sym.id;
            activeScopeDepth = depthBefore;
          }
          braceDepth = depthAfter;
          continue;
        }

        const ifaceMatch = /^(export\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(trimmed);
        if (ifaceMatch?.[2]) {
          const endLine = findBlockEndLine(maskedLines, i);
          pushSymbol(
            ifaceMatch[2],
            'interface',
            `interface ${ifaceMatch[2]}`,
            lineNum,
            endLine,
            Boolean(ifaceMatch[1]),
          );
          braceDepth = depthAfter;
          continue;
        }

        const typeMatch = /^(export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=/.exec(trimmed);
        if (typeMatch?.[2]) {
          pushSymbol(
            typeMatch[2],
            'type',
            `type ${typeMatch[2]}`,
            lineNum,
            lineNum,
            Boolean(typeMatch[1]),
          );
          braceDepth = depthAfter;
          continue;
        }

        const arrowVarMatch =
          /^(export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?\(([^)]*)\)(?:\s*:\s*[^=]+)?\s*=>/.exec(
            trimmed,
          );
        if (arrowVarMatch?.[2]) {
          const varName = arrowVarMatch[2];
          const exported = Boolean(arrowVarMatch[1]);
          const params = arrowVarMatch[3]?.trim() ?? '';
          const kind: SymbolKind =
            normalizedPath.endsWith('.tsx') && /^[A-Z]/.test(varName) ? 'component' : 'function';
          const endLine = opens > closes ? findBlockEndLine(maskedLines, i) : lineNum;
          const sym = pushSymbol(
            varName,
            kind,
            `const ${varName} = (${params}) => ...`,
            lineNum,
            endLine,
            exported,
          );
          if (opens > closes) {
            activeScopeId = sym.id;
            activeScopeDepth = depthBefore;
          }
          extractCallsFromLine(rawLine, maskedLine, sym.id, fileNodeId, lineNum, pushSymbol, edges);
          braceDepth = depthAfter;
          continue;
        }

        const exportConstMatch = /^export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/.exec(trimmed);
        if (exportConstMatch?.[1]) {
          pushSymbol(
            exportConstMatch[1],
            'variable',
            `export const ${exportConstMatch[1]}`,
            lineNum,
            lineNum,
            true,
          );
        }
      } else if (activeClass && depthBefore === activeClass.depth + 1) {
        const methodMatch =
          /^(?:(?:public|private|protected|static|readonly|async|override)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\(([^)]*)\)(?:\s*:\s*([^={]+))?\s*\{/.exec(
            trimmed,
          );
        if (
          methodMatch?.[1] &&
          methodMatch[1] !== 'constructor' &&
          !CONTROL_FLOW_KEYWORDS.has(methodMatch[1])
        ) {
          const methodName = `${activeClass.name}.${methodMatch[1]}`;
          const params = methodMatch[2]?.trim() ?? '';
          const ret = methodMatch[3]?.trim() ? `: ${methodMatch[3].trim()}` : '';
          const endLine = findBlockEndLine(maskedLines, i);
          const sym = pushSymbol(
            methodName,
            'method',
            `${methodName}(${params})${ret}`,
            lineNum,
            endLine,
            activeClass.exported && !trimmed.startsWith('private '),
          );
          activeScopeId = sym.id;
          activeScopeDepth = depthBefore;
          braceDepth = depthAfter;
          continue;
        }
      }

      const callerId = depthBefore > activeScopeDepth ? activeScopeId : fileNodeId;
      extractCallsFromLine(rawLine, maskedLine, callerId, fileNodeId, lineNum, pushSymbol, edges);

      braceDepth = depthAfter;
      if (activeClass && braceDepth <= activeClass.depth) {
        activeClass = null;
      }
      if (braceDepth <= activeScopeDepth) {
        activeScopeId = fileNodeId;
        activeScopeDepth = 0;
      }
    }

    const language =
      normalizedPath.endsWith('.js') ||
      normalizedPath.endsWith('.jsx') ||
      normalizedPath.endsWith('.mjs') ||
      normalizedPath.endsWith('.cjs')
        ? 'javascript'
        : 'typescript';

    return {
      language,
      roleTag: inferRoleTag(normalizedPath, content, symbols),
      symbols,
      edges,
      imports,
      importBindings,
      tableHints: extractTableHints(content),
      patternTags: detectTsPatternTags(normalizedPath, content, imports, masked),
    };
  }
}

function parseImportClause(clause: string): string[] {
  const names: string[] = [];
  if (!clause) return names;
  const withoutFrom = clause.replace(/\bfrom\s*$/, '').trim();
  if (!withoutFrom) return names;

  const namedMatch = /\{([\s\S]*?)\}/.exec(withoutFrom);
  if (namedMatch?.[1]) {
    for (const part of namedMatch[1].split(',')) {
      const cleaned = part.replace(/^\s*type\s+/, '').trim();
      if (!cleaned) continue;
      const aliasParts = cleaned.split(/\s+as\s+/);
      const localName = (aliasParts[1] ?? aliasParts[0])?.trim();
      if (localName) names.push(localName);
      if (aliasParts[0]?.trim() && aliasParts[1]?.trim()) {
        names.push(aliasParts[0].trim());
      }
    }
  }

  const nsMatch = /\*\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(withoutFrom);
  if (nsMatch?.[1]) {
    names.push(`* as ${nsMatch[1]}`);
  }

  const defaultCandidate = withoutFrom
    .replace(/\{[\s\S]*?\}/g, '')
    .replace(/\*\s+as\s+[A-Za-z_$][A-Za-z0-9_$]*/g, '')
    .replace(/,/g, '')
    .trim();
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(defaultCandidate)) {
    names.push(defaultCandidate);
  }

  return names;
}

function extractTableHints(content: string): string[] {
  const hints = new Set<string>();

  const sqlTableRegex = /\b(?:FROM|INTO|UPDATE)\s+[`"]?([a-zA-Z_][a-zA-Z0-9_]*)[`"]?/gi;
  let match: RegExpExecArray | null;
  while ((match = sqlTableRegex.exec(content)) !== null) {
    if (match[1]) hints.add(match[1]);
  }

  const prismaRegex = /\bprisma\.([a-zA-Z_][a-zA-Z0-9_]*)\./g;
  while ((match = prismaRegex.exec(content)) !== null) {
    if (match[1]) hints.add(match[1]);
  }

  const drizzleTableRegex = /sqliteTable\s*\(\s*['"]([a-zA-Z_][a-zA-Z0-9_]*)['"]/g;
  while ((match = drizzleTableRegex.exec(content)) !== null) {
    if (match[1]) hints.add(match[1]);
  }

  return [...hints];
}

function detectTsPatternTags(
  filePath: string,
  content: string,
  imports: string[],
  masked: string,
): string[] {
  const tags = new Set<string>();
  const lower = filePath.toLowerCase();
  if (lower.includes('.test.') || lower.includes('.spec.')) {
    return [];
  }

  if (imports.some((i) => i === 'axios' || i.includes('/axios'))) {
    tags.add('http:axios');
  } else if (/\bfetch\s*\(/.test(masked)) {
    tags.add('http:fetch');
  }

  if (imports.some((i) => i === 'zustand' || i.startsWith('zustand/'))) {
    tags.add('state:zustand');
  }
  if (imports.some((i) => i === 'redux' || i === 'react-redux' || i === '@reduxjs/toolkit')) {
    tags.add('state:redux');
  }

  if (imports.some((i) => i.startsWith('drizzle-orm') || i === '@prisma/client' || i === 'typeorm')) {
    tags.add('db:orm');
  } else if (imports.some((i) => i === 'better-sqlite3' || i === 'pg' || i === 'mysql2')) {
    tags.add('db:raw-sql');
  }

  if (lower.endsWith('.tsx') || lower.endsWith('.jsx')) {
    if (/\bextends\s+(?:React\.)?(?:Pure)?Component\b/.test(content)) {
      tags.add('ui:react-class');
    } else if (/\buse(?:State|Effect|Memo|Callback|Query|Mutation)\b/.test(content)) {
      tags.add('ui:react-hooks');
    }
  }

  if (imports.includes('zod')) tags.add('validation:zod');
  if (imports.some((i) => i === 'yup' || i === 'joi')) tags.add('validation:legacy');

  return [...tags];
}

function extractCallsFromLine(
  rawLine: string,
  maskedLine: string,
  callerId: string,
  fileNodeId: string,
  lineNum: number,
  pushSymbol: (
    name: string,
    kind: SymbolKind,
    signature: string,
    startLine: number,
    endLine: number,
    exported: boolean,
  ) => SymbolNode,
  edges: CodeEdge[],
): void {
  // Route registrations: app.get('/orders', handlerFn)
  const routeRegex =
    /([A-Za-z_$][A-Za-z0-9_$.]*)\.(get|post|put|patch|delete|route)\s*\(\s*['"]([^'"]+)['"](?:\s*,\s*([A-Za-z_$][A-Za-z0-9_$]*))?/gi;
  let routeMatch: RegExpExecArray | null;
  while ((routeMatch = routeRegex.exec(rawLine)) !== null) {
    const verb = routeMatch[2]?.toUpperCase();
    const routePath = routeMatch[3];
    const handlerName = routeMatch[4];
    if (!verb || !routePath) continue;
    const routeName = `${verb} ${routePath}`;
    pushSymbol(routeName, 'route', routeName, lineNum, lineNum, true);
    edges.push({
      sourceId: callerId || fileNodeId,
      targetId: `route::${routeName}`,
      edgeType: 'EXPOSES_ROUTE',
      weight: 1,
    });
    if (handlerName && !CONTROL_FLOW_KEYWORDS.has(handlerName)) {
      edges.push({
        sourceId: callerId || fileNodeId,
        targetId: handlerName,
        edgeType: 'CALLS',
        weight: 0.9,
      });
    }
  }

  // General function/method call expressions from maskedLine (avoiding string/comment noise)
  const callRegex = /\b((?:[A-Za-z_$][A-Za-z0-9_$]*\.)?[A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g;
  let callMatch: RegExpExecArray | null;
  while ((callMatch = callRegex.exec(maskedLine)) !== null) {
    const rawCallee = callMatch[1];
    if (!rawCallee) continue;
    const callee = rawCallee.startsWith('this.') ? rawCallee.slice(5) : rawCallee;
    const bareName = callee.split('.').pop() ?? callee;
    if (CONTROL_FLOW_KEYWORDS.has(callee) || CONTROL_FLOW_KEYWORDS.has(bareName)) continue;
    // Skip declaration headers themselves (`function foo(` / `class Foo`)
    const before = maskedLine.slice(0, callMatch.index).trimEnd();
    if (before.endsWith('function') || before.endsWith('function*') || before.endsWith('.')) continue;

    edges.push({
      sourceId: callerId || fileNodeId,
      targetId: callee,
      edgeType: 'CALLS',
      weight: 0.8,
    });
  }
}

function maskCommentsAndStrings(input: string): string {
  const out: string[] = [];
  let i = 0;
  let state: 'code' | 'line-comment' | 'block-comment' | 'single' | 'double' | 'template' = 'code';

  while (i < input.length) {
    const ch = input[i]!;
    const next = input[i + 1] ?? '';

    if (state === 'line-comment') {
      if (ch === '\n') {
        state = 'code';
        out.push('\n');
      } else {
        out.push(' ');
      }
      i += 1;
      continue;
    }

    if (state === 'block-comment') {
      if (ch === '*' && next === '/') {
        out.push('  ');
        state = 'code';
        i += 2;
      } else {
        out.push(ch === '\n' ? '\n' : ' ');
        i += 1;
      }
      continue;
    }

    if (state === 'single' || state === 'double' || state === 'template') {
      const quote = state === 'single' ? "'" : state === 'double' ? '"' : '`';
      if (ch === '\\' && i + 1 < input.length) {
        out.push(' ', next === '\n' ? '\n' : ' ');
        i += 2;
        continue;
      }
      if (ch === quote) {
        state = 'code';
      }
      out.push(ch === '\n' ? '\n' : ' ');
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      state = 'line-comment';
      out.push('  ');
      i += 2;
    } else if (ch === '/' && next === '*') {
      state = 'block-comment';
      out.push('  ');
      i += 2;
    } else if (ch === "'") {
      state = 'single';
      out.push(' ');
      i += 1;
    } else if (ch === '"') {
      state = 'double';
      out.push(' ');
      i += 1;
    } else if (ch === '`') {
      state = 'template';
      out.push(' ');
      i += 1;
    } else {
      out.push(ch);
      i += 1;
    }
  }

  return out.join('');
}

function countChar(text: string, target: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === target) count += 1;
  }
  return count;
}

function findBlockEndLine(maskedLines: string[], startIndex: number): number {
  let depth = 0;
  let opened = false;
  for (let idx = startIndex; idx < maskedLines.length; idx++) {
    const line = maskedLines[idx] ?? '';
    const opens = countChar(line, '{');
    const closes = countChar(line, '}');
    if (opens > 0) opened = true;
    depth += opens - closes;
    if (opened && depth <= 0) {
      return idx + 1;
    }
  }
  return startIndex + 1;
}

function resolveImportTarget(fromFile: string, specifier: string): string {
  if (!specifier.startsWith('.')) return specifier;
  const dir = pathPosix.dirname(fromFile);
  return pathPosix.normalize(pathPosix.join(dir, specifier)).replace(/\.(js|jsx|mjs)$/, '');
}

function inferRoleTag(filePath: string, content: string, symbols: SymbolNode[]): string {
  const lower = filePath.toLowerCase();
  if (lower.includes('.test.') || lower.includes('.spec.')) return 'test';
  if (symbols.some((s) => s.kind === 'route') || lower.includes('controller') || lower.includes('/http/')) {
    return 'controller';
  }
  if (symbols.some((s) => s.kind === 'component') || lower.endsWith('.tsx') || lower.endsWith('.jsx')) {
    return 'ui';
  }
  if (lower.includes('repository') || content.includes('drizzle-orm') || content.includes('better-sqlite3')) {
    return 'persistence';
  }
  if (lower.includes('use-case') || lower.includes('service')) return 'service';
  return 'module';
}

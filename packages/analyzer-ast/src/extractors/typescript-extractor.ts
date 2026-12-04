import { posix as pathPosix } from 'node:path';
import ts from 'typescript';
import type {
  ApiCallHint,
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

const HTTP_VERBS = new Set(['get', 'post', 'put', 'patch', 'delete', 'route', 'all']);
const HTTP_CLIENT_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);
const HTTP_CLIENT_OBJECT_RE = /(?:^|\.)(?:axios|daemonAxios|http|httpClient|api|apiClient|client|request)$/i;
const NON_ROUTE_RECEIVER_RE =
  /(?:^|\.)(?:map|cache|storage|localStorage|sessionStorage|settingsStorage|settings|store|searchParams|urlSearchParams|params|headers|cookies|formData|registry|env|config|opts|options)$|(?:Map|Cache|Storage|Store|Registry|Headers|Params)$/i;
const NEST_ROUTE_DECORATORS = new Map<string, string>([
  ['Get', 'GET'],
  ['Post', 'POST'],
  ['Put', 'PUT'],
  ['Patch', 'PATCH'],
  ['Delete', 'DELETE'],
  ['All', 'ALL'],
  ['RequestMapping', 'REQUEST'],
]);

interface ExtractionState {
  normalizedPath: string;
  fileNodeId: string;
  sourceFile: ts.SourceFile;
  symbols: SymbolNode[];
  seenSymbolIds: Set<string>;
  edges: CodeEdge[];
  edgeKeys: Set<string>;
  imports: string[];
  importBindings: ImportBinding[];
  reExports: Set<string>;
  fileTableHints: Set<string>;
  symbolTableHints: Map<string, Set<string>>;
  apiCallHints: ApiCallHint[];
}

export class TypeScriptLanguageExtractor implements ILanguageExtractor {
  readonly id = 'typescript-javascript';

  supportsFile(filePath: string): boolean {
    const lower = filePath.toLowerCase();
    if (lower.endsWith('.d.ts')) return false;
    return SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  }

  async extract(filePath: string, content: string): Promise<AstExtractionResult> {
    const normalizedPath = filePath.replace(/\\/g, '/');
    const sourceFile = ts.createSourceFile(
      normalizedPath,
      content,
      ts.ScriptTarget.Latest,
      true,
      resolveScriptKind(normalizedPath),
    );

    const state: ExtractionState = {
      normalizedPath,
      fileNodeId: `${normalizedPath}::__module__`,
      sourceFile,
      symbols: [],
      seenSymbolIds: new Set<string>(),
      edges: [],
      edgeKeys: new Set<string>(),
      imports: [],
      importBindings: [],
      reExports: new Set<string>(),
      fileTableHints: new Set<string>(),
      symbolTableHints: new Map<string, Set<string>>(),
      apiCallHints: [],
    };

    visitTopLevelStatements(sourceFile, state);

    const symbolTableHintsRecord: Record<string, string[]> = {};
    for (const [symId, hints] of state.symbolTableHints) {
      if (hints.size > 0) {
        symbolTableHintsRecord[symId] = [...hints];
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
      roleTag: inferRoleTag(normalizedPath, content, state.symbols),
      symbols: state.symbols,
      edges: state.edges,
      imports: state.imports,
      importBindings: state.importBindings,
      reExports: [...state.reExports],
      tableHints: [...state.fileTableHints],
      symbolTableHints: symbolTableHintsRecord,
      patternTags: detectTsPatternTags(normalizedPath, content, state.imports),
      apiCallHints: state.apiCallHints,
    };
  }
}

function resolveScriptKind(filePath: string): ts.ScriptKind {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (lower.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return ts.ScriptKind.JS;
  }
  return ts.ScriptKind.TS;
}

function getLineSpan(sf: ts.SourceFile, node: ts.Node): { startLine: number; endLine: number } {
  const start = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const end = sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
  return { startLine: start, endLine: Math.max(start, end) };
}

function pushSymbol(
  state: ExtractionState,
  name: string,
  kind: SymbolKind,
  signature: string,
  startLine: number,
  endLine: number,
  exported: boolean,
): SymbolNode {
  const id = `${state.normalizedPath}::${name}`;
  const sym: SymbolNode = {
    id,
    filePath: state.normalizedPath,
    name,
    kind,
    signature: signature.replace(/\s+/g, ' ').trim().slice(0, 240),
    startLine,
    endLine: Math.max(startLine, endLine),
    exported,
  };
  if (!state.seenSymbolIds.has(id)) {
    state.seenSymbolIds.add(id);
    state.symbols.push(sym);
  }
  return sym;
}

function pushEdge(state: ExtractionState, edge: CodeEdge): void {
  const key = `${edge.sourceId}::${edge.edgeType}::${edge.targetId}`;
  if (state.edgeKeys.has(key)) return;
  state.edgeKeys.add(key);
  state.edges.push(edge);
}

function addTableHint(state: ExtractionState, callerId: string, rawTable: string): void {
  const clean = rawTable.replace(/[`"[\]]/g, '').trim();
  if (!clean || clean.length <= 1 || /^(select|where|values|set|dual)$/i.test(clean)) return;
  state.fileTableHints.add(clean);
  if (callerId && callerId !== state.fileNodeId) {
    const list = state.symbolTableHints.get(callerId) ?? new Set<string>();
    list.add(clean);
    state.symbolTableHints.set(callerId, list);
  }
}

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  return Boolean(
    ts.getModifiers(node)?.some(
      (m) => m.kind === ts.SyntaxKind.ExportKeyword || m.kind === ts.SyntaxKind.DefaultKeyword,
    ),
  );
}

function visitTopLevelStatements(sf: ts.SourceFile, state: ExtractionState): void {
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      handleImportDeclaration(stmt, state);
      continue;
    }

    if (ts.isExportDeclaration(stmt)) {
      handleExportDeclaration(stmt, state);
      continue;
    }

    if (ts.isFunctionDeclaration(stmt)) {
      handleFunctionDeclaration(stmt, state);
      continue;
    }

    if (ts.isClassDeclaration(stmt)) {
      handleClassDeclaration(stmt, state);
      continue;
    }

    if (ts.isInterfaceDeclaration(stmt)) {
      const { startLine, endLine } = getLineSpan(sf, stmt);
      pushSymbol(
        state,
        stmt.name.text,
        'interface',
        `interface ${stmt.name.text}`,
        startLine,
        endLine,
        hasExportModifier(stmt),
      );
      continue;
    }

    if (ts.isTypeAliasDeclaration(stmt)) {
      const { startLine, endLine } = getLineSpan(sf, stmt);
      pushSymbol(
        state,
        stmt.name.text,
        'type',
        `type ${stmt.name.text}`,
        startLine,
        endLine,
        hasExportModifier(stmt),
      );
      continue;
    }

    if (ts.isEnumDeclaration(stmt)) {
      const { startLine, endLine } = getLineSpan(sf, stmt);
      pushSymbol(
        state,
        stmt.name.text,
        'type',
        `enum ${stmt.name.text}`,
        startLine,
        endLine,
        hasExportModifier(stmt),
      );
      continue;
    }

    if (ts.isVariableStatement(stmt)) {
      handleVariableStatement(stmt, state);
      continue;
    }

    scanBodyExpressions(stmt, state.fileNodeId, state);
  }
}

function handleImportDeclaration(stmt: ts.ImportDeclaration, state: ExtractionState): void {
  if (!ts.isStringLiteral(stmt.moduleSpecifier)) return;
  const specifier = stmt.moduleSpecifier.text;
  const clause = stmt.importClause;
  const isTypeOnly = Boolean(clause?.isTypeOnly);
  const importedNames: string[] = [];

  if (clause?.name) {
    importedNames.push(clause.name.text);
  }
  if (clause?.namedBindings) {
    if (ts.isNamespaceImport(clause.namedBindings)) {
      importedNames.push(`* as ${clause.namedBindings.name.text}`);
    } else if (ts.isNamedImports(clause.namedBindings)) {
      for (const el of clause.namedBindings.elements) {
        importedNames.push(el.name.text);
        if (el.propertyName) {
          importedNames.push(el.propertyName.text);
        }
      }
    }
  }

  state.imports.push(specifier);
  state.importBindings.push({ specifier, importedNames, isTypeOnly });
  pushEdge(state, {
    sourceId: state.fileNodeId,
    targetId: resolveImportTarget(state.normalizedPath, specifier),
    edgeType: 'IMPORTS',
    weight: 1,
  });
}

function handleExportDeclaration(stmt: ts.ExportDeclaration, state: ExtractionState): void {
  if (!stmt.moduleSpecifier || !ts.isStringLiteral(stmt.moduleSpecifier)) return;
  const specifier = stmt.moduleSpecifier.text;
  const importedNames: string[] = [];

  if (!stmt.exportClause) {
    state.reExports.add(specifier);
  } else if (ts.isNamespaceExport(stmt.exportClause)) {
    importedNames.push(`* as ${stmt.exportClause.name.text}`);
    state.reExports.add(specifier);
  } else if (ts.isNamedExports(stmt.exportClause)) {
    for (const el of stmt.exportClause.elements) {
      importedNames.push(el.name.text);
      if (el.propertyName) {
        importedNames.push(el.propertyName.text);
      }
    }
    state.reExports.add(specifier);
  }

  state.imports.push(specifier);
  state.importBindings.push({
    specifier,
    importedNames,
    isTypeOnly: stmt.isTypeOnly,
  });
  pushEdge(state, {
    sourceId: state.fileNodeId,
    targetId: resolveImportTarget(state.normalizedPath, specifier),
    edgeType: 'IMPORTS',
    weight: 1,
  });
}

function formatSignatureParams(params: ts.NodeArray<ts.ParameterDeclaration>, sf: ts.SourceFile): string {
  return params
    .map((p) => p.getText(sf).replace(/\s+/g, ' ').trim())
    .join(', ');
}

function handleFunctionDeclaration(stmt: ts.FunctionDeclaration, state: ExtractionState): void {
  const sf = state.sourceFile;
  const exported = hasExportModifier(stmt);
  const name = stmt.name?.text ?? (exported ? 'defaultExport' : '');
  if (!name) {
    if (stmt.body) scanBodyExpressions(stmt.body, state.fileNodeId, state);
    return;
  }

  const { startLine, endLine } = getLineSpan(sf, stmt);
  const paramsText = formatSignatureParams(stmt.parameters, sf);
  const retText = stmt.type ? `: ${stmt.type.getText(sf)}` : '';
  const isComponent = state.normalizedPath.endsWith('.tsx') && /^[A-Z]/.test(name);
  const sym = pushSymbol(
    state,
    name,
    isComponent ? 'component' : 'function',
    `function ${name}(${paramsText})${retText}`,
    startLine,
    endLine,
    exported,
  );

  if (stmt.body) {
    scanBodyExpressions(stmt.body, sym.id, state);
  }
}

function handleClassDeclaration(stmt: ts.ClassDeclaration, state: ExtractionState): void {
  const sf = state.sourceFile;
  const className = stmt.name?.text;
  if (!className) return;

  const exported = hasExportModifier(stmt);
  const { startLine, endLine } = getLineSpan(sf, stmt);
  const sym = pushSymbol(state, className, 'class', `class ${className}`, startLine, endLine, exported);

  if (stmt.heritageClauses) {
    for (const clause of stmt.heritageClauses) {
      if (clause.token !== ts.SyntaxKind.ImplementsKeyword) continue;
      for (const expr of clause.types) {
        const ifaceName = expr.expression.getText(sf).split('.').pop();
        if (ifaceName) {
          pushEdge(state, {
            sourceId: sym.id,
            targetId: ifaceName,
            edgeType: 'IMPLEMENTS',
            weight: 1,
          });
        }
      }
    }
  }

  const classPrefix = extractNestControllerPrefix(stmt, sf);
  const classGuards = extractNestSecurityGuards(stmt, sf);

  for (const member of stmt.members) {
    if (ts.isConstructorDeclaration(member)) {
      if (member.body) scanBodyExpressions(member.body, sym.id, state);
      continue;
    }

    if (ts.isMethodDeclaration(member)) {
      const methodRawName = member.name.getText(sf);
      if (!methodRawName || CONTROL_FLOW_KEYWORDS.has(methodRawName)) continue;

      const memberSpan = getLineSpan(sf, member);
      const isPrivate = Boolean(
        ts.getModifiers(member)?.some((m) => m.kind === ts.SyntaxKind.PrivateKeyword),
      );
      const fullMethodName = `${className}.${methodRawName}`;
      const paramsText = formatSignatureParams(member.parameters, sf);
      const retText = member.type ? `: ${member.type.getText(sf)}` : '';
      const memberGuards = [...classGuards, ...extractNestSecurityGuards(member, sf)];
      const guardSuffix = memberGuards.length > 0 ? ` [guards: ${memberGuards.join(', ')}]` : '';
      const methodSym = pushSymbol(
        state,
        fullMethodName,
        'method',
        `${fullMethodName}(${paramsText})${retText}${guardSuffix}`,
        memberSpan.startLine,
        memberSpan.endLine,
        exported && !isPrivate,
      );

      registerNestMethodRoutes(
        member,
        methodSym.id,
        classPrefix,
        memberGuards,
        memberSpan.startLine,
        state,
      );

      if (member.body) {
        scanBodyExpressions(member.body, methodSym.id, state);
      }
      continue;
    }

    if (ts.isPropertyDeclaration(member) && member.initializer) {
      scanBodyExpressions(member.initializer, sym.id, state);
    }
  }
}

function handleVariableStatement(stmt: ts.VariableStatement, state: ExtractionState): void {
  const sf = state.sourceFile;
  const exported = hasExportModifier(stmt);

  for (const decl of stmt.declarationList.declarations) {
    if (!ts.isIdentifier(decl.name)) {
      if (decl.initializer) scanBodyExpressions(decl.initializer, state.fileNodeId, state);
      continue;
    }

    const varName = decl.name.text;
    const init = decl.initializer;
    const { startLine, endLine } = getLineSpan(sf, stmt);

    if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
      const paramsText = formatSignatureParams(init.parameters, sf);
      const retText = init.type ? `: ${init.type.getText(sf)}` : '';
      const isComponent =
        (state.normalizedPath.endsWith('.tsx') || state.normalizedPath.endsWith('.jsx')) &&
        /^[A-Z]/.test(varName);
      const sym = pushSymbol(
        state,
        varName,
        isComponent ? 'component' : 'function',
        `const ${varName} = (${paramsText})${retText} => ...`,
        startLine,
        endLine,
        exported,
      );
      scanBodyExpressions(init.body, sym.id, state);
      continue;
    }

    if (init && isDrizzleTableCall(init, sf)) {
      const sym = pushSymbol(
        state,
        varName,
        'variable',
        `const ${varName} = ${init.expression.getText(sf)}(...)`,
        startLine,
        endLine,
        exported,
      );
      const tableLiteral = init.arguments[0];
      if (tableLiteral && ts.isStringLiteralLike(tableLiteral)) {
        addTableHint(state, sym.id, tableLiteral.text);
      }
      continue;
    }

    if (exported) {
      const sym = pushSymbol(
        state,
        varName,
        'variable',
        `export const ${varName}`,
        startLine,
        endLine,
        true,
      );
      if (init) scanBodyExpressions(init, sym.id, state);
    } else if (init) {
      scanBodyExpressions(init, state.fileNodeId, state);
    }
  }
}

function isDrizzleTableCall(node: ts.Expression, sf: ts.SourceFile): node is ts.CallExpression {
  if (!ts.isCallExpression(node)) return false;
  const exprText = node.expression.getText(sf);
  return exprText === 'sqliteTable' || exprText === 'pgTable' || exprText === 'mysqlTable';
}

function extractNestControllerPrefix(cls: ts.ClassDeclaration, sf: ts.SourceFile): string {
  const decorators = ts.canHaveDecorators(cls) ? ts.getDecorators(cls) : undefined;
  if (!decorators) return '';

  for (const dec of decorators) {
    if (!ts.isCallExpression(dec.expression)) continue;
    const decName = dec.expression.expression.getText(sf).split('.').pop();
    if (decName !== 'Controller') continue;
    const firstArg = dec.expression.arguments[0];
    if (firstArg && ts.isStringLiteralLike(firstArg)) {
      return firstArg.text;
    }
  }
  return '';
}

function extractNestSecurityGuards(node: ts.Node, sf: ts.SourceFile): string[] {
  const decorators = ts.canHaveDecorators(node) ? ts.getDecorators(node) : undefined;
  if (!decorators) return [];
  const guards: string[] = [];
  for (const dec of decorators) {
    const text = dec.getText(sf).trim();
    if (/@(?:UseGuards|Roles|Public|Permissions|Auth|Transactional)\b/.test(text)) {
      guards.push(text.replace(/\s+/g, ' ').slice(0, 60));
    }
  }
  return guards;
}

function registerNestMethodRoutes(
  method: ts.MethodDeclaration,
  methodSymbolId: string,
  classPrefix: string,
  guards: string[],
  startLine: number,
  state: ExtractionState,
): void {
  const sf = state.sourceFile;
  const decorators = ts.canHaveDecorators(method) ? ts.getDecorators(method) : undefined;
  if (!decorators) return;

  for (const dec of decorators) {
    if (!ts.isCallExpression(dec.expression)) continue;
    const decName = dec.expression.expression.getText(sf).split('.').pop() ?? '';
    if (decName === 'Cron' || decName === 'Interval') {
      const arg = dec.expression.arguments[0];
      const exprText = arg && ts.isStringLiteralLike(arg) ? arg.text : method.name.getText(sf);
      const cronName = `CRON ${exprText}`;
      pushSymbol(state, cronName, 'route', cronName, startLine, startLine, true);
      pushEdge(state, {
        sourceId: methodSymbolId,
        targetId: `route::${cronName}`,
        edgeType: 'EXPOSES_ROUTE',
        weight: 1,
      });
      continue;
    }
    if (decName === 'SubscribeMessage') {
      const arg = dec.expression.arguments[0];
      const evtText = arg && ts.isStringLiteralLike(arg) ? arg.text : method.name.getText(sf);
      const evtName = `EVENT ${evtText}`;
      pushSymbol(state, evtName, 'route', evtName, startLine, startLine, true);
      pushEdge(state, {
        sourceId: methodSymbolId,
        targetId: `route::${evtName}`,
        edgeType: 'EXPOSES_ROUTE',
        weight: 1,
      });
      continue;
    }

    const verb = NEST_ROUTE_DECORATORS.get(decName);
    if (!verb) continue;

    const firstArg = dec.expression.arguments[0];
    const subPaths = extractDecoratorPathStrings(firstArg);
    const effectivePaths = subPaths.length > 0 ? subPaths : [''];
    const guardText = guards.length > 0 ? ` [guards: ${guards.join(', ')}]` : '';

    for (const subPath of effectivePaths) {
      if (!subPath && !classPrefix) continue;
      const joined = joinRoutePaths(classPrefix, subPath);
      const routeName = `${verb} ${joined}`;
      pushSymbol(state, routeName, 'route', `${routeName}${guardText}`, startLine, startLine, true);
      pushEdge(state, {
        sourceId: methodSymbolId,
        targetId: `route::${routeName}`,
        edgeType: 'EXPOSES_ROUTE',
        weight: 1,
      });
    }
  }
}

function extractDecoratorPathStrings(arg: ts.Expression | undefined): string[] {
  if (!arg) return [];
  if (ts.isStringLiteralLike(arg)) return [arg.text];
  if (ts.isArrayLiteralExpression(arg)) {
    return arg.elements
      .filter((el): el is ts.StringLiteralLike => ts.isStringLiteralLike(el))
      .map((el) => el.text);
  }
  return [];
}

function scanBodyExpressions(root: ts.Node, callerId: string, state: ExtractionState): void {
  const sf = state.sourceFile;

  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) {
      extractSqlTableHintsFromLiteral(node.text, callerId, state);
    }

    if (ts.isTemplateExpression(node)) {
      const combinedText = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(' ');
      extractSqlTableHintsFromLiteral(combinedText, callerId, state);
    }

    if (ts.isCallExpression(node)) {
      handleCallExpression(node, callerId, sf, state);
    }

    // Do not cross into nested function declarations that already have their own top-level symbol
    ts.forEachChild(node, visit);
  };

  visit(root);
}

function extractSqlTableHintsFromLiteral(text: string, callerId: string, state: ExtractionState): void {
  const sqlRegex = /\b(?:FROM|INTO|UPDATE|JOIN)\s+(?:[`"\w]+\.)?[`"]?([a-zA-Z_][a-zA-Z0-9_]*)[`"]?/gi;
  let match: RegExpExecArray | null;
  while ((match = sqlRegex.exec(text)) !== null) {
    if (match[1]) addTableHint(state, callerId, match[1]);
  }
}

function handleCallExpression(
  node: ts.CallExpression,
  callerId: string,
  sf: ts.SourceFile,
  state: ExtractionState,
): void {
  const calleeText = node.expression.getText(sf).trim();
  const { startLine } = getLineSpan(sf, node);

  // Prisma access: prisma.<model>.<op>(...)
  const prismaMatch = /\bprisma\.([A-Za-z_][A-Za-z0-9_]*)\.[A-Za-z_]+$/.exec(calleeText);
  if (prismaMatch?.[1]) {
    addTableHint(state, callerId, prismaMatch[1]);
  }

  // Drizzle query builder: db.from(tableVar) / db.insert(tableVar) / db.update(tableVar)
  if (ts.isPropertyAccessExpression(node.expression)) {
    const propName = node.expression.name.text;
    if (
      (propName === 'from' || propName === 'insert' || propName === 'update' || propName === 'delete') &&
      node.arguments[0] &&
      ts.isIdentifier(node.arguments[0])
    ) {
      addTableHint(state, callerId, node.arguments[0].text);
    }

    // Express/Fastify/Hono routes vs HTTP Client calls (`axios.get`, `daemonAxios.post`, etc.)
    const lowerProp = propName.toLowerCase();
    const receiverText = node.expression.expression.getText(sf).trim();
    const isHttpClientCall =
      HTTP_CLIENT_METHODS.has(lowerProp) && HTTP_CLIENT_OBJECT_RE.test(receiverText);
    if (isHttpClientCall && node.arguments[0]) {
      const clientUrl = extractNormalizedClientUrl(node.arguments[0]);
      if (clientUrl) {
        state.apiCallHints.push({
          callerId: callerId || state.fileNodeId,
          method: lowerProp.toUpperCase(),
          urlPath: clientUrl,
        });
      }
    }

    if (
      HTTP_VERBS.has(lowerProp) &&
      lowerProp !== 'all' &&
      !isHttpClientCall &&
      !NON_ROUTE_RECEIVER_RE.test(receiverText)
    ) {
      if (lowerProp === 'route' && node.arguments[0] && ts.isObjectLiteralExpression(node.arguments[0])) {
        registerObjectRouteOption(node.arguments[0], callerId, startLine, sf, state);
      } else if (node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
        const routePath = node.arguments[0].text.trim();
        if (routePath.startsWith('/')) {
          const routeName = `${lowerProp.toUpperCase()} ${routePath}`;
          const middleArgs = node.arguments.slice(1, -1).map((a) => a.getText(sf).trim());
          const guardText =
            middleArgs.length > 0 ? ` [guards: ${middleArgs.slice(0, 3).join(', ')}]` : '';
          pushSymbol(state, routeName, 'route', `${routeName}${guardText}`, startLine, startLine, true);
          pushEdge(state, {
            sourceId: callerId || state.fileNodeId,
            targetId: `route::${routeName}`,
            edgeType: 'EXPOSES_ROUTE',
            weight: 1,
          });

          // Capture route handler callback references (`app.post('/orders', createOrder)`)
          for (let i = 1; i < node.arguments.length; i++) {
            const arg = node.arguments[i];
            if (arg && ts.isIdentifier(arg) && !CONTROL_FLOW_KEYWORDS.has(arg.text)) {
              pushEdge(state, {
                sourceId: callerId || state.fileNodeId,
                targetId: arg.text,
                edgeType: 'CALLS',
                weight: 0.9,
              });
            }
          }
        }
      }
    }
  }

  // Global `fetch(url, { method })` HTTP client detection
  if (calleeText === 'fetch' && node.arguments[0]) {
    const fetchUrl = extractNormalizedClientUrl(node.arguments[0]);
    if (fetchUrl) {
      const fetchMethod = extractFetchMethodOption(node.arguments[1], sf);
      state.apiCallHints.push({
        callerId: callerId || state.fileNodeId,
        method: fetchMethod,
        urlPath: fetchUrl,
      });
    }
  }

  // Record general CALLS edge
  const normalizedCallee = calleeText.startsWith('this.') ? calleeText.slice(5) : calleeText;
  const bareName = normalizedCallee.split('.').pop() ?? normalizedCallee;
  if (
    normalizedCallee &&
    !/\s/.test(normalizedCallee) &&
    !CONTROL_FLOW_KEYWORDS.has(normalizedCallee) &&
    !CONTROL_FLOW_KEYWORDS.has(bareName)
  ) {
    pushEdge(state, {
      sourceId: callerId || state.fileNodeId,
      targetId: normalizedCallee,
      edgeType: 'CALLS',
      weight: 0.8,
    });
  }
}

function registerObjectRouteOption(
  obj: ts.ObjectLiteralExpression,
  callerId: string,
  startLine: number,
  sf: ts.SourceFile,
  state: ExtractionState,
): void {
  let method = '';
  let url = '';
  let handlerName = '';

  for (const prop of obj.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const key = prop.name.getText(sf).replace(/['"]/g, '');
    if (key === 'method' && ts.isStringLiteralLike(prop.initializer)) {
      method = prop.initializer.text.toUpperCase();
    } else if ((key === 'url' || key === 'path') && ts.isStringLiteralLike(prop.initializer)) {
      url = prop.initializer.text;
    } else if (key === 'handler' && ts.isIdentifier(prop.initializer)) {
      handlerName = prop.initializer.text;
    }
  }

  if (!method || !url) return;
  const routeName = `${method} ${url}`;
  pushSymbol(state, routeName, 'route', routeName, startLine, startLine, true);
  pushEdge(state, {
    sourceId: callerId || state.fileNodeId,
    targetId: `route::${routeName}`,
    edgeType: 'EXPOSES_ROUTE',
    weight: 1,
  });
  if (handlerName && !CONTROL_FLOW_KEYWORDS.has(handlerName)) {
    pushEdge(state, {
      sourceId: callerId || state.fileNodeId,
      targetId: handlerName,
      edgeType: 'CALLS',
      weight: 0.9,
    });
  }
}

function joinRoutePaths(prefix: string, subPath: string): string {
  const cleanPrefix = prefix.trim();
  const cleanSub = subPath.trim();
  if (!cleanPrefix) return cleanSub.startsWith('/') ? cleanSub : `/${cleanSub}`;
  if (!cleanSub) return cleanPrefix.startsWith('/') ? cleanPrefix : `/${cleanPrefix}`;
  const joined = `${cleanPrefix}/${cleanSub}`.replace(/\/+/g, '/');
  return joined.startsWith('/') ? joined : `/${joined}`;
}

function extractNormalizedClientUrl(arg: ts.Expression): string | null {
  const raw = ts.isStringLiteralLike(arg)
    ? arg.text.trim()
    : ts.isTemplateExpression(arg)
      ? [arg.head.text, ...arg.templateSpans.map(() => '/:param')].join('')
      : '';

  if (!raw) return null;
  const withoutOrigin = raw.replace(/^https?:\/\/[^/]+/i, '');
  const withoutQuery = withoutOrigin.split('?')[0] ?? withoutOrigin;
  if (!withoutQuery.startsWith('/')) return null;
  return withoutQuery.replace(/\/+/g, '/');
}

function extractFetchMethodOption(arg: ts.Expression | undefined, sf: ts.SourceFile): string {
  if (!arg || !ts.isObjectLiteralExpression(arg)) return 'GET';
  for (const prop of arg.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const key = prop.name.getText(sf).replace(/['"`]/g, '').toLowerCase();
    if (key === 'method' && ts.isStringLiteralLike(prop.initializer)) {
      return prop.initializer.text.trim().toUpperCase() || 'GET';
    }
  }
  return 'GET';
}

function detectTsPatternTags(filePath: string, content: string, imports: string[]): string[] {
  const tags = new Set<string>();
  const lower = filePath.toLowerCase();
  if (lower.includes('.test.') || lower.includes('.spec.')) {
    return [];
  }

  if (imports.some((i) => i === 'axios' || i.includes('/axios'))) {
    tags.add('http:axios');
  } else if (/\bfetch\s*\(/.test(content)) {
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

function resolveImportTarget(fromFile: string, specifier: string): string {
  if (!specifier.startsWith('.')) return specifier;
  const dir = pathPosix.dirname(fromFile);
  return pathPosix.normalize(pathPosix.join(dir, specifier)).replace(/\.(js|jsx|mjs|cjs)$/, '');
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

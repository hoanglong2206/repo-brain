import type {
  ApiCallHint,
  AstExtractionResult,
  CodeEdge,
  ILanguageExtractor,
  ImportBinding,
  SymbolNode,
} from '@repo-brain/core-domain';

const JAVA_KEYWORDS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'return',
  'new',
  'super',
  'this',
  'throw',
  'assert',
  'synchronized',
]);

const DEP_SUFFIX_RE =
  /(Service|UseCase|Repository|Mapper|Manager|Gateway|Client|Handler|Helper|Facade|Validator|Adapter|Dao)$/;

export class JavaSpringLanguageExtractor implements ILanguageExtractor {
  readonly id = 'java-spring';

  supportsFile(filePath: string): boolean {
    return filePath.toLowerCase().endsWith('.java');
  }

  async extract(filePath: string, content: string): Promise<AstExtractionResult> {
    const normalizedPath = filePath.replace(/\\/g, '/');
    const maskedContent = maskJavaComments(content);
    const lines = maskedContent.split(/\r?\n/);

    const symbols: SymbolNode[] = [];
    const seenSymbolIds = new Set<string>();
    const edges: CodeEdge[] = [];
    const edgeKeys = new Set<string>();
    const imports: string[] = [];
    const importBindings: ImportBinding[] = [];
    const tableHints = new Set<string>();
    const symbolTableHints = new Map<string, Set<string>>();
    const fieldTypes = new Map<string, string>();
    const apiCallHints: ApiCallHint[] = [];
    const fileNodeId = `${normalizedPath}::__module__`;

    const pushEdge = (edge: CodeEdge): void => {
      const key = `${edge.sourceId}::${edge.edgeType}::${edge.targetId}`;
      if (edgeKeys.has(key)) return;
      edgeKeys.add(key);
      edges.push(edge);
    };

    const addHint = (scopeId: string | undefined, tbl: string): void => {
      const clean = tbl.replace(/[`"[\]]/g, '').trim();
      if (!clean || clean.length <= 2 || /^(select|where|values|set|dual)$/i.test(clean)) return;
      tableHints.add(clean);
      if (scopeId && scopeId !== fileNodeId) {
        const list = symbolTableHints.get(scopeId) ?? new Set<string>();
        list.add(clean);
        symbolTableHints.set(scopeId, list);
      }
    };

    let currentClassId: string | undefined;
    let currentScopeId: string | undefined;
    let classBraceDepth = 0;
    let methodBraceDepth: number | null = null;
    let braceDepth = 0;
    let seenClassDecl = false;
    let classRoutePrefixes: string[] = [];
    let classSecurityGuards: string[] = [];
    let isFeignClientClass = false;

    let annotationBuffer = '';
    let annotationParenDepth = 0;
    let pendingAnnotations: string[] = [];
    let declarationBuffer = '';
    let declarationStartLine = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]?.trim() ?? '';
      const lineNumber = i + 1;

      if (!line) {
        continue;
      }

      // 1. Package & imports (only before statements)
      const importMatch = /^import\s+(?:static\s+)?([\w.*]+);/.exec(line);
      if (importMatch?.[1]) {
        const spec = importMatch[1];
        imports.push(spec);
        const simple = spec.split('.').pop();
        if (simple && simple !== '*') {
          importBindings.push({ specifier: spec, importedNames: [simple] });
        }
        pushEdge({
          sourceId: fileNodeId,
          targetId: spec,
          edgeType: 'IMPORTS',
          weight: 1,
        });
        continue;
      }

      // 2. Collect SQL table hints anywhere in line (e.g. @Query or native query)
      const activeTargetScope = currentScopeId ?? currentClassId ?? fileNodeId;
      extractJavaSqlTableHints(line, (tbl) => addHint(activeTargetScope, tbl));

      // 3. Multi-line annotation buffering (`@RequestMapping(\n value = {"/v1/a", "/v1/b"}, \n method = ... \n)`)
      if (annotationBuffer || line.startsWith('@')) {
        annotationBuffer = annotationBuffer ? `${annotationBuffer} ${line}` : line;
        annotationParenDepth += countChar(line, '(') - countChar(line, ')');
        if (annotationParenDepth > 0) {
          continue;
        }
        pendingAnnotations.push(annotationBuffer);
        annotationBuffer = '';
        annotationParenDepth = 0;

        for (const anno of pendingAnnotations) {
          const tableAnnoMatch = /@Table\s*\([^)]*name\s*=\s*["']([^"']+)["']/.exec(anno);
          if (tableAnnoMatch?.[1]) addHint(currentClassId ?? fileNodeId, tableAnnoMatch[1]);
        }
        if (!seenClassDecl) {
          if (pendingAnnotations.some((a) => /^@FeignClient\b/.test(a.trim()))) {
            isFeignClientClass = true;
          }
          const reqMappings = extractJavaRouteAnnotations(pendingAnnotations);
          if (reqMappings.length > 0) {
            classRoutePrefixes = reqMappings.flatMap((m) => m.paths);
          }
        }
        continue;
      }

      const opens = countChar(line, '{');
      const closes = countChar(line, '}');
      const depthBefore = braceDepth;

      // 4. Buffer multi-line class or method declarations cleanly until `{` or `;`
      if (methodBraceDepth === null) {
        const isTypeOrMemberHeader =
          Boolean(declarationBuffer) ||
          /^(?:public|protected|private|abstract|final|static|default)\b/.test(line) ||
          /^class\b|^interface\b|^record\b|^enum\b/.test(line);

        if (isTypeOrMemberHeader && !line.endsWith(';') && !line.includes('=')) {
          if (!declarationBuffer) declarationStartLine = lineNumber;
          declarationBuffer = declarationBuffer ? `${declarationBuffer} ${line}` : line;
          if (!line.includes('{')) {
            continue;
          }
        }
      }

      const headerStatement = (declarationBuffer || line).replace(/\s+/g, ' ').trim();
      const stmtLine = declarationBuffer ? declarationStartLine : lineNumber;
      declarationBuffer = '';
      declarationStartLine = 0;

      // 5. Class / interface / record / enum declaration
      const typeMatch =
        /^(?:public\s+|protected\s+|private\s+)?(?:abstract\s+|final\s+)?(class|interface|record|enum)\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]*>)?(?:\s+extends\s+([^{]+?))?(?:\s+implements\s+([^{]+?))?\s*(?:\{|$)/.exec(
          headerStatement,
        );
      if (typeMatch?.[2]) {
        seenClassDecl = true;
        const typeKind = typeMatch[1];
        const isInterface = typeKind === 'interface';
        const className = typeMatch[2];
        const symId = `${normalizedPath}::${className}`;
        const sym: SymbolNode = {
          id: symId,
          filePath: normalizedPath,
          name: className,
          kind: isInterface ? 'interface' : typeKind === 'enum' ? 'type' : 'class',
          signature: headerStatement.replace(/\{$/, '').trim().slice(0, 240),
          startLine: stmtLine,
          endLine: stmtLine,
          exported: /\bpublic\b/.test(headerStatement),
        };
        if (!seenSymbolIds.has(symId)) {
          seenSymbolIds.add(symId);
          symbols.push(sym);
        }
        currentClassId = symId;
        currentScopeId = symId;
        classBraceDepth = depthBefore;
        methodBraceDepth = null;

        if (pendingAnnotations.some((a) => a.startsWith('@Entity'))) {
          addHint(symId, className);
        }
        classSecurityGuards = extractJavaSecurityGuards(pendingAnnotations);
        pendingAnnotations = [];

        const extendsClause = typeMatch[3];
        if (extendsClause) {
          const jpaMatch =
            /(?:JpaRepository|CrudRepository|PagingAndSortingRepository|ReactiveCrudRepository)\s*<\s*([A-Za-z_][A-Za-z0-9_]*)/.exec(
              extendsClause,
            );
          if (jpaMatch?.[1]) {
            addHint(symId, jpaMatch[1]);
          }
        }

        if (typeMatch[4]) {
          for (const iface of typeMatch[4].split(',')) {
            const trimmed = iface.trim().split(/[\s<]/)[0];
            if (trimmed) {
              pushEdge({
                sourceId: symId,
                targetId: trimmed,
                edgeType: 'IMPLEMENTS',
                weight: 1,
              });
            }
          }
        }

        braceDepth = Math.max(0, depthBefore + opens - closes);
        continue;
      }

      // 6. Field declarations (`private final OrderService orderService;`)
      if (methodBraceDepth === null) {
        const fieldMatch =
          /^(?:private|protected|public)\s+(?:final\s+|static\s+)*([A-Z][A-Za-z0-9_]*(?:<[^>]+>)?)\s+([a-z][A-Za-z0-9_]*)\s*(?:=|;)/.exec(
            line,
          );
        if (fieldMatch?.[1] && fieldMatch[2]) {
          const depType = fieldMatch[1].replace(/<.*>$/, '');
          fieldTypes.set(fieldMatch[2], depType);
          if (DEP_SUFFIX_RE.test(depType)) {
            pushEdge({
              sourceId: currentClassId ?? fileNodeId,
              targetId: depType,
              edgeType: 'CALLS',
              weight: 0.85,
            });
            importBindings.push({ specifier: depType, importedNames: [depType] });
          }
          pendingAnnotations = [];
          braceDepth = Math.max(0, depthBefore + opens - closes);
          continue;
        }
      }

      // 7. Constructor or Method declaration (supports multi-line headers & annotations)
      if (methodBraceDepth === null) {
        const methodOrCtorMatch =
          /^(?:(public|protected|private)\s+)?(?:(?:static|final|synchronized|default|abstract)\s+)*(?:<[^>]+>\s+)?(?:([\w<>[\],?.\s]+?)\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]*)\)\s*(?:throws\s+[^{;]+)?\s*(?:\{|;)/.exec(
            headerStatement,
          );
        const candidateName = methodOrCtorMatch?.[3];
        if (candidateName && !JAVA_KEYWORDS.has(candidateName) && !headerStatement.includes('=')) {
          const returnType = methodOrCtorMatch[2]?.trim() ?? 'constructor';
          const paramsRaw = methodOrCtorMatch[4] ?? '';
          const methodSymId = `${normalizedPath}::${candidateName}`;
          const methodGuards = Array.from(
            new Set([...classSecurityGuards, ...extractJavaSecurityGuards(pendingAnnotations)]),
          );
          const guardSuffix =
            methodGuards.length > 0 ? ` [guards: ${methodGuards.join(', ')}]` : '';
          const sym: SymbolNode = {
            id: methodSymId,
            filePath: normalizedPath,
            name: candidateName,
            kind: 'method',
            signature: `${candidateName}(${paramsRaw}): ${returnType}${guardSuffix}`.slice(0, 240),
            startLine: stmtLine,
            endLine: stmtLine,
            exported: methodOrCtorMatch[1] === 'public' || Boolean(methodOrCtorMatch[1] === undefined && currentClassId),
          };
          if (!seenSymbolIds.has(methodSymId)) {
            seenSymbolIds.add(methodSymId);
            symbols.push(sym);
          }
          currentScopeId = methodSymId;
          if (opens > closes) {
            methodBraceDepth = depthBefore;
          }

          // Capture constructor/method DI or entity parameters
          for (const param of splitTopLevelCommas(paramsRaw)) {
            const pMatch = /\b([A-Z][A-Za-z0-9_]*)\s+([a-z][A-Za-z0-9_]*)$/.exec(
              param.replace(/@[A-Za-z0-9_]+(?:\([^)]*\))?\s*/g, '').trim(),
            );
            if (pMatch?.[1] && pMatch[2]) {
              fieldTypes.set(pMatch[2], pMatch[1]);
            }
          }

          // Emit Spring routes (or Feign client outbound HTTP hints) & Background/Event entrypoints
          const methodRoutes = extractJavaRouteAnnotations(pendingAnnotations);
          const prefixes = classRoutePrefixes.length > 0 ? classRoutePrefixes : [''];
          for (const routeDef of methodRoutes) {
            for (const prefix of prefixes) {
              for (const subPath of routeDef.paths) {
                if (!subPath && !prefix) continue;
                const combined = joinRoutePaths(prefix, subPath);
                if (isFeignClientClass) {
                  apiCallHints.push({
                    callerId: methodSymId,
                    method: routeDef.verb === 'REQUEST' ? 'GET' : routeDef.verb,
                    urlPath: combined,
                  });
                  continue;
                }
                const routeName = `${routeDef.verb} ${combined}`;
                const routeId = `${normalizedPath}::${routeName}`;
                if (!seenSymbolIds.has(routeId)) {
                  seenSymbolIds.add(routeId);
                  symbols.push({
                    id: routeId,
                    filePath: normalizedPath,
                    name: routeName,
                    kind: 'route',
                    signature: `${routeName}${guardSuffix}`.slice(0, 240),
                    startLine: stmtLine,
                    endLine: stmtLine,
                    exported: true,
                  });
                }
                pushEdge({
                  sourceId: methodSymId,
                  targetId: `route::${routeName}`,
                  edgeType: 'EXPOSES_ROUTE',
                  weight: 1,
                });
              }
            }
          }

          if (!isFeignClientClass) {
            for (const bgEntry of extractJavaBackgroundEntrypoints(
              pendingAnnotations,
              candidateName,
            )) {
              const entryId = `${normalizedPath}::${bgEntry}`;
              if (!seenSymbolIds.has(entryId)) {
                seenSymbolIds.add(entryId);
                symbols.push({
                  id: entryId,
                  filePath: normalizedPath,
                  name: bgEntry,
                  kind: 'route',
                  signature: `${bgEntry}${guardSuffix}`.slice(0, 240),
                  startLine: stmtLine,
                  endLine: stmtLine,
                  exported: true,
                });
              }
              pushEdge({
                sourceId: methodSymId,
                targetId: `route::${bgEntry}`,
                edgeType: 'EXPOSES_ROUTE',
                weight: 1,
              });
            }
          }

          pendingAnnotations = [];
          braceDepth = Math.max(0, depthBefore + opens - closes);
          if (methodBraceDepth !== null && braceDepth <= methodBraceDepth) {
            methodBraceDepth = null;
            currentScopeId = currentClassId;
          }
          continue;
        }
      }

      pendingAnnotations = [];

      // 8. Extract calls inside method bodies: injected dep (`orderService.create(...)`) + internal (`this.helper()` / `helper()`)
      const callRegex = /\b(?:([A-Za-z_][A-Za-z0-9_]*)\.)?([a-z][A-Za-z0-9_]*)\s*\(/g;
      let callMatch: RegExpExecArray | null;
      while ((callMatch = callRegex.exec(line)) !== null) {
        const receiver = callMatch[1];
        const methodName = callMatch[2];
        if (!methodName || JAVA_KEYWORDS.has(methodName)) continue;

        if (!receiver || receiver === 'this') {
          pushEdge({
            sourceId: currentScopeId ?? currentClassId ?? fileNodeId,
            targetId: methodName,
            edgeType: 'CALLS',
            weight: 0.8,
          });
          continue;
        }

        const targetType = fieldTypes.get(receiver);
        if (targetType) {
          pushEdge({
            sourceId: currentScopeId ?? currentClassId ?? fileNodeId,
            targetId: methodName,
            edgeType: 'CALLS',
            weight: 0.9,
          });
          importBindings.push({
            specifier: targetType,
            importedNames: [methodName, targetType],
          });
          if (targetType.endsWith('Repository') || targetType.endsWith('Mapper') || targetType.endsWith('Dao')) {
            const entityHint = targetType.replace(/(Repository|Mapper|Dao)$/, '');
            if (entityHint) addHint(currentScopeId ?? currentClassId, entityHint);
          }
        }
      }

      braceDepth = Math.max(0, depthBefore + opens - closes);
      if (methodBraceDepth !== null && braceDepth <= methodBraceDepth) {
        methodBraceDepth = null;
        currentScopeId = currentClassId;
      }
      if (currentClassId && braceDepth <= classBraceDepth && closes > 0) {
        currentClassId = undefined;
        currentScopeId = undefined;
      }
    }

    const patternTags: string[] = [];
    if (imports.some((i) => i.includes('persistence') || i.includes('springframework.data'))) {
      patternTags.push('db:orm');
    }

    const symbolTableHintsRecord: Record<string, string[]> = {};
    for (const [symId, hints] of symbolTableHints) {
      if (hints.size > 0) symbolTableHintsRecord[symId] = [...hints];
    }

    const roleTag = inferJavaRoleTag(normalizedPath, content, symbols);
    return {
      language: 'java',
      roleTag,
      symbols,
      edges,
      imports,
      importBindings,
      tableHints: [...tableHints],
      symbolTableHints: symbolTableHintsRecord,
      patternTags,
      apiCallHints,
    };
  }
}

function extractJavaBackgroundEntrypoints(annotations: string[], methodName: string): string[] {
  const entries: string[] = [];
  for (const anno of annotations) {
    const trimmed = anno.trim();
    if (/^@Scheduled\b/.test(trimmed)) {
      entries.push(`CRON ${methodName}`);
      continue;
    }
    const mqMatch =
      /^@(KafkaListener|RabbitListener|JmsListener)\s*\(([^)]*)\)/.exec(trimmed);
    if (mqMatch?.[2]) {
      const targetMatch =
        /(?:topics|queues|destination|value)\s*=\s*(?:\{\s*)?["']([^"']+)["']/.exec(mqMatch[2]) ??
        /["']([^"']+)["']/.exec(mqMatch[2]);
      const channel = targetMatch?.[1] ?? methodName;
      entries.push(`EVENT ${channel}`);
      continue;
    }
    if (/^@EventListener\b/.test(trimmed)) {
      entries.push(`EVENT ${methodName}`);
    }
  }
  return entries;
}

interface ParsedJavaRoute {
  verb: string;
  paths: string[];
}

function extractJavaSecurityGuards(annotations: string[]): string[] {
  const guards: string[] = [];
  for (const anno of annotations) {
    if (/^@(PreAuthorize|PostAuthorize|Secured|RolesAllowed|Transactional)\b/.test(anno)) {
      guards.push(anno.replace(/\s+/g, ' ').slice(0, 72));
    }
  }
  return guards;
}

function extractJavaRouteAnnotations(annotations: string[]): ParsedJavaRoute[] {
  const routes: ParsedJavaRoute[] = [];
  for (const anno of annotations) {
    const match =
      /^@(GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping|RequestMapping)\b(?:\s*\(([\s\S]*)\))?/.exec(
        anno.trim(),
      );
    if (!match?.[1]) continue;

    const rawKind = match[1].replace('Mapping', '').toUpperCase();
    const argsText = (match[2] ?? '').trim();
    let verb = rawKind === 'REQUEST' ? 'REQUEST' : rawKind;
    if (verb === 'REQUEST') {
      const methodMatch = /RequestMethod\.(GET|POST|PUT|DELETE|PATCH)/.exec(argsText);
      if (methodMatch?.[1]) {
        verb = methodMatch[1];
      }
    }

    const paths = extractJavaAnnotationStrings(argsText);
    routes.push({
      verb,
      paths: paths.length > 0 ? paths : [''],
    });
  }
  return routes;
}

function extractJavaAnnotationStrings(argsText: string): string[] {
  if (!argsText) return [];
  const pathClause = /(?:value|path)\s*=\s*(\{[^}]*\}|["'][^"']*["'])/.exec(argsText);
  const searchSource = pathClause?.[1] ?? argsText.split(',')[0] ?? '';
  const values: string[] = [];
  const strRe = /["']([^"']*)["']/g;
  let m: RegExpExecArray | null;
  while ((m = strRe.exec(searchSource)) !== null) {
    if (m[1] !== undefined) values.push(m[1]);
  }
  return values;
}

function extractJavaSqlTableHints(line: string, onTable: (table: string) => void): void {
  const sqlRefRegex = /\b(?:FROM|INTO|UPDATE|JOIN)\s+(?:[a-zA-Z_][a-zA-Z0-9_]*\.)?([a-zA-Z_][a-zA-Z0-9_]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = sqlRefRegex.exec(line)) !== null) {
    if (m[1]) onTable(m[1]);
  }
}

function maskJavaComments(input: string): string {
  return input
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\r\n]*/g, '');
}

function countChar(text: string, target: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === target) count += 1;
  }
  return count;
}

function splitTopLevelCommas(input: string): string[] {
  const out: string[] = [];
  let angleDepth = 0;
  let parenDepth = 0;
  let current = '';
  for (const ch of input) {
    if (ch === '<') angleDepth += 1;
    else if (ch === '>' && angleDepth > 0) angleDepth -= 1;
    else if (ch === '(') parenDepth += 1;
    else if (ch === ')' && parenDepth > 0) parenDepth -= 1;

    if (ch === ',' && angleDepth === 0 && parenDepth === 0) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) out.push(current);
  return out;
}

function joinRoutePaths(prefix: string, subPath: string): string {
  const cleanPrefix = prefix.trim();
  const cleanSub = subPath.trim();
  if (!cleanPrefix) return cleanSub ? (cleanSub.startsWith('/') ? cleanSub : `/${cleanSub}`) : '/';
  if (!cleanSub) return cleanPrefix.startsWith('/') ? cleanPrefix : `/${cleanPrefix}`;
  const joined = `${cleanPrefix}/${cleanSub}`.replace(/\/+/g, '/');
  return joined.startsWith('/') ? joined : `/${joined}`;
}

function inferJavaRoleTag(filePath: string, content: string, symbols: SymbolNode[]): string {
  const lower = filePath.toLowerCase();
  if (lower.includes('test.java') || lower.includes('/test/')) return 'test';
  if (
    content.includes('@RestController') ||
    content.includes('@Controller') ||
    symbols.some((s) => s.kind === 'route') ||
    lower.includes('controller')
  ) {
    return 'controller';
  }
  if (
    lower.includes('/constant/') ||
    lower.includes('/constants/') ||
    lower.includes('/enum/') ||
    (symbols.length > 0 && symbols.every((s) => s.kind === 'type'))
  ) {
    return 'constant';
  }
  if (
    lower.includes('/dto/') ||
    lower.includes('/request/') ||
    lower.includes('/response/') ||
    lower.includes('/vo/') ||
    lower.includes('/payload/')
  ) {
    return 'dto';
  }
  if (
    lower.includes('/config/') ||
    lower.includes('/configuration/') ||
    content.includes('@Configuration')
  ) {
    return 'config';
  }
  if (
    content.includes('@Repository') ||
    content.includes('@Entity') ||
    lower.includes('repository') ||
    lower.includes('/entity/') ||
    lower.includes('/dao/')
  ) {
    return 'persistence';
  }
  if (
    content.includes('@Service') ||
    lower.includes('service') ||
    lower.includes('usecase') ||
    lower.includes('/application/')
  ) {
    return 'service';
  }
  return 'module';
}

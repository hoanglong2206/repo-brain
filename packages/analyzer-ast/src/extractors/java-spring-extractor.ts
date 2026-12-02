import type {
  AstExtractionResult,
  CodeEdge,
  ILanguageExtractor,
  ImportBinding,
  SymbolNode,
} from '@repo-brain/core-domain';

const JAVA_KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'super', 'this']);

export class JavaSpringLanguageExtractor implements ILanguageExtractor {
  readonly id = 'java-spring';

  supportsFile(filePath: string): boolean {
    return filePath.toLowerCase().endsWith('.java');
  }

  async extract(filePath: string, content: string): Promise<AstExtractionResult> {
    const normalizedPath = filePath.replace(/\\/g, '/');
    const lines = content.split(/\r?\n/);
    const symbols: SymbolNode[] = [];
    const edges: CodeEdge[] = [];
    const imports: string[] = [];
    const importBindings: ImportBinding[] = [];
    const tableHints = new Set<string>();
    const fieldTypes = new Map<string, string>();
    const fileNodeId = `${normalizedPath}::__module__`;

    let currentClassId: string | undefined;
    let currentScopeId: string | undefined;
    let classRoutePrefix = '';
    let seenClassDecl = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]?.trim() ?? '';
      const lineNumber = i + 1;

      const importMatch = /^import\s+(?:static\s+)?([\w.*]+);/.exec(line);
      if (importMatch?.[1]) {
        const spec = importMatch[1];
        imports.push(spec);
        const simple = spec.split('.').pop();
        if (simple && simple !== '*') {
          importBindings.push({ specifier: spec, importedNames: [simple] });
        }
        edges.push({
          sourceId: fileNodeId,
          targetId: spec,
          edgeType: 'IMPORTS',
          weight: 1,
        });
        continue;
      }

      const tableAnnoMatch = /@Table\s*\(\s*name\s*=\s*["']([^"']+)["']/.exec(line);
      if (tableAnnoMatch?.[1]) {
        tableHints.add(tableAnnoMatch[1]);
      }

      // Extract SQL table hints from @Query / native SQL strings
      const sqlRefRegex = /\b(?:FROM|INTO|UPDATE|JOIN)\s+([a-zA-Z_][a-zA-Z0-9_]*)/gi;
      let sqlRefMatch: RegExpExecArray | null;
      while ((sqlRefMatch = sqlRefRegex.exec(line)) !== null) {
        const tbl = sqlRefMatch[1];
        if (tbl && tbl.length > 2 && !/^(select|where|values|set|dual)$/i.test(tbl)) {
          tableHints.add(tbl);
        }
      }

      // Capture class-level @RequestMapping("/v1/...") before class declaration
      if (!seenClassDecl) {
        const classReqMap =
          /^@RequestMapping\s*\(\s*(?:(?:value|path)\s*=\s*)?["']([^"']+)["']/.exec(line);
        if (classReqMap?.[1]) {
          classRoutePrefix = classReqMap[1];
          continue;
        }
      }

      const typeMatch =
        /^(public\s+)?(abstract\s+)?(class|interface|record|enum)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+extends\s+([^{]+?))?(?:\s+implements\s+([^{]+?))?\s*(?:\{|$)/.exec(
          line,
        );
      if (typeMatch?.[4]) {
        seenClassDecl = true;
        const typeKind = typeMatch[3];
        const isInterface = typeKind === 'interface';
        const className = typeMatch[4];
        const sym: SymbolNode = {
          id: `${normalizedPath}::${className}`,
          filePath: normalizedPath,
          name: className,
          kind: isInterface ? 'interface' : typeKind === 'enum' ? 'type' : 'class',
          signature: line.replace(/\{$/, '').trim(),
          startLine: lineNumber,
          endLine: lineNumber,
          exported: Boolean(typeMatch[1]),
        };
        symbols.push(sym);
        currentClassId = sym.id;
        currentScopeId = sym.id;

        if (content.includes('@Entity')) {
          tableHints.add(className);
        }

        // Extract Spring Data repository entity hints: `extends JpaRepository<Order, Long>`
        const extendsClause = typeMatch[5];
        if (extendsClause) {
          const jpaMatch =
            /(?:JpaRepository|CrudRepository|PagingAndSortingRepository|ReactiveCrudRepository)\s*<\s*([A-Za-z_][A-Za-z0-9_]*)/.exec(
              extendsClause,
            );
          if (jpaMatch?.[1]) {
            tableHints.add(jpaMatch[1]);
          }
        }

        if (typeMatch[6]) {
          for (const iface of typeMatch[6].split(',')) {
            const trimmed = iface.trim().split(/[\s<]/)[0];
            if (trimmed) {
              edges.push({
                sourceId: sym.id,
                targetId: trimmed,
                edgeType: 'IMPLEMENTS',
                weight: 1,
              });
            }
          }
        }
        continue;
      }

      // Spring DI field declarations: `private final OrderService orderService;` or `private OrderRepository repo;`
      const fieldMatch =
        /^(?:private|protected|public)\s+(?:final\s+)?([A-Z][A-Za-z0-9_]*)(?:<[^>]+>)?\s+([a-z][A-Za-z0-9_]*)\s*(?:=|;)/.exec(
          line,
        );
      if (fieldMatch?.[1] && fieldMatch[2]) {
        const depType = fieldMatch[1];
        fieldTypes.set(fieldMatch[2], depType);
        if (
          /(Service|UseCase|Repository|Mapper|Manager|Gateway|Client|Handler|Helper|Facade)$/.test(
            depType,
          )
        ) {
          edges.push({
            sourceId: currentClassId ?? fileNodeId,
            targetId: depType,
            edgeType: 'CALLS',
            weight: 0.85,
          });
          importBindings.push({
            specifier: depType,
            importedNames: [depType],
          });
        }
        continue;
      }

      const routeAnnoMatch =
        /^@(GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping|RequestMapping)\s*(?:\(\s*(?:(?:value|path)\s*=\s*)?(?:["']([^"']*)["'])?[^)]*\))?/.exec(
          line,
        );
      if (routeAnnoMatch?.[1]) {
        const rawMethod = routeAnnoMatch[1].replace('Mapping', '').toUpperCase();
        const methodVerb = rawMethod === 'REQUEST' ? 'REQUEST' : rawMethod;
        const subPath = routeAnnoMatch[2] ?? '';
        if (subPath || classRoutePrefix) {
          const combined = joinRoutePaths(classRoutePrefix, subPath);
          const routeName = `${methodVerb} ${combined}`;
          symbols.push({
            id: `${normalizedPath}::${routeName}`,
            filePath: normalizedPath,
            name: routeName,
            kind: 'route',
            signature: line,
            startLine: lineNumber,
            endLine: lineNumber,
            exported: true,
          });
          edges.push({
            sourceId: currentClassId ?? fileNodeId,
            targetId: `route::${routeName}`,
            edgeType: 'EXPOSES_ROUTE',
            weight: 1,
          });
          continue;
        }
      }

      const methodMatch =
        /^(public|protected|private)\s+(?:static\s+)?([\w<>[\],\s]+?)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]*)\)/.exec(
          line,
        );
      if (methodMatch?.[3] && !JAVA_KEYWORDS.has(methodMatch[3])) {
        const methodName = methodMatch[3];
        const sym: SymbolNode = {
          id: `${normalizedPath}::${methodName}`,
          filePath: normalizedPath,
          name: methodName,
          kind: 'method',
          signature: `${methodName}(${methodMatch[4] ?? ''}): ${methodMatch[2]?.trim() ?? 'void'}`,
          startLine: lineNumber,
          endLine: lineNumber,
          exported: methodMatch[1] === 'public',
        };
        symbols.push(sym);
        currentScopeId = sym.id;

        // Capture constructor DI params (`public OrderController(OrderService orderService)`)
        for (const param of (methodMatch[4] ?? '').split(',')) {
          const pMatch = /\b([A-Z][A-Za-z0-9_]*)\s+([a-z][A-Za-z0-9_]*)$/.exec(param.trim());
          if (pMatch?.[1] && pMatch[2]) {
            fieldTypes.set(pMatch[2], pMatch[1]);
          }
        }
        continue;
      }

      // Extract calls to injected dependencies (`orderService.createOrder(...)`)
      const callRegex = /\b([a-z][A-Za-z0-9_]*)\.([a-z][A-Za-z0-9_]*)\s*\(/g;
      let callMatch: RegExpExecArray | null;
      while ((callMatch = callRegex.exec(line)) !== null) {
        const receiver = callMatch[1];
        const methodName = callMatch[2];
        if (!receiver || !methodName || JAVA_KEYWORDS.has(methodName)) continue;
        const targetType = fieldTypes.get(receiver);
        if (targetType) {
          edges.push({
            sourceId: currentScopeId ?? currentClassId ?? fileNodeId,
            targetId: methodName,
            edgeType: 'CALLS',
            weight: 0.9,
          });
          importBindings.push({
            specifier: targetType,
            importedNames: [methodName, targetType],
          });
          if (targetType.endsWith('Repository') || targetType.endsWith('Mapper')) {
            const entityHint = targetType.replace(/(Repository|Mapper)$/, '');
            if (entityHint) tableHints.add(entityHint);
          }
        }
      }
    }

    const patternTags: string[] = [];
    if (imports.some((i) => i.includes('persistence') || i.includes('springframework.data'))) {
      patternTags.push('db:orm');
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
      patternTags,
    };
  }
}

function joinRoutePaths(prefix: string, subPath: string): string {
  const cleanPrefix = prefix.trim();
  const cleanSub = subPath.trim();
  if (!cleanPrefix) return cleanSub || '/';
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
    symbols.every((s) => s.kind === 'type')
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

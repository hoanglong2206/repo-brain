import type {
  AstExtractionResult,
  CodeEdge,
  ILanguageExtractor,
  SymbolNode,
} from '@repo-brain/core-domain';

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
    const fileNodeId = `${normalizedPath}::__module__`;

    let currentClassId: string | undefined;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]?.trim() ?? '';
      const lineNumber = i + 1;

      const importMatch = /^import\s+([\w.]+);/.exec(line);
      if (importMatch?.[1]) {
        imports.push(importMatch[1]);
        edges.push({
          sourceId: fileNodeId,
          targetId: importMatch[1],
          edgeType: 'IMPORTS',
          weight: 1,
        });
        continue;
      }

      const typeMatch =
        /^(public\s+)?(abstract\s+)?(class|interface|record)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+implements\s+([^{]+))?/.exec(
          line,
        );
      if (typeMatch?.[4]) {
        const isInterface = typeMatch[3] === 'interface';
        const className = typeMatch[4];
        const sym: SymbolNode = {
          id: `${normalizedPath}::${className}`,
          filePath: normalizedPath,
          name: className,
          kind: isInterface ? 'interface' : 'class',
          signature: line.replace(/\{$/, '').trim(),
          startLine: lineNumber,
          endLine: lineNumber,
          exported: Boolean(typeMatch[1]),
        };
        symbols.push(sym);
        currentClassId = sym.id;

        if (typeMatch[5]) {
          for (const iface of typeMatch[5].split(',')) {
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

      const routeAnnoMatch =
        /^@(GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping|RequestMapping)\s*\(\s*(?:value\s*=\s*)?["']([^"']+)["']/.exec(
          line,
        );
      if (routeAnnoMatch?.[1] && routeAnnoMatch[2]) {
        const methodVerb = routeAnnoMatch[1].replace('Mapping', '').toUpperCase();
        const routePath = routeAnnoMatch[2];
        const routeName = `${methodVerb} ${routePath}`;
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

      const methodMatch =
        /^(public|protected|private)\s+(?:static\s+)?([\w<>[\],\s]+?)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]*)\)/.exec(
          line,
        );
      if (methodMatch?.[3] && methodMatch[3] !== 'if' && methodMatch[3] !== 'for') {
        const methodName = methodMatch[3];
        symbols.push({
          id: `${normalizedPath}::${methodName}`,
          filePath: normalizedPath,
          name: methodName,
          kind: 'method',
          signature: `${methodName}(${methodMatch[4] ?? ''}): ${methodMatch[2]?.trim() ?? 'void'}`,
          startLine: lineNumber,
          endLine: lineNumber,
          exported: methodMatch[1] === 'public',
        });
      }
    }

    const roleTag = inferJavaRoleTag(normalizedPath, content);
    return {
      language: 'java',
      roleTag,
      symbols,
      edges,
      imports,
    };
  }
}

function inferJavaRoleTag(filePath: string, content: string): string {
  if (content.includes('@RestController') || content.includes('@Controller')) return 'controller';
  if (content.includes('@Service')) return 'service';
  if (content.includes('@Repository') || content.includes('@Entity')) return 'persistence';
  if (filePath.includes('Test.java')) return 'test';
  return 'module';
}

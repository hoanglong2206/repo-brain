import type { DbColumn, DbEntity, DbRelation, IDbExtractor } from '@repo-brain/core-domain';

export class DbSchemaExtractor implements IDbExtractor {
  supportsFile(filePath: string): boolean {
    const lower = filePath.toLowerCase();
    return (
      lower.endsWith('.prisma') ||
      lower.endsWith('.sql') ||
      lower.endsWith('.ts') ||
      lower.endsWith('.mts') ||
      lower.endsWith('.js') ||
      lower.endsWith('.java')
    );
  }

  async extract(filePath: string, content: string): Promise<DbEntity[]> {
    const lower = filePath.toLowerCase();
    if (lower.endsWith('.prisma')) {
      return parsePrismaSchema(filePath, content);
    }
    if (lower.endsWith('.sql')) {
      return parseSqlSchema(filePath, content);
    }
    if (lower.endsWith('.ts') || lower.endsWith('.mts') || lower.endsWith('.js')) {
      if (!/\b(sqliteTable|pgTable|mysqlTable)\s*\(/.test(content)) return [];
      return parseDrizzleSchema(filePath, content);
    }
    if (lower.endsWith('.java')) {
      if (!/@Entity\b/.test(content)) return [];
      return parseJavaJpaEntity(filePath, content);
    }
    return [];
  }
}

export function parseDrizzleSchema(filePath: string, content: string): DbEntity[] {
  const normalizedPath = filePath.replace(/\\/g, '/');
  const tableRegex =
    /(?:export\s+)?const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(sqliteTable|pgTable|mysqlTable)\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*\{([\s\S]*?)\}\s*(?:,|\))/g;

  const varToTable = new Map<string, string>();
  const rawTables: Array<{ varName: string; dialect: string; tableName: string; body: string }> =
    [];

  let match: RegExpExecArray | null;
  while ((match = tableRegex.exec(content)) !== null) {
    const varName = match[1];
    const dialect = match[2];
    const tableName = match[3];
    const body = match[4] ?? '';
    if (!varName || !dialect || !tableName) continue;
    varToTable.set(varName, tableName);
    rawTables.push({ varName, dialect, tableName, body });
  }

  const entities: DbEntity[] = [];
  for (const table of rawTables) {
    const columns: DbColumn[] = [];
    const relations: DbRelation[] = [];
    const schemaName =
      table.dialect === 'pgTable'
        ? 'postgres'
        : table.dialect === 'mysqlTable'
          ? 'mysql'
          : 'sqlite';

    for (const part of splitTopLevelCommas(table.body)) {
      const entry = part.trim();
      if (!entry || entry.startsWith('//') || entry.startsWith('/*')) continue;

      const fieldMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([\s\S]+)$/.exec(entry);
      if (!fieldMatch?.[1] || !fieldMatch[2]) continue;

      const colName = fieldMatch[1];
      const expr = fieldMatch[2];
      const typeMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(expr);
      const colType = typeMatch?.[1] ?? 'unknown';
      const isPrimaryKey = /\.primaryKey\s*\(/.test(expr);
      const isNotNull = /\.notNull\s*\(/.test(expr) || isPrimaryKey;

      columns.push({
        name: colName,
        type: colType,
        nullable: !isNotNull,
        isPrimaryKey,
      });

      const refMatch = /\.references\s*\(\s*\(\)\s*=>\s*([A-Za-z_][A-Za-z0-9_]*)\./.exec(expr);
      if (refMatch?.[1]) {
        const targetVar = refMatch[1];
        relations.push({
          field: colName,
          targetTable: varToTable.get(targetVar) ?? targetVar,
          kind: 'many-to-one',
        });
      }
    }

    entities.push({
      tableName: table.tableName,
      schemaName,
      columns,
      relations,
      mappedSymbolId: `${normalizedPath}::${table.varName}`,
    });
  }

  return entities;
}

export function parseJavaJpaEntity(filePath: string, content: string): DbEntity[] {
  const normalizedPath = filePath.replace(/\\/g, '/');
  const classMatch = /class\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(content);
  if (!classMatch?.[1]) return [];

  const className = classMatch[1];
  const tableAnnoMatch = /@Table\s*\([^)]*name\s*=\s*["']([^"']+)["']/.exec(content);
  const schemaAnnoMatch = /@Table\s*\([^)]*schema\s*=\s*["']([^"']+)["']/.exec(content);
  const tableName = tableAnnoMatch?.[1] ?? toSnakeCase(className);
  const schemaName = schemaAnnoMatch?.[1] ?? 'jpa';

  const columns: DbColumn[] = [];
  const relations: DbRelation[] = [];
  const lines = content.split(/\r?\n/);

  let pendingAnnotations: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//') || line.startsWith('/*') || line.startsWith('*')) {
      continue;
    }

    if (line.startsWith('@')) {
      pendingAnnotations.push(line);
      continue;
    }

    const fieldMatch =
      /^(?:private|protected|public)\s+(?:final\s+)?([A-Za-z0-9_<>,\s.?]+?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:=[^;]*)?;/.exec(
        line,
      );
    if (fieldMatch?.[1] && fieldMatch[2]) {
      const rawType = fieldMatch[1].trim();
      const fieldName = fieldMatch[2];
      const annText = pendingAnnotations.join(' ');
      pendingAnnotations = [];

      if (/\bstatic\b/.test(rawType) || /\bTransient\b/.test(annText)) {
        continue;
      }

      const relKind = detectJpaRelationKind(annText);
      if (relKind) {
        const genericMatch = /<\s*([A-Za-z_][A-Za-z0-9_]*)\s*>/.exec(rawType);
        const targetEntity = genericMatch?.[1] ?? rawType;
        relations.push({
          field: fieldName,
          targetTable: targetEntity,
          kind: relKind,
        });
      } else {
        const colNameMatch = /@Column\s*\([^)]*name\s*=\s*["']([^"']+)["']/.exec(annText);
        const colName = colNameMatch?.[1] ?? toSnakeCase(fieldName);
        const isPk = /@Id\b|@EmbeddedId\b/.test(annText);
        const notNull = isPk || /nullable\s*=\s*false/.test(annText) || /@NotNull\b/.test(annText);
        columns.push({
          name: colName,
          type: rawType,
          nullable: !notNull,
          isPrimaryKey: isPk,
        });
      }
      continue;
    }

    if (line.includes('class ') || line.includes('(') || line === '}') {
      pendingAnnotations = [];
    }
  }

  return [
    {
      tableName,
      schemaName,
      columns,
      relations,
      mappedSymbolId: `${normalizedPath}::${className}`,
    },
  ];
}

function detectJpaRelationKind(
  annotations: string,
): 'one-to-one' | 'one-to-many' | 'many-to-one' | 'many-to-many' | null {
  if (/@OneToMany\b/.test(annotations)) return 'one-to-many';
  if (/@ManyToOne\b/.test(annotations)) return 'many-to-one';
  if (/@OneToOne\b/.test(annotations)) return 'one-to-one';
  if (/@ManyToMany\b/.test(annotations)) return 'many-to-many';
  return null;
}

function toSnakeCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[-\s]+/g, '_')
    .toLowerCase();
}

export function parsePrismaSchema(filePath: string, content: string): DbEntity[] {
  const entities: DbEntity[] = [];
  const modelRegex = /model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([\s\S]*?)\}/g;

  let match: RegExpExecArray | null;
  while ((match = modelRegex.exec(content)) !== null) {
    const modelName = match[1];
    const body = match[2] ?? '';
    if (!modelName) continue;

    const columns: DbColumn[] = [];
    const relations: DbRelation[] = [];

    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('//') || line.startsWith('@@')) continue;

      const fieldMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_]*)(\[\]|\?)?(.*)$/.exec(
        line,
      );
      if (!fieldMatch?.[1] || !fieldMatch[2]) continue;

      const fieldName = fieldMatch[1];
      const fieldType = fieldMatch[2];
      const modifier = fieldMatch[3] ?? '';
      const attrs = fieldMatch[4] ?? '';

      const isScalar = isPrismaScalar(fieldType);
      if (isScalar && !attrs.includes('@relation')) {
        columns.push({
          name: fieldName,
          type: fieldType,
          nullable: modifier === '?',
          isPrimaryKey: attrs.includes('@id'),
        });
      } else {
        relations.push({
          field: fieldName,
          targetTable: fieldType,
          kind: modifier === '[]' ? 'one-to-many' : 'many-to-one',
        });
      }
    }

    entities.push({
      tableName: modelName,
      schemaName: 'prisma',
      columns,
      relations,
      mappedSymbolId: `${filePath.replace(/\\/g, '/')}::${modelName}`,
    });
  }

  return entities;
}

export function parseSqlSchema(filePath: string, content: string): DbEntity[] {
  const entities: DbEntity[] = [];
  const tableRegex =
    /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:([`"\w]+)\.)?([`"\w]+)\s*\(([\s\S]*?)\)\s*;/gi;

  let match: RegExpExecArray | null;
  while ((match = tableRegex.exec(content)) !== null) {
    const schemaName = stripQuotes(match[1] ?? 'public');
    const tableName = stripQuotes(match[2] ?? '');
    const body = match[3] ?? '';
    if (!tableName) continue;

    const columns: DbColumn[] = [];
    const relations: DbRelation[] = [];

    const parts = splitTopLevelCommas(body);
    for (const rawPart of parts) {
      const line = rawPart.trim();
      if (!line) continue;

      const fkMatch =
        /FOREIGN\s+KEY\s*\(\s*([`"\w]+)\s*\)\s+REFERENCES\s+(?:[`"\w]+\.)?([`"\w]+)/i.exec(line);
      if (fkMatch?.[1] && fkMatch[2]) {
        relations.push({
          field: stripQuotes(fkMatch[1]),
          targetTable: stripQuotes(fkMatch[2]),
          kind: 'many-to-one',
        });
        continue;
      }

      if (/^(PRIMARY\s+KEY|UNIQUE|CONSTRAINT|INDEX|KEY|CHECK)\b/i.test(line)) {
        continue;
      }

      const colMatch =
        /^([`"\w]+)\s+([A-Za-z0-9_(),\s]+?)(?:\s+(NOT\s+NULL|NULL|PRIMARY\s+KEY|REFERENCES\b.*|DEFAULT\b.*|UNIQUE\b.*))?$/i.exec(
          line,
        );
      if (colMatch?.[1] && colMatch[2]) {
        const colName = stripQuotes(colMatch[1]);
        const colType = colMatch[2].trim().split(/\s+/)[0] ?? colMatch[2].trim();
        const upperLine = line.toUpperCase();
        columns.push({
          name: colName,
          type: colType,
          nullable: !upperLine.includes('NOT NULL') && !upperLine.includes('PRIMARY KEY'),
          isPrimaryKey: upperLine.includes('PRIMARY KEY'),
        });

        const inlineRef = /REFERENCES\s+(?:[`"\w]+\.)?([`"\w]+)/i.exec(line);
        if (inlineRef?.[1]) {
          relations.push({
            field: colName,
            targetTable: stripQuotes(inlineRef[1]),
            kind: 'many-to-one',
          });
        }
      }
    }

    entities.push({
      tableName,
      schemaName,
      columns,
      relations,
      mappedSymbolId: `${filePath.replace(/\\/g, '/')}::${tableName}`,
    });
  }

  return entities;
}

function isPrismaScalar(typeName: string): boolean {
  return ['String', 'Int', 'BigInt', 'Float', 'Decimal', 'Boolean', 'DateTime', 'Json', 'Bytes'].includes(
    typeName,
  );
}

function stripQuotes(identifier: string): string {
  return identifier.replace(/[`"[\]]/g, '');
}

function splitTopLevelCommas(input: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let parenDepth = 0;
  let current = '';

  for (const ch of input) {
    if (ch === '{') depth += 1;
    else if (ch === '}' && depth > 0) depth -= 1;
    else if (ch === '(') parenDepth += 1;
    else if (ch === ')' && parenDepth > 0) parenDepth -= 1;

    if (ch === ',' && depth === 0 && parenDepth === 0) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) result.push(current);
  return result;
}

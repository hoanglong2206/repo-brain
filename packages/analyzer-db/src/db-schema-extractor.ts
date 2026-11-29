import type { DbColumn, DbEntity, DbRelation, IDbExtractor } from '@repo-brain/core-domain';

export class DbSchemaExtractor implements IDbExtractor {
  supportsFile(filePath: string): boolean {
    const lower = filePath.toLowerCase();
    return lower.endsWith('.prisma') || lower.endsWith('.sql');
  }

  async extract(filePath: string, content: string): Promise<DbEntity[]> {
    const lower = filePath.toLowerCase();
    if (lower.endsWith('.prisma')) {
      return parsePrismaSchema(filePath, content);
    }
    if (lower.endsWith('.sql')) {
      return parseSqlSchema(filePath, content);
    }
    return [];
  }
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

      const colMatch = /^([`"\w]+)\s+([A-Za-z0-9_(),\s]+?)(?:\s+(NOT\s+NULL|NULL|PRIMARY\s+KEY|REFERENCES\b.*|DEFAULT\b.*|UNIQUE\b.*))?$/i.exec(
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
  let current = '';

  for (const ch of input) {
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth > 0) depth -= 1;

    if (ch === ',' && depth === 0) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) result.push(current);
  return result;
}

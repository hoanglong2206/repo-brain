import type {
  DbEntity,
  SymbolNode,
  SyncChangeCategory,
  SyncChangeReport,
  SyncCommitSummary,
  SyncFileChangeDetail,
} from '../entities/graph.js';
import type { BusinessFlow } from '../entities/knowledge.js';
import type { GitCommitRangeEntry, GitDiffEntry } from '../ports/git-miner.js';

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

export function classifyCommitIntent(subject: string): SyncChangeCategory {
  const lower = subject.trim().toLowerCase();
  if (/^(?:\[?(?:fix|bugfix|hotfix)\b|.*(?:fix|bug|error|patch|sửa lỗi))/i.test(lower)) {
    return 'bugfix';
  }
  if (/^(?:\[?(?:feat|feature)\b|(?:add|implement|create|support|bổ sung|thêm)\b)/i.test(lower)) {
    return 'feature';
  }
  if (/^(?:\[?(?:refactor|perf|style)\b|(?:refactor|rename|cleanup|optimize)\b)/i.test(lower)) {
    return 'refactor';
  }
  if (/(?:\bmigration\b|\bschema\b|\bprisma\b|\btable\b|\bcolumn\b|\bddl\b)/i.test(lower)) {
    return 'schema';
  }
  if (/^(?:\[?(?:remove|delete)\b|(?:remove|delete|drop|deprecate)\b)/i.test(lower)) {
    return 'removal';
  }
  return 'chore';
}

function formatRouteLabel(symbol: SymbolNode): string {
  return symbol.name.trim() || symbol.signature.trim();
}

function formatSymbolLabel(symbol: SymbolNode): string {
  return symbol.name.trim();
}

function diffDbEntitiesByTable(
  beforeDbEntities: DbEntity[],
  afterDbEntities: DbEntity[],
): Map<string, string[]> {
  const beforeMap = new Map(beforeDbEntities.map((e) => [`${e.schemaName}.${e.tableName}`, e]));
  const afterMap = new Map(afterDbEntities.map((e) => [`${e.schemaName}.${e.tableName}`, e]));
  const globalSchemaNotes: string[] = [];

  for (const [key, afterEntity] of afterMap) {
    const beforeEntity = beforeMap.get(key);
    if (!beforeEntity) {
      globalSchemaNotes.push(
        `+ Table ${afterEntity.tableName} (${afterEntity.columns.length} cols)`,
      );
      continue;
    }

    const beforeCols = new Map(beforeEntity.columns.map((c) => [c.name, c]));
    const afterCols = new Map(afterEntity.columns.map((c) => [c.name, c]));
    for (const [colName, col] of afterCols) {
      const prev = beforeCols.get(colName);
      if (!prev) {
        globalSchemaNotes.push(`+ Column ${afterEntity.tableName}.${colName}: ${col.type}`);
      } else if (prev.type !== col.type || prev.nullable !== col.nullable) {
        globalSchemaNotes.push(
          `~ Column ${afterEntity.tableName}.${colName} (${prev.type} -> ${col.type})`,
        );
      }
    }
    for (const colName of beforeCols.keys()) {
      if (!afterCols.has(colName)) {
        globalSchemaNotes.push(`- Column ${afterEntity.tableName}.${colName}`);
      }
    }
  }

  for (const [key, beforeEntity] of beforeMap) {
    if (!afterMap.has(key)) {
      globalSchemaNotes.push(`- Table ${beforeEntity.tableName}`);
    }
  }

  const byFile = new Map<string, string[]>();
  if (globalSchemaNotes.length > 0) {
    byFile.set('__schema__', globalSchemaNotes);
  }
  return byFile;
}

export function buildSyncChangeReport(params: {
  fromSha: string | null;
  toSha: string | null;
  syncedAt: string;
  diffEntries: GitDiffEntry[];
  commits: GitCommitRangeEntry[];
  beforeSymbols: SymbolNode[];
  afterSymbols: SymbolNode[];
  beforeDbEntities: DbEntity[];
  afterDbEntities: DbEntity[];
  businessFlows: BusinessFlow[];
}): SyncChangeReport {
  const beforeByFile = new Map<string, SymbolNode[]>();
  for (const sym of params.beforeSymbols) {
    const norm = normalizePath(sym.filePath);
    const list = beforeByFile.get(norm) ?? [];
    list.push(sym);
    beforeByFile.set(norm, list);
  }

  const afterByFile = new Map<string, SymbolNode[]>();
  for (const sym of params.afterSymbols) {
    const norm = normalizePath(sym.filePath);
    const list = afterByFile.get(norm) ?? [];
    list.push(sym);
    afterByFile.set(norm, list);
  }

  const schemaNotesMap = diffDbEntitiesByTable(params.beforeDbEntities, params.afterDbEntities);
  const globalSchemaNotes = schemaNotesMap.get('__schema__') ?? [];
  const schemaChangedFiles = params.diffEntries.filter((d) =>
    /\.(prisma|sql)$/i.test(d.filePath) ||
    /(?:migration|changelog|entity|schema)/i.test(d.filePath),
  );

  const fileChanges: SyncFileChangeDetail[] = [];
  let totalAddedSymbols = 0;
  let totalModifiedSymbols = 0;
  let totalRemovedSymbols = 0;
  const allAddedRoutes: string[] = [];

  for (const entry of params.diffEntries) {
    const normPath = normalizePath(entry.filePath);
    const prevPath = entry.previousPath ? normalizePath(entry.previousPath) : undefined;
    const beforeList = [
      ...(beforeByFile.get(normPath) ?? []),
      ...(prevPath ? (beforeByFile.get(prevPath) ?? []) : []),
    ];
    const afterList = entry.status === 'deleted' ? [] : (afterByFile.get(normPath) ?? []);

    const beforeMap = new Map(beforeList.map((s) => [s.id, s]));
    const afterMap = new Map(afterList.map((s) => [s.id, s]));

    const addedSymbols: string[] = [];
    const modifiedSymbols: string[] = [];
    const removedSymbols: string[] = [];
    const addedRoutes: string[] = [];
    const removedRoutes: string[] = [];

    for (const [id, afterSym] of afterMap) {
      const beforeSym = beforeMap.get(id);
      if (!beforeSym) {
        if (afterSym.kind === 'route') {
          const routeLabel = formatRouteLabel(afterSym);
          addedRoutes.push(routeLabel);
          allAddedRoutes.push(routeLabel);
        } else {
          addedSymbols.push(formatSymbolLabel(afterSym));
        }
        continue;
      }

      if (beforeSym.signature !== afterSym.signature) {
        modifiedSymbols.push(`${afterSym.name} (signature updated)`);
      } else if (
        beforeSym.endLine - beforeSym.startLine !== afterSym.endLine - afterSym.startLine
      ) {
        modifiedSymbols.push(afterSym.name);
      }
    }

    for (const [id, beforeSym] of beforeMap) {
      if (!afterMap.has(id)) {
        if (beforeSym.kind === 'route') {
          removedRoutes.push(formatRouteLabel(beforeSym));
        } else {
          removedSymbols.push(formatSymbolLabel(beforeSym));
        }
      }
    }

    if (
      entry.status === 'modified' &&
      addedSymbols.length === 0 &&
      modifiedSymbols.length === 0 &&
      removedSymbols.length === 0 &&
      addedRoutes.length === 0 &&
      removedRoutes.length === 0 &&
      afterList.length > 0
    ) {
      const primary = afterList.find((s) => s.exported || s.kind === 'route') ?? afterList[0];
      if (primary) {
        modifiedSymbols.push(`${primary.name} (logic updated)`);
      }
    }

    const isSchemaFile =
      schemaChangedFiles.some((f) => normalizePath(f.filePath) === normPath) ||
      (schemaChangedFiles.length === 0 &&
        globalSchemaNotes.length > 0 &&
        entry === params.diffEntries[0]);

    totalAddedSymbols += addedSymbols.length + addedRoutes.length;
    totalModifiedSymbols += modifiedSymbols.length;
    totalRemovedSymbols += removedSymbols.length + removedRoutes.length;

    fileChanges.push({
      filePath: normPath,
      status: entry.status,
      previousPath: prevPath,
      addedSymbols: addedSymbols.slice(0, 12),
      modifiedSymbols: modifiedSymbols.slice(0, 12),
      removedSymbols: removedSymbols.slice(0, 12),
      addedRoutes: addedRoutes.slice(0, 12),
      removedRoutes: removedRoutes.slice(0, 12),
      schemaChanges: isSchemaFile ? globalSchemaNotes.slice(0, 10) : [],
    });
  }

  const commits: SyncCommitSummary[] = params.commits.slice(0, 20).map((c) => ({
    sha: c.sha,
    subject: c.subject,
    intent: classifyCommitIntent(c.subject),
  }));

  const changedFileSet = new Set(fileChanges.map((f) => f.filePath));
  const affectedFlows = params.businessFlows.filter((flow) => {
    const entryMatches =
      flow.entryPointId !== null &&
      changedFileSet.has(normalizePath(flow.entryPointId.split('::')[0] ?? ''));
    const pathMatches = flow.pathNodes.some((node) =>
      changedFileSet.has(normalizePath(node.split('::')[0] ?? '')),
    );
    return entryMatches || pathMatches;
  });

  const intentCounts = new Map<SyncChangeCategory, number>();
  for (const c of commits) {
    intentCounts.set(c.intent, (intentCounts.get(c.intent) ?? 0) + 1);
  }

  let dominantIntent: SyncChangeCategory = 'chore';
  if (globalSchemaNotes.length > 0 && allAddedRoutes.length === 0) {
    dominantIntent = 'schema';
  } else if ((intentCounts.get('bugfix') ?? 0) > 0 && totalAddedSymbols === 0) {
    dominantIntent = 'bugfix';
  } else if (allAddedRoutes.length > 0 || totalAddedSymbols > totalRemovedSymbols) {
    dominantIntent = (intentCounts.get('bugfix') ?? 0) > (intentCounts.get('feature') ?? 0)
      ? 'bugfix'
      : 'feature';
  } else if (totalRemovedSymbols > 0 && totalAddedSymbols === 0 && totalModifiedSymbols === 0) {
    dominantIntent = 'removal';
  } else if (totalModifiedSymbols > 0) {
    dominantIntent = (intentCounts.get('bugfix') ?? 0) > 0 ? 'bugfix' : 'refactor';
  } else if (commits[0]) {
    dominantIntent = commits[0].intent;
  }

  const summaryLines: string[] = [];
  if (allAddedRoutes.length > 0) {
    summaryLines.push(`Added ${allAddedRoutes.length} route(s): ${allAddedRoutes.slice(0, 4).join(', ')}`);
  }
  const addedNonRoute = fileChanges.flatMap((f) => f.addedSymbols);
  if (addedNonRoute.length > 0) {
    summaryLines.push(
      `Added ${addedNonRoute.length} new symbol(s): ${addedNonRoute.slice(0, 5).join(', ')}`,
    );
  }
  const modifiedList = fileChanges.flatMap((f) =>
    f.modifiedSymbols.map((s) => `${s}`),
  );
  if (modifiedList.length > 0) {
    summaryLines.push(
      `${dominantIntent === 'bugfix' ? 'Fixed / updated' : 'Updated'} ${modifiedList.length} existing symbol(s): ${modifiedList.slice(0, 5).join(', ')}`,
    );
  }
  if (globalSchemaNotes.length > 0) {
    summaryLines.push(`Database schema changes: ${globalSchemaNotes.slice(0, 4).join('; ')}`);
  }
  const removedAll = fileChanges.flatMap((f) => [...f.removedRoutes, ...f.removedSymbols]);
  if (removedAll.length > 0) {
    summaryLines.push(
      `Removed ${removedAll.length} symbol(s)/route(s): ${removedAll.slice(0, 4).join(', ')}`,
    );
  }
  if (affectedFlows.length > 0) {
    summaryLines.push(
      `Impacted ${affectedFlows.length} Business Flow(s): ${affectedFlows.slice(0, 3).map((f) => f.name).join(', ')}`,
    );
  }
  if (summaryLines.length === 0) {
    summaryLines.push(
      `Synced ${fileChanges.length} changed file(s) without structural symbol diffs.`,
    );
  }

  const addedFilesCount = fileChanges.filter((f) => f.status === 'added').length;
  const modifiedFilesCount = fileChanges.filter((f) => f.status === 'modified').length;
  const deletedFilesCount = fileChanges.filter((f) => f.status === 'deleted').length;

  const headlineParts: string[] = [];
  if (addedFilesCount > 0 || totalAddedSymbols > 0) {
    headlineParts.push(
      allAddedRoutes.length > 0
        ? `Added ${allAddedRoutes[0]}${allAddedRoutes.length > 1 ? ` +${allAddedRoutes.length - 1} route(s)` : ''}`
        : `Added ${totalAddedSymbols > 0 ? `${totalAddedSymbols} symbol(s)` : `${addedFilesCount} file(s)`}`,
    );
  }
  if (modifiedFilesCount > 0 || totalModifiedSymbols > 0) {
    headlineParts.push(
      dominantIntent === 'bugfix'
        ? `Fixed logic in ${modifiedFilesCount || 1} file(s)`
        : `Updated ${totalModifiedSymbols > 0 ? `${totalModifiedSymbols} symbol(s)` : `${modifiedFilesCount} file(s)`}`,
    );
  }
  if (globalSchemaNotes.length > 0) {
    headlineParts.push(`${globalSchemaNotes.length} DB schema update(s)`);
  }
  if (deletedFilesCount > 0 || totalRemovedSymbols > 0) {
    headlineParts.push(`Removed ${deletedFilesCount || totalRemovedSymbols} item(s)`);
  }

  const headline =
    headlineParts.length > 0
      ? headlineParts.join(' · ')
      : `Synced ${fileChanges.length} file(s)`;

  return {
    fromSha: params.fromSha,
    toSha: params.toSha,
    syncedAt: params.syncedAt,
    headline,
    summaryLines,
    dominantIntent,
    commits,
    fileChanges,
    affectedFlowIds: affectedFlows.map((f) => f.id),
    affectedFlowNames: affectedFlows.map((f) => f.name),
  };
}

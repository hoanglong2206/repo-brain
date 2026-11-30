import { eq, inArray, or, sql } from 'drizzle-orm';
import type {
  CodeEdge,
  CoChangePair,
  ConflictCategory,
  ConflictItem,
  ConflictResolution,
  DbColumn,
  DbEntity,
  DbRelation,
  EdgeType,
  FileNode,
  IGraphRepository,
  LearnedRule,
  LearnedRuleStatus,
  RepoStats,
  SubgraphTraversalResult,
  SymbolKind,
  SymbolNode,
  SyncState,
  TechnologyProfile,
  BusinessFlow,
} from '@repo-brain/core-domain';
import { createSqliteConnection, type SqliteConnection } from './connection.js';
import {
  businessFlowsTable,
  coChangesTable,
  conflictsTable,
  dbEntitiesTable,
  edgesTable,
  filesTable,
  learnedRulesTable,
  symbolsTable,
  syncStateTable,
  technologyProfileTable,
} from './schema.js';

export class SqliteGraphRepository implements IGraphRepository {
  private readonly conn: SqliteConnection;

  constructor(dbPath = ':memory:') {
    this.conn = createSqliteConnection(dbPath);
  }

  close(): void {
    this.conn.close();
  }

  async upsertFiles(files: FileNode[]): Promise<void> {
    if (files.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      for (const file of files) {
        this.conn.db
          .insert(filesTable)
          .values({
            path: file.path,
            lang: file.lang,
            contentHash: file.contentHash,
            roleTag: file.roleTag,
            isLegacy: file.isLegacy,
            hotspotScore: file.hotspotScore,
            updatedAt: file.updatedAt,
          })
          .onConflictDoUpdate({
            target: filesTable.path,
            set: {
              lang: file.lang,
              contentHash: file.contentHash,
              roleTag: file.roleTag,
              isLegacy: file.isLegacy,
              hotspotScore: file.hotspotScore,
              updatedAt: file.updatedAt,
            },
          })
          .run();
      }
    });
    runTx();
  }

  async deleteFiles(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      const existingSymbols = this.conn.db
        .select({ id: symbolsTable.id })
        .from(symbolsTable)
        .where(inArray(symbolsTable.filePath, paths))
        .all();

      const symbolIds = existingSymbols.map((s) => s.id);
      if (symbolIds.length > 0) {
        this.conn.db
          .delete(edgesTable)
          .where(
            or(inArray(edgesTable.sourceId, symbolIds), inArray(edgesTable.targetId, symbolIds)),
          )
          .run();
      }

      const deleteFts = this.conn.raw.prepare('DELETE FROM symbols_fts WHERE file_path = ?');
      for (const filePath of paths) {
        deleteFts.run(filePath);
      }

      this.conn.db.delete(filesTable).where(inArray(filesTable.path, paths)).run();
    });
    runTx();
  }

  async getFiles(options?: { excludeLegacy?: boolean }): Promise<FileNode[]> {
    const rows = options?.excludeLegacy
      ? this.conn.db.select().from(filesTable).where(eq(filesTable.isLegacy, false)).all()
      : this.conn.db.select().from(filesTable).all();

    return rows.map((row) => ({
      path: row.path,
      lang: row.lang,
      contentHash: row.contentHash,
      roleTag: row.roleTag,
      isLegacy: row.isLegacy,
      hotspotScore: row.hotspotScore,
      updatedAt: row.updatedAt,
    }));
  }

  async markFilesLegacy(paths: string[], isLegacy: boolean): Promise<void> {
    if (paths.length === 0) return;
    this.conn.db.update(filesTable).set({ isLegacy }).where(inArray(filesTable.path, paths)).run();
  }

  async replaceFileSymbols(filePath: string, symbols: SymbolNode[]): Promise<void> {
    const runTx = this.conn.raw.transaction(() => {
      this.conn.db.delete(symbolsTable).where(eq(symbolsTable.filePath, filePath)).run();
      this.conn.raw.prepare('DELETE FROM symbols_fts WHERE file_path = ?').run(filePath);
      this.insertSymbolsInternal(symbols);
    });
    runTx();
  }

  async upsertSymbols(symbols: SymbolNode[]): Promise<void> {
    if (symbols.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      this.insertSymbolsInternal(symbols);
    });
    runTx();
  }

  private insertSymbolsInternal(symbols: SymbolNode[]): void {
    const deleteFts = this.conn.raw.prepare('DELETE FROM symbols_fts WHERE symbol_id = ?');
    const insertFts = this.conn.raw.prepare(
      'INSERT INTO symbols_fts (symbol_id, file_path, name, signature) VALUES (?, ?, ?, ?)',
    );

    for (const sym of symbols) {
      this.conn.db
        .insert(symbolsTable)
        .values({
          id: sym.id,
          filePath: sym.filePath,
          name: sym.name,
          kind: sym.kind,
          signature: sym.signature,
          startLine: sym.startLine,
          endLine: sym.endLine,
          exported: sym.exported,
        })
        .onConflictDoUpdate({
          target: symbolsTable.id,
          set: {
            filePath: sym.filePath,
            name: sym.name,
            kind: sym.kind,
            signature: sym.signature,
            startLine: sym.startLine,
            endLine: sym.endLine,
            exported: sym.exported,
          },
        })
        .run();

      deleteFts.run(sym.id);
      insertFts.run(sym.id, sym.filePath, sym.name, sym.signature);
    }
  }

  async getSymbolsByFiles(filePaths: string[]): Promise<SymbolNode[]> {
    if (filePaths.length === 0) return [];
    const rows = this.conn.db
      .select()
      .from(symbolsTable)
      .where(inArray(symbolsTable.filePath, filePaths))
      .all();
    return rows.map(mapSymbolRow);
  }

  async getAllSymbols(): Promise<SymbolNode[]> {
    return this.conn.db.select().from(symbolsTable).all().map(mapSymbolRow);
  }

  async searchSymbolsFts(query: string, limit = 25): Promise<SymbolNode[]> {
    const tokens = query.match(/[a-zA-Z0-9_]+/g) ?? [];
    if (tokens.length === 0) {
      return [];
    }

    const matchExpr = tokens.map((t) => `"${t}"*`).join(' OR ');
    const stmt = this.conn.raw.prepare(
      `SELECT symbol_id FROM symbols_fts WHERE symbols_fts MATCH ? ORDER BY bm25(symbols_fts) LIMIT ?`,
    );
    const matchedRows = stmt.all(matchExpr, limit) as Array<{ symbol_id: string }>;

    if (matchedRows.length === 0) {
      return [];
    }

    const ids = matchedRows.map((r) => r.symbol_id);
    const rows = this.conn.db
      .select()
      .from(symbolsTable)
      .where(inArray(symbolsTable.id, ids))
      .all();

    const byId = new Map(rows.map((r) => [r.id, mapSymbolRow(r)]));
    return ids.map((id) => byId.get(id)).filter((item): item is SymbolNode => item !== undefined);
  }

  async replaceFileOutgoingEdges(sourceFilePath: string, edges: CodeEdge[]): Promise<void> {
    const runTx = this.conn.raw.transaction(() => {
      const fileSymbols = this.conn.db
        .select({ id: symbolsTable.id })
        .from(symbolsTable)
        .where(eq(symbolsTable.filePath, sourceFilePath))
        .all();

      const symbolIds = fileSymbols.map((s) => s.id);
      if (symbolIds.length > 0) {
        this.conn.db.delete(edgesTable).where(inArray(edgesTable.sourceId, symbolIds)).run();
      }

      const sourcePrefix = `${sourceFilePath.replace(/\\/g, '/')}::%`;
      this.conn.raw.prepare('DELETE FROM edges WHERE source_id LIKE ?').run(sourcePrefix);

      this.insertEdgesInternal(edges);
    });
    runTx();
  }

  async upsertEdges(edges: CodeEdge[]): Promise<void> {
    if (edges.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      this.insertEdgesInternal(edges);
    });
    runTx();
  }

  private insertEdgesInternal(edges: CodeEdge[]): void {
    for (const edge of edges) {
      this.conn.db
        .insert(edgesTable)
        .values({
          sourceId: edge.sourceId,
          targetId: edge.targetId,
          edgeType: edge.edgeType,
          weight: edge.weight,
        })
        .onConflictDoUpdate({
          target: [edgesTable.sourceId, edgesTable.targetId, edgesTable.edgeType],
          set: { weight: edge.weight },
        })
        .run();
    }
  }

  async getAllEdges(): Promise<CodeEdge[]> {
    return this.conn.db
      .select()
      .from(edgesTable)
      .all()
      .map((row) => ({
        sourceId: row.sourceId,
        targetId: row.targetId,
        edgeType: row.edgeType as EdgeType,
        weight: row.weight,
      }));
  }

  async traverseSubgraphBfs(
    seedSymbolIds: string[],
    depth: number,
    options?: { excludeLegacy?: boolean },
  ): Promise<SubgraphTraversalResult> {
    const excludeLegacy = options?.excludeLegacy ?? true;
    const allFiles = await this.getFiles();
    const legacyPaths = new Set(allFiles.filter((f) => f.isLegacy).map((f) => f.path));

    const allSymbols = await this.getAllSymbols();
    const symbolMap = new Map(allSymbols.map((s) => [s.id, s]));

    const allEdges = await this.getAllEdges();
    const adjacency = new Map<string, CodeEdge[]>();
    for (const edge of allEdges) {
      const outList = adjacency.get(edge.sourceId) ?? [];
      outList.push(edge);
      adjacency.set(edge.sourceId, outList);

      const inList = adjacency.get(edge.targetId) ?? [];
      inList.push(edge);
      adjacency.set(edge.targetId, inList);
    }

    const visitedNodes = new Set<string>();
    const visitedModuleFiles = new Set<string>();
    const excludedLegacyFiles = new Set<string>();
    const collectedSymbols = new Map<string, SymbolNode>();
    const symbolDistances: Record<string, number> = {};
    const collectedEdgeKeys = new Set<string>();
    const collectedEdges: CodeEdge[] = [];

    const extractModuleFile = (nodeId: string): string | null =>
      nodeId.endsWith('::__module__') ? nodeId.slice(0, -'::__module__'.length) : null;

    const queue: Array<{ nodeId: string; dist: number }> = [];

    for (const seedId of seedSymbolIds) {
      const sym = symbolMap.get(seedId);
      const moduleFile = sym?.filePath ?? extractModuleFile(seedId);
      if (moduleFile && excludeLegacy && legacyPaths.has(moduleFile)) {
        excludedLegacyFiles.add(moduleFile);
        continue;
      }
      if (!visitedNodes.has(seedId)) {
        visitedNodes.add(seedId);
        queue.push({ nodeId: seedId, dist: 0 });
        if (sym) {
          collectedSymbols.set(sym.id, sym);
          symbolDistances[sym.id] = 0;
        } else if (moduleFile) {
          visitedModuleFiles.add(moduleFile);
        }
      }
    }

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) continue;
      if (current.dist >= depth) continue;

      const nextDist = current.dist + 1;
      const incidentEdges = adjacency.get(current.nodeId) ?? [];
      for (const edge of incidentEdges) {
        const neighborId = edge.sourceId === current.nodeId ? edge.targetId : edge.sourceId;
        const neighborSym = symbolMap.get(neighborId);
        const neighborFile = neighborSym?.filePath ?? extractModuleFile(neighborId);

        if (neighborFile && excludeLegacy && legacyPaths.has(neighborFile)) {
          excludedLegacyFiles.add(neighborFile);
          continue;
        }

        const edgeKey = `${edge.sourceId}->${edge.targetId}:${edge.edgeType}`;
        if (!collectedEdgeKeys.has(edgeKey)) {
          collectedEdgeKeys.add(edgeKey);
          collectedEdges.push(edge);
        }

        if (!visitedNodes.has(neighborId)) {
          visitedNodes.add(neighborId);
          if (neighborSym) {
            collectedSymbols.set(neighborSym.id, neighborSym);
            symbolDistances[neighborSym.id] = nextDist;
          } else if (neighborFile) {
            visitedModuleFiles.add(neighborFile);
          }
          queue.push({ nodeId: neighborId, dist: nextDist });
        }
      }
    }

    const visitedFiles = Array.from(
      new Set([...[...collectedSymbols.values()].map((s) => s.filePath), ...visitedModuleFiles]),
    );

    return {
      symbols: [...collectedSymbols.values()],
      edges: collectedEdges,
      visitedFiles,
      excludedLegacyFilesCount: excludedLegacyFiles.size,
      symbolDistances,
    };
  }

  async upsertDbEntities(entities: DbEntity[]): Promise<void> {
    if (entities.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      for (const entity of entities) {
        this.conn.db
          .insert(dbEntitiesTable)
          .values({
            tableName: entity.tableName,
            schemaName: entity.schemaName,
            columnsJson: JSON.stringify(entity.columns),
            relationsJson: JSON.stringify(entity.relations),
            mappedSymbolId: entity.mappedSymbolId,
          })
          .onConflictDoUpdate({
            target: dbEntitiesTable.tableName,
            set: {
              schemaName: entity.schemaName,
              columnsJson: JSON.stringify(entity.columns),
              relationsJson: JSON.stringify(entity.relations),
              mappedSymbolId: entity.mappedSymbolId,
            },
          })
          .run();
      }
    });
    runTx();
  }

  async getDbEntities(): Promise<DbEntity[]> {
    return this.conn.db
      .select()
      .from(dbEntitiesTable)
      .all()
      .map((row) => ({
        tableName: row.tableName,
        schemaName: row.schemaName,
        columns: JSON.parse(row.columnsJson) as DbColumn[],
        relations: JSON.parse(row.relationsJson) as DbRelation[],
        mappedSymbolId: row.mappedSymbolId,
      }));
  }

  async upsertCoChanges(pairs: CoChangePair[]): Promise<void> {
    if (pairs.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      for (const pair of pairs) {
        this.conn.db
          .insert(coChangesTable)
          .values({
            fileA: pair.fileA,
            fileB: pair.fileB,
            coCommitCount: pair.coCommitCount,
            confidenceScore: pair.confidenceScore,
            lastSeenAt: pair.lastSeenAt,
          })
          .onConflictDoUpdate({
            target: [coChangesTable.fileA, coChangesTable.fileB],
            set: {
              coCommitCount: pair.coCommitCount,
              confidenceScore: pair.confidenceScore,
              lastSeenAt: pair.lastSeenAt,
            },
          })
          .run();
      }
    });
    runTx();
  }

  async getStrongCoChanges(filePaths: string[], minConfidence: number): Promise<CoChangePair[]> {
    if (filePaths.length === 0) return [];
    const rows = this.conn.db
      .select()
      .from(coChangesTable)
      .where(
        sql`(${inArray(coChangesTable.fileA, filePaths)} OR ${inArray(coChangesTable.fileB, filePaths)}) AND ${coChangesTable.confidenceScore} > ${minConfidence}`,
      )
      .all();

    return rows.map((row) => ({
      fileA: row.fileA,
      fileB: row.fileB,
      coCommitCount: row.coCommitCount,
      confidenceScore: row.confidenceScore,
      lastSeenAt: row.lastSeenAt,
    }));
  }

  async upsertBusinessFlows(flows: BusinessFlow[]): Promise<void> {
    if (flows.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      for (const flow of flows) {
        this.conn.db
          .insert(businessFlowsTable)
          .values({
            id: flow.id,
            name: flow.name,
            domain: flow.domain,
            entryPointId: flow.entryPointId,
            pathNodesJson: JSON.stringify(flow.pathNodes),
            summary: flow.summary,
            verified: flow.verified,
          })
          .onConflictDoUpdate({
            target: businessFlowsTable.id,
            set: {
              name: flow.name,
              domain: flow.domain,
              entryPointId: flow.entryPointId,
              pathNodesJson: JSON.stringify(flow.pathNodes),
              summary: flow.summary,
              verified: flow.verified,
            },
          })
          .run();
      }
    });
    runTx();
  }

  async getBusinessFlows(): Promise<BusinessFlow[]> {
    return this.conn.db
      .select()
      .from(businessFlowsTable)
      .all()
      .map((row) => ({
        id: row.id,
        name: row.name,
        domain: row.domain,
        entryPointId: row.entryPointId,
        pathNodes: JSON.parse(row.pathNodesJson) as string[],
        summary: row.summary,
        verified: row.verified,
      }));
  }

  async updateBusinessFlow(
    id: string,
    patch: Partial<Pick<BusinessFlow, 'name' | 'domain' | 'summary' | 'pathNodes' | 'verified'>>,
  ): Promise<BusinessFlow | null> {
    const existing = this.conn.db
      .select()
      .from(businessFlowsTable)
      .where(eq(businessFlowsTable.id, id))
      .get();
    if (!existing) return null;

    const updated: BusinessFlow = {
      id: existing.id,
      name: patch.name ?? existing.name,
      domain: patch.domain ?? existing.domain,
      entryPointId: existing.entryPointId,
      pathNodes: patch.pathNodes ?? (JSON.parse(existing.pathNodesJson) as string[]),
      summary: patch.summary ?? existing.summary,
      verified: patch.verified ?? existing.verified,
    };

    this.conn.db
      .update(businessFlowsTable)
      .set({
        name: updated.name,
        domain: updated.domain,
        pathNodesJson: JSON.stringify(updated.pathNodes),
        summary: updated.summary,
        verified: updated.verified,
      })
      .where(eq(businessFlowsTable.id, id))
      .run();

    return updated;
  }

  async upsertConflicts(conflicts: ConflictItem[]): Promise<void> {
    if (conflicts.length === 0) return;
    const runTx = this.conn.raw.transaction(() => {
      for (const c of conflicts) {
        this.conn.db
          .insert(conflictsTable)
          .values({
            id: c.id,
            category: c.category,
            title: c.title,
            description: c.description,
            dominantPattern: c.dominantPattern,
            legacyPattern: c.legacyPattern,
            dominantFilesJson: JSON.stringify(c.dominantFiles),
            legacyFilesJson: JSON.stringify(c.legacyFiles),
            recencyScoreDominant: c.recencyScoreDominant,
            recencyScoreLegacy: c.recencyScoreLegacy,
            resolution: c.resolution,
          })
          .onConflictDoUpdate({
            target: conflictsTable.id,
            set: {
              category: c.category,
              title: c.title,
              description: c.description,
              dominantPattern: c.dominantPattern,
              legacyPattern: c.legacyPattern,
              dominantFilesJson: JSON.stringify(c.dominantFiles),
              legacyFilesJson: JSON.stringify(c.legacyFiles),
              recencyScoreDominant: c.recencyScoreDominant,
              recencyScoreLegacy: c.recencyScoreLegacy,
            },
          })
          .run();
      }
    });
    runTx();
  }

  async getConflicts(): Promise<ConflictItem[]> {
    return this.conn.db
      .select()
      .from(conflictsTable)
      .all()
      .map((row) => ({
        id: row.id,
        category: row.category as ConflictCategory,
        title: row.title,
        description: row.description,
        dominantPattern: row.dominantPattern,
        legacyPattern: row.legacyPattern,
        dominantFiles: JSON.parse(row.dominantFilesJson) as string[],
        legacyFiles: JSON.parse(row.legacyFilesJson) as string[],
        recencyScoreDominant: row.recencyScoreDominant,
        recencyScoreLegacy: row.recencyScoreLegacy,
        resolution: row.resolution as ConflictResolution,
      }));
  }

  async resolveConflict(id: string, resolution: ConflictResolution): Promise<ConflictItem | null> {
    const existing = this.conn.db
      .select()
      .from(conflictsTable)
      .where(eq(conflictsTable.id, id))
      .get();
    if (!existing) return null;

    this.conn.db.update(conflictsTable).set({ resolution }).where(eq(conflictsTable.id, id)).run();

    return {
      id: existing.id,
      category: existing.category as ConflictCategory,
      title: existing.title,
      description: existing.description,
      dominantPattern: existing.dominantPattern,
      legacyPattern: existing.legacyPattern,
      dominantFiles: JSON.parse(existing.dominantFilesJson) as string[],
      legacyFiles: JSON.parse(existing.legacyFilesJson) as string[],
      recencyScoreDominant: existing.recencyScoreDominant,
      recencyScoreLegacy: existing.recencyScoreLegacy,
      resolution,
    };
  }

  async insertLearnedRule(rule: LearnedRule): Promise<LearnedRule> {
    this.conn.db
      .insert(learnedRulesTable)
      .values({
        id: rule.id,
        title: rule.title,
        ruleText: rule.ruleText,
        scopeGlob: rule.scopeGlob,
        status: rule.status,
        sourcePr: rule.sourcePr,
        createdAt: rule.createdAt,
      })
      .onConflictDoUpdate({
        target: learnedRulesTable.id,
        set: {
          title: rule.title,
          ruleText: rule.ruleText,
          scopeGlob: rule.scopeGlob,
          status: rule.status,
          sourcePr: rule.sourcePr,
        },
      })
      .run();
    return rule;
  }

  async getLearnedRules(status?: LearnedRuleStatus): Promise<LearnedRule[]> {
    const rows = status
      ? this.conn.db
          .select()
          .from(learnedRulesTable)
          .where(eq(learnedRulesTable.status, status))
          .all()
      : this.conn.db.select().from(learnedRulesTable).all();

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      ruleText: row.ruleText,
      scopeGlob: row.scopeGlob,
      status: row.status as LearnedRuleStatus,
      sourcePr: row.sourcePr,
      createdAt: row.createdAt,
    }));
  }

  async updateLearnedRuleStatus(
    id: string,
    status: LearnedRuleStatus,
    scopeGlob?: string,
    patch?: { title?: string; ruleText?: string },
  ): Promise<LearnedRule | null> {
    const existing = this.conn.db
      .select()
      .from(learnedRulesTable)
      .where(eq(learnedRulesTable.id, id))
      .get();
    if (!existing) return null;

    const nextScope = scopeGlob ?? existing.scopeGlob;
    const nextTitle = patch?.title?.trim() || existing.title;
    const nextRuleText = patch?.ruleText?.trim() || existing.ruleText;
    this.conn.db
      .update(learnedRulesTable)
      .set({ status, scopeGlob: nextScope, title: nextTitle, ruleText: nextRuleText })
      .where(eq(learnedRulesTable.id, id))
      .run();

    return {
      id: existing.id,
      title: nextTitle,
      ruleText: nextRuleText,
      scopeGlob: nextScope,
      status,
      sourcePr: existing.sourcePr,
      createdAt: existing.createdAt,
    };
  }

  async getSyncState(repoId: string): Promise<SyncState | null> {
    const row = this.conn.db
      .select()
      .from(syncStateTable)
      .where(eq(syncStateTable.repoId, repoId))
      .get();
    if (!row) return null;
    return {
      repoId: row.repoId,
      currentBranch: row.currentBranch,
      lastIndexedSha: row.lastIndexedSha,
      lastSyncedAt: row.lastSyncedAt,
    };
  }

  async saveSyncState(state: SyncState): Promise<void> {
    this.conn.db
      .insert(syncStateTable)
      .values({
        repoId: state.repoId,
        currentBranch: state.currentBranch,
        lastIndexedSha: state.lastIndexedSha,
        lastSyncedAt: state.lastSyncedAt,
      })
      .onConflictDoUpdate({
        target: syncStateTable.repoId,
        set: {
          currentBranch: state.currentBranch,
          lastIndexedSha: state.lastIndexedSha,
          lastSyncedAt: state.lastSyncedAt,
        },
      })
      .run();
  }

  async getTechnologyProfile(): Promise<TechnologyProfile | null> {
    const row = this.conn.db
      .select()
      .from(technologyProfileTable)
      .where(eq(technologyProfileTable.key, 'latest'))
      .get();
    return row ? (JSON.parse(row.profileJson) as TechnologyProfile) : null;
  }

  async saveTechnologyProfile(profile: TechnologyProfile): Promise<void> {
    this.conn.db
      .insert(technologyProfileTable)
      .values({ key: 'latest', profileJson: JSON.stringify(profile) })
      .onConflictDoUpdate({
        target: technologyProfileTable.key,
        set: { profileJson: JSON.stringify(profile) },
      })
      .run();
  }

  async clearAll(): Promise<void> {
    const runTx = this.conn.raw.transaction(() => {
      this.conn.raw.exec(`
        DELETE FROM edges;
        DELETE FROM symbols;
        DELETE FROM symbols_fts;
        DELETE FROM db_entities;
        DELETE FROM co_changes;
        DELETE FROM business_flows;
        DELETE FROM conflicts;
        DELETE FROM technology_profile;
        DELETE FROM files;
      `);
    });
    runTx();
  }

  async getStats(): Promise<RepoStats> {
    const countOf = (table: string, whereClause = ''): number => {
      const row = this.conn.raw
        .prepare(`SELECT COUNT(*) AS cnt FROM ${table} ${whereClause}`)
        .get() as { cnt: number };
      return row?.cnt ?? 0;
    };

    return {
      filesCount: countOf('files'),
      symbolsCount: countOf('symbols'),
      edgesCount: countOf('edges'),
      dbEntitiesCount: countOf('db_entities'),
      flowsCount: countOf('business_flows'),
      pendingConflictsCount: countOf('conflicts', "WHERE resolution = 'pending'"),
      pendingRulesCount: countOf('learned_rules', "WHERE status = 'pending'"),
    };
  }
}

function mapSymbolRow(row: typeof symbolsTable.$inferSelect): SymbolNode {
  return {
    id: row.id,
    filePath: row.filePath,
    name: row.name,
    kind: row.kind as SymbolKind,
    signature: row.signature,
    startLine: row.startLine,
    endLine: row.endLine,
    exported: row.exported,
  };
}

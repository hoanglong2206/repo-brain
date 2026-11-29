import type { Edge, Node } from '@xyflow/react';
import dagre from 'dagre';
import type { QueryImpactSubgraphOutput } from '@repo-brain/contracts';

export interface ImpactSubgraphLayout {
  nodes: Node[];
  edges: Edge[];
  roleCounts: {
    seed: number;
    traversed: number;
    coChange: number;
    hotspot: number;
    db: number;
  };
}

function toNodeKey(rawId: string): string {
  if (rawId.startsWith('db::') || rawId.startsWith('route::')) {
    return rawId;
  }
  const filePart = rawId.split('::')[0]?.trim();
  return filePart || rawId;
}

/** Build a color-coded Dagre subgraph layout from `query_impact_subgraph` output. */
export function buildImpactSubgraphLayout(data: QueryImpactSubgraphOutput): ImpactSubgraphLayout {
  const hotspotFiles = new Set(data.hotspotWarnings.map((warning) => warning.filePath));
  const coChangeFiles = new Set(
    data.coChangeSuggestions.flatMap((pair) => [pair.sourceFile, pair.coupledFile]),
  );
  const symbolById = new Map(data.symbols.map((sym) => [sym.id, sym]));

  const seedFiles = new Set<string>();
  for (const seedId of data.seedSymbolIds) {
    const matchedSymbol = symbolById.get(seedId);
    if (matchedSymbol) {
      seedFiles.add(matchedSymbol.filePath);
    } else if (seedId.includes('::')) {
      const filePart = seedId.split('::')[0]?.trim();
      if (filePart) {
        seedFiles.add(filePart);
      }
    }
  }

  const dbTableBySymbolId = new Map<string, string>();
  const dbKeys = new Set<string>();
  for (const entity of data.dbEntities) {
    const dbKey = `db::${entity.tableName}`;
    dbKeys.add(dbKey);
    if (entity.mappedSymbolId) {
      dbTableBySymbolId.set(entity.mappedSymbolId, dbKey);
    }
  }

  const fileSet = new Set(data.files);
  const nodeKeys = new Set<string>([...data.files, ...coChangeFiles, ...dbKeys]);

  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'LR', nodesep: 36, ranksep: 100 });

  const roleCounts = {
    seed: 0,
    traversed: 0,
    coChange: 0,
    hotspot: 0,
    db: 0,
  };

  const rawNodes: Node[] = Array.from(nodeKeys).map((key) => {
    const isDb = key.startsWith('db::');
    const isSeed = !isDb && seedFiles.has(key);
    const isHotspot = !isDb && hotspotFiles.has(key);
    const isCoChange = !isDb && coChangeFiles.has(key);
    const isTraversed = !isDb && fileSet.has(key);

    if (isDb) {
      roleCounts.db += 1;
    } else {
      if (isSeed) roleCounts.seed += 1;
      else if (isTraversed) roleCounts.traversed += 1;
      if (isCoChange) roleCounts.coChange += 1;
      if (isHotspot) roleCounts.hotspot += 1;
    }

    const tags: string[] = [];
    if (isDb) tags.push('DB');
    if (isSeed) tags.push('SEED');
    else if (isTraversed) tags.push('TRAVERSED');
    if (isCoChange && !isSeed) tags.push('CO-CHANGE');
    if (isHotspot) tags.push('HOTSPOT');

    let background = '#0f172a';
    let border = '1px solid #334155';
    let color = '#e2e8f0';

    if (isDb) {
      background = '#052e16';
      border = '1px solid #10b981';
      color = '#a7f3d0';
    } else if (isSeed && isHotspot) {
      background = '#1e1b4b';
      border = '2px solid #f59e0b';
      color = '#fef3c7';
    } else if (isSeed) {
      background = '#1e1b4b';
      border = '2px solid #6366f1';
      color = '#e0e7ff';
    } else if (isHotspot) {
      background = '#451a03';
      border = '2px solid #f59e0b';
      color = '#fde68a';
    } else if (isCoChange && !isTraversed) {
      background = '#082f49';
      border = '1px solid #38bdf8';
      color = '#bae6fd';
    }

    g.setNode(key, { width: 240, height: 60 });
    return {
      id: key,
      position: { x: 0, y: 0 },
      data: {
        label: tags.length > 0 ? `[${tags.join(' | ')}] ${key}` : key,
      },
      style: {
        background,
        border,
        color,
        borderRadius: 10,
        fontSize: 11,
        padding: 10,
        width: 240,
      },
    };
  });

  const seenEdges = new Set<string>();
  const edges: Edge[] = [];

  for (const edge of data.edges) {
    const sourceKey = toNodeKey(edge.sourceId);
    const mappedTarget = dbTableBySymbolId.get(edge.targetId) ?? edge.targetId;
    const targetKey = toNodeKey(mappedTarget);
    if (!nodeKeys.has(sourceKey) || !nodeKeys.has(targetKey) || sourceKey === targetKey) {
      continue;
    }
    const dedupeKey = `${sourceKey}->${targetKey}:${edge.edgeType}`;
    if (seenEdges.has(dedupeKey)) {
      continue;
    }
    seenEdges.add(dedupeKey);
    g.setEdge(sourceKey, targetKey);
    edges.push({
      id: `impact_edge_${edges.length}`,
      source: sourceKey,
      target: targetKey,
      label: edge.edgeType,
      style: { stroke: edge.edgeType === 'USES_TABLE' ? '#10b981' : '#818cf8' },
      labelStyle: { fill: '#94a3b8', fontSize: 10 },
      labelBgStyle: { fill: '#020617', fillOpacity: 0.85 },
    });
  }

  for (const pair of data.coChangeSuggestions) {
    if (!nodeKeys.has(pair.sourceFile) || !nodeKeys.has(pair.coupledFile)) {
      continue;
    }
    const dedupeKey = `${pair.sourceFile}<->${pair.coupledFile}`;
    if (seenEdges.has(dedupeKey)) {
      continue;
    }
    seenEdges.add(dedupeKey);
    g.setEdge(pair.sourceFile, pair.coupledFile);
    edges.push({
      id: `cochange_${edges.length}`,
      source: pair.sourceFile,
      target: pair.coupledFile,
      animated: true,
      label: `co-change ${pair.confidenceScore.toFixed(2)}`,
      style: { stroke: '#38bdf8', strokeDasharray: '5 5' },
      labelStyle: { fill: '#7dd3fc', fontSize: 10 },
      labelBgStyle: { fill: '#020617', fillOpacity: 0.85 },
    });
  }

  if (rawNodes.length > 0) {
    dagre.layout(g);
  }

  const nodes = rawNodes.map((node) => {
    const pos = g.node(node.id) ?? { x: 0, y: 0 };
    return {
      ...node,
      position: { x: pos.x - 120, y: pos.y - 30 },
    };
  });

  return { nodes, edges, roleCounts };
}

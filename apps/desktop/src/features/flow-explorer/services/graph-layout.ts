import type { Edge, Node } from '@xyflow/react';
import dagre from 'dagre';
import type { BusinessFlowDto, CodeEdgeDto, DbEntityDto } from '@repo-brain/contracts';
import type { FlowGraphLayout, InspectedNodeInfo } from '../types';

const MODULE_GRAPH_MAX_EDGES = 60;

function extractFilePathFromNodeLabel(raw: string): string | null {
  const withoutSymbol = raw.split('::')[0]?.trim() ?? '';
  if (!withoutSymbol || raw.startsWith('db::') || raw.startsWith('route::')) {
    return null;
  }
  if (
    withoutSymbol.includes('/') ||
    /\.(ts|tsx|js|jsx|mjs|cjs|java|prisma|sql)$/i.test(withoutSymbol)
  ) {
    return withoutSymbol;
  }
  return null;
}

function toModuleNodeKey(rawId: string): string {
  if (rawId.startsWith('db::') || rawId.startsWith('route::')) {
    return rawId;
  }
  const filePart = rawId.split('::')[0]?.trim();
  return filePart || rawId;
}

export function resolveFlowNodeVisualStyle(key: string): {
  background: string;
  border: string;
  color: string;
} {
  if (key.startsWith('db::')) {
    return { background: '#052e16', border: '1px solid #10b981', color: '#a7f3d0' };
  }
  if (key.startsWith('route::')) {
    return { background: '#1e1b4b', border: '1px solid #818cf8', color: '#e0e7ff' };
  }
  return { background: '#0f172a', border: '1px solid #334155', color: '#e2e8f0' };
}

/** Resolve a graph node ID or label into a file, DB entity, or generic inspector payload. */
export function resolveInspectedNode(
  nodeId: string,
  label: string,
  dbEntities: DbEntityDto[],
): InspectedNodeInfo {
  const normalizedTable = label.startsWith('db::') ? label.slice(4) : label;
  const matchedDb = dbEntities.find(
    (entity) =>
      entity.tableName.toLowerCase() === normalizedTable.toLowerCase() ||
      entity.mappedSymbolId === label,
  );
  if (matchedDb) {
    return {
      id: nodeId,
      label,
      kind: 'db',
      dbEntity: matchedDb,
    };
  }

  const filePath = extractFilePathFromNodeLabel(label);
  if (filePath) {
    return {
      id: nodeId,
      label,
      kind: 'file',
      filePath,
    };
  }

  return {
    id: nodeId,
    label,
    kind: 'other',
  };
}

/** Build a Dagre layout representing a single ordered Business Flow. */
export function buildFlowDagreLayout(flow: BusinessFlowDto | undefined): FlowGraphLayout {
  if (!flow || flow.pathNodes.length === 0) {
    return { nodes: [], edges: [] };
  }

  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'LR', nodesep: 40, ranksep: 90 });

  const rawNodes: Node[] = flow.pathNodes.map((path, idx) => {
    const id = `node_${idx}`;
    const baseStyle = resolveFlowNodeVisualStyle(path);
    g.setNode(id, { width: 220, height: 60 });
    return {
      id,
      position: { x: 0, y: 0 },
      data: { label: path },
      style: {
        ...baseStyle,
        border: idx === 0 ? '1px solid #6366f1' : baseStyle.border,
        borderRadius: 10,
        fontSize: 12,
        padding: 10,
        width: 220,
      },
    };
  });

  const rawEdges: Edge[] = [];
  for (let i = 0; i < flow.pathNodes.length - 1; i++) {
    const source = `node_${i}`;
    const target = `node_${i + 1}`;
    g.setEdge(source, target);
    rawEdges.push({
      id: `edge_${i}`,
      source,
      target,
      animated: true,
      style: { stroke: '#818cf8' },
    });
  }

  dagre.layout(g);

  const nodes = rawNodes.map((node) => {
    const pos = g.node(node.id) ?? { x: 0, y: 0 };
    return {
      ...node,
      position: { x: pos.x - 110, y: pos.y - 30 },
    };
  });

  return { nodes, edges: rawEdges };
}

/** Build a Dagre layout representing module-to-module and module-to-DB edges. */
export function buildModuleGraphLayout(
  codeEdges: CodeEdgeDto[],
  dbEntities: DbEntityDto[],
): FlowGraphLayout {
  if (codeEdges.length === 0 && dbEntities.length === 0) {
    return { nodes: [], edges: [] };
  }

  const mappedDbBySymbolId = new Map<string, string>();
  for (const entity of dbEntities) {
    if (entity.mappedSymbolId) {
      mappedDbBySymbolId.set(entity.mappedSymbolId, `db::${entity.tableName}`);
    }
  }

  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'LR', nodesep: 36, ranksep: 100 });

  const nodeKeys = new Set<string>();
  const dedupedEdges: Array<{ id: string; source: string; target: string; label: string }> = [];
  const seenEdgeKeys = new Set<string>();

  for (const edge of codeEdges) {
    if (dedupedEdges.length >= MODULE_GRAPH_MAX_EDGES) {
      break;
    }
    const sourceKey = toModuleNodeKey(edge.sourceId);
    const mappedTarget = mappedDbBySymbolId.get(edge.targetId) ?? edge.targetId;
    const targetKey = toModuleNodeKey(mappedTarget);

    if (sourceKey === targetKey) {
      continue;
    }

    const isInternalOrTyped =
      targetKey.includes('/') ||
      targetKey.startsWith('db::') ||
      targetKey.startsWith('route::') ||
      edge.edgeType === 'USES_TABLE';
    if (!isInternalOrTyped) {
      continue;
    }

    const dedupeKey = `${sourceKey}->${targetKey}:${edge.edgeType}`;
    if (seenEdgeKeys.has(dedupeKey)) {
      continue;
    }
    seenEdgeKeys.add(dedupeKey);

    nodeKeys.add(sourceKey);
    nodeKeys.add(targetKey);
    dedupedEdges.push({
      id: `mod_edge_${dedupedEdges.length}`,
      source: sourceKey,
      target: targetKey,
      label: edge.edgeType,
    });
  }

  for (const entity of dbEntities) {
    const dbKey = `db::${entity.tableName}`;
    nodeKeys.add(dbKey);
    for (const rel of entity.relations) {
      const targetDbKey = `db::${rel.targetTable}`;
      nodeKeys.add(targetDbKey);
      const dedupeKey = `${dbKey}->${targetDbKey}:${rel.kind}`;
      if (!seenEdgeKeys.has(dedupeKey) && dedupedEdges.length < MODULE_GRAPH_MAX_EDGES) {
        seenEdgeKeys.add(dedupeKey);
        dedupedEdges.push({
          id: `db_rel_${dedupedEdges.length}`,
          source: dbKey,
          target: targetDbKey,
          label: rel.kind,
        });
      }
    }
  }

  if (nodeKeys.size === 0) {
    return { nodes: [], edges: [] };
  }

  const rawNodes: Node[] = Array.from(nodeKeys).map((key) => {
    g.setNode(key, { width: 220, height: 56 });
    const style = resolveFlowNodeVisualStyle(key);
    return {
      id: key,
      position: { x: 0, y: 0 },
      data: { label: key },
      style: {
        ...style,
        borderRadius: 10,
        fontSize: 11,
        padding: 10,
        width: 220,
      },
    };
  });

  const edges: Edge[] = dedupedEdges.map((edge) => {
    g.setEdge(edge.source, edge.target);
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      label: edge.label,
      style: { stroke: edge.label === 'USES_TABLE' ? '#10b981' : '#64748b' },
      labelStyle: { fill: '#94a3b8', fontSize: 10 },
      labelBgStyle: { fill: '#020617', fillOpacity: 0.85 },
    };
  });

  dagre.layout(g);

  const nodes = rawNodes.map((node) => {
    const pos = g.node(node.id) ?? { x: 0, y: 0 };
    return {
      ...node,
      position: { x: pos.x - 110, y: pos.y - 28 },
    };
  });

  return { nodes, edges };
}

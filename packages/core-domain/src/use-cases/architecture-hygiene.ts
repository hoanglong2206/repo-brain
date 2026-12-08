import type { CodeEdge, ConflictItem, FileNode, SymbolNode } from '../entities/graph.js';
import type { ArchitecturalGuardrail, ArchitectureHygieneSummary } from '../entities/knowledge.js';

const LEGACY_PATH_RE = /(?:^|\/)(?:legacy|deprecated|archive|__deprecated__|old)(?:\/|$)/i;
const LEGACY_FILE_RE = /(?:\.(?:old|bak|deprecated|legacy)|-(?:old|deprecated|legacy))\.[a-z0-9]+$/i;
const BARREL_FILE_RE = /(?:^|\/)index\.[a-z]+$/i;
const DB_OR_MIGRATION_PATH_RE = /(?:^|\/)(?:migrations?|prisma|changelog|db\/seed)/i;

const DEPRECATED_PATTERN_TAGS = new Set(['ui:react-class', 'validation:legacy']);

export interface DetectAutoLegacyInput {
  files: FileNode[];
  symbols: SymbolNode[];
  edges: CodeEdge[];
  fileRecencyScores?: Record<string, number>;
  filePatternTags?: Map<string, string[]>;
}

export interface AutoLegacyDetectionResult {
  files: FileNode[];
  isolatedPaths: string[];
  reasonByPath: Map<string, string>;
}

function extractFileFromNodeId(nodeId: string): string | null {
  if (!nodeId || nodeId.startsWith('db::') || nodeId.startsWith('route::')) {
    return null;
  }
  const idx = nodeId.indexOf('::');
  return (idx >= 0 ? nodeId.slice(0, idx) : nodeId).replace(/\\/g, '/');
}

export function classifyAutoLegacyFile(
  file: FileNode,
  context: {
    incomingFilesCount: number;
    hasRouteSymbol: boolean;
    recencyScore: number;
    patternTags: string[];
  },
): string | null {
  const normPath = file.path.replace(/\\/g, '/');

  if (file.isLegacy) {
    return 'Marked as legacy_ignore';
  }

  if (
    file.roleTag === 'test' ||
    file.roleTag === 'config' ||
    DB_OR_MIGRATION_PATH_RE.test(normPath) ||
    normPath.endsWith('.sql') ||
    normPath.endsWith('.prisma')
  ) {
    return null;
  }

  if (LEGACY_PATH_RE.test(normPath) || LEGACY_FILE_RE.test(normPath)) {
    return 'Path or filename indicates legacy/deprecated/backup artifact';
  }

  if (
    context.hasRouteSymbol ||
    file.roleTag === 'controller' ||
    file.roleTag === 'ui' ||
    BARREL_FILE_RE.test(normPath)
  ) {
    return null;
  }

  const hasDeprecatedTag = context.patternTags.some((tag) => DEPRECATED_PATTERN_TAGS.has(tag));
  if (context.incomingFilesCount === 0 && hasDeprecatedTag) {
    return 'Unreferenced module using deprecated pattern';
  }

  if (context.incomingFilesCount === 0 && context.recencyScore < 0.25) {
    return 'Unreferenced stale module (0 incoming edges, low recency)';
  }

  return null;
}

export function detectAutoLegacyFiles(input: DetectAutoLegacyInput): AutoLegacyDetectionResult {
  const incomingByFile = new Map<string, Set<string>>();
  for (const edge of input.edges) {
    if (edge.edgeType !== 'IMPORTS' && edge.edgeType !== 'CALLS' && edge.edgeType !== 'IMPLEMENTS') {
      continue;
    }
    const srcFile = extractFileFromNodeId(edge.sourceId);
    const dstFile = extractFileFromNodeId(edge.targetId);
    if (!srcFile || !dstFile || srcFile === dstFile) continue;
    const set = incomingByFile.get(dstFile) ?? new Set<string>();
    set.add(srcFile);
    incomingByFile.set(dstFile, set);
  }

  const routeFiles = new Set<string>(
    input.symbols.filter((s) => s.kind === 'route').map((s) => s.filePath.replace(/\\/g, '/')),
  );

  const reasonByPath = new Map<string, string>();
  const isolatedPaths: string[] = [];

  const updatedFiles = input.files.map((file) => {
    const normPath = file.path.replace(/\\/g, '/');
    const incomingFilesCount = incomingByFile.get(normPath)?.size ?? 0;
    const recencyScore = input.fileRecencyScores?.[file.path] ?? input.fileRecencyScores?.[normPath] ?? 0.5;
    const patternTags = input.filePatternTags?.get(file.path) ?? input.filePatternTags?.get(normPath) ?? [];

    const reason = classifyAutoLegacyFile(file, {
      incomingFilesCount,
      hasRouteSymbol: routeFiles.has(normPath),
      recencyScore,
      patternTags,
    });

    if (!reason) {
      return file;
    }

    reasonByPath.set(file.path, reason);
    isolatedPaths.push(file.path);
    return file.isLegacy ? file : { ...file, isLegacy: true };
  });

  return {
    files: updatedFiles,
    isolatedPaths,
    reasonByPath,
  };
}

export function autoResolveConflicts(
  conflicts: ConflictItem[],
  existingConflicts: ConflictItem[] = [],
): ConflictItem[] {
  const existingMap = new Map(existingConflicts.map((c) => [c.id, c]));

  return conflicts.map((conflict) => {
    const previous = existingMap.get(conflict.id);
    if (previous && previous.resolution !== 'pending' && conflict.resolution === 'pending') {
      return { ...conflict, resolution: previous.resolution };
    }
    if (conflict.resolution !== 'pending') {
      return conflict;
    }

    if (
      conflict.id === 'conflict_react_component_style' ||
      conflict.id === 'conflict_validation_library'
    ) {
      const modernWins =
        conflict.dominantPattern.includes('Hooks') || conflict.dominantPattern.includes('Zod');
      if (modernWins) {
        return { ...conflict, resolution: 'mark_legacy_ignore' };
      }
    }

    const domCount = conflict.dominantFiles.length;
    const legCount = conflict.legacyFiles.length;
    const total = Math.max(1, domCount + legCount);
    const shareDelta = Math.abs(domCount - legCount) / total;
    const recencyDelta = conflict.recencyScoreDominant - conflict.recencyScoreLegacy;
    const weightedDelta = Math.abs(recencyDelta * 0.65 + shareDelta * 0.35);

    if (domCount >= Math.max(1, Math.ceil(legCount * 1.4)) || weightedDelta >= 0.12) {
      return { ...conflict, resolution: 'adopt_dominant' };
    }

    return { ...conflict, resolution: 'keep_both' };
  });
}

export function buildArchitecturalGuardrails(conflicts: ConflictItem[]): ArchitecturalGuardrail[] {
  return conflicts
    .filter((c) => c.resolution === 'adopt_dominant' || c.resolution === 'mark_legacy_ignore')
    .map((c) => ({
      id: c.id,
      category: c.category,
      preferredPattern: c.dominantPattern,
      avoidPattern: c.legacyPattern,
      rationale: `Auto-adopted "${c.dominantPattern}" over "${c.legacyPattern}" (recency ${c.recencyScoreDominant} vs ${c.recencyScoreLegacy}). Avoid copying legacy pattern into new code.`,
      resolution: c.resolution,
      legacyFilesSample: c.legacyFiles.slice(0, 6),
    }));
}

export function buildArchitectureHygieneSummary(params: {
  files: FileNode[];
  conflicts: ConflictItem[];
  reasonByPath?: Map<string, string>;
  generatedAt?: string;
}): ArchitectureHygieneSummary {
  const isolatedLegacyFiles = params.files
    .filter((f) => f.isLegacy)
    .map((f) => ({
      path: f.path,
      reason: params.reasonByPath?.get(f.path) ?? 'Auto-isolated legacy/deprecated module',
    }))
    .sort((a, b) => a.path.localeCompare(b.path));

  const guardrails = buildArchitecturalGuardrails(params.conflicts);
  const autoResolvedConflictsCount = params.conflicts.filter((c) => c.resolution !== 'pending').length;

  return {
    autoResolvedConflictsCount,
    autoIsolatedLegacyFilesCount: isolatedLegacyFiles.length,
    isolatedLegacyFiles: isolatedLegacyFiles.slice(0, 40),
    guardrails,
    generatedAt: params.generatedAt ?? new Date().toISOString(),
  };
}

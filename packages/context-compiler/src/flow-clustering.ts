import type {
  BusinessFlow,
  CoChangePair,
  ContextPackInput,
  DbEntity,
  FileNode,
  SymbolNode,
} from '@repo-brain/core-domain';

export interface EndpointDispatchEntry {
  flowName: string;
  entryLabel: string;
  handlerRef: string;
  pathSummary: string;
}

export interface CanonicalChainCluster {
  chainDisplay: string;
  flowCount: number;
  endpoints: EndpointDispatchEntry[];
  tables: string[];
  isExtended: boolean;
}

export interface FeatureClusterSummary {
  featureKey: string;
  shardFileName: string;
  flowsCount: number;
  keywords: string[];
  controllersOrUi: string[];
  services: string[];
  repos: string[];
  tables: string[];
  linkedTests: string[];
  hotspots: Array<{ filePath: string; hotspotScore: number }>;
  coChanges: Array<{ fileA: string; fileB: string; confidenceScore: number }>;
  clusters: CanonicalChainCluster[];
  signatures: Array<{ fileName: string; kind: string; signature: string; lineSpan: string }>;
  relatedDbEntities: DbEntity[];
}

const ROUTE_NOISE_SEGMENTS = new Set([
  'api',
  'v1',
  'v2',
  'v3',
  'corp',
  'mobile',
  'web',
  'admin',
  'public',
  'internal',
  'external',
]);

const GENERIC_UI_DOMAINS = new Set([
  'src',
  'app',
  'apps',
  'component',
  'components',
  'feature',
  'features',
  'screen',
  'screens',
  'page',
  'pages',
  'ui',
  'shared',
  'common',
  'core',
  'views',
]);

const UI_SUFFIX_NOISE_RE =
  /(Props|Screen|Page|Modal|Dialog|Card|Section|Toolbar|Controls|Svg|Panel)$/i;

function normalizeFeatureSlug(raw: string): string {
  const trimmed = raw.trim();
  const stripped = trimmed.replace(UI_SUFFIX_NOISE_RE, '') || trimmed;
  return stripped.toLowerCase();
}

function singularStem(key: string): string {
  if (key.length > 3 && key.endsWith('ies')) return `${key.slice(0, -3)}y`;
  if (key.length > 3 && /(ses|xes|ches|shes)$/.test(key)) return key.slice(0, -2);
  if (key.length > 3 && key.endsWith('s') && !key.endsWith('ss')) return key.slice(0, -1);
  return key;
}

export function extractFeatureKey(flow: BusinessFlow): string {
  const routeMatch = /^(?:API Flow:\s*|Background Flow:\s*|Event Flow:\s*)?(?:GET|POST|PUT|DELETE|PATCH|REQUEST|CRON|EVENT)\s+([^\s]+)/i.exec(
    flow.name,
  );
  if (routeMatch?.[1]) {
    const segments = routeMatch[1]
      .split('/')
      .map((s) => s.trim())
      .filter((s) => Boolean(s) && !s.startsWith('{') && !s.startsWith(':'));
    const meaningful = segments.find((s) => !ROUTE_NOISE_SEGMENTS.has(s.toLowerCase()));
    if (meaningful) return meaningful.toLowerCase();
  }

  if (flow.name.startsWith('UI Flow:')) {
    const firstFile = flow.pathNodes.find(
      (n) => !n.startsWith('route::') && !n.startsWith('db::'),
    );
    if (firstFile) {
      const parts = firstFile.replace(/\\/g, '/').split('/').filter(Boolean);
      const featuresIdx = parts.findIndex((p) => p.toLowerCase() === 'features');
      if (featuresIdx >= 0 && parts[featuresIdx + 1] && !parts[featuresIdx + 1]!.includes('.')) {
        return parts[featuresIdx + 1]!.toLowerCase();
      }
      const componentsIdx = parts.findIndex(
        (p) => p.toLowerCase() === 'components' || p.toLowerCase() === 'component',
      );
      if (componentsIdx >= 0) {
        const nextSeg = parts[componentsIdx + 1];
        if (!nextSeg || nextSeg.includes('.') || GENERIC_UI_DOMAINS.has(nextSeg.toLowerCase())) {
          return 'ui-components';
        }
        return normalizeFeatureSlug(nextSeg);
      }
    }

    const domainNormalized = normalizeFeatureSlug(flow.domain);
    if (domainNormalized && !GENERIC_UI_DOMAINS.has(domainNormalized)) {
      return domainNormalized;
    }

    const raw = flow.name.replace(/^UI Flow:\s*/i, '').trim();
    return normalizeFeatureSlug(raw) || flow.domain || 'ui';
  }

  return normalizeFeatureSlug(flow.domain || 'core') || 'core';
}

function toSafeSlug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'core';
}

export function buildFeatureClusters(input: ContextPackInput): FeatureClusterSummary[] {
  const fileByPath = new Map<string, FileNode>(
    (input.files ?? []).map((f) => [f.path.replace(/\\/g, '/'), f]),
  );
  const testFiles = (input.files ?? []).filter((f) => f.roleTag === 'test');
  const symbolsById = new Map<string, SymbolNode>(
    (input.symbols ?? []).map((s) => [s.id, s]),
  );
  const symbolsByFile = new Map<string, SymbolNode[]>();
  for (const sym of input.symbols ?? []) {
    const norm = sym.filePath.replace(/\\/g, '/');
    const list = symbolsByFile.get(norm) ?? [];
    list.push(sym);
    symbolsByFile.set(norm, list);
  }
  const dbByLowerTable = new Map<string, DbEntity>();
  for (const entity of input.dbEntities ?? []) {
    dbByLowerTable.set(entity.tableName.toLowerCase(), entity);
  }

  const rawGroups = new Map<string, BusinessFlow[]>();
  for (const flow of input.businessFlows) {
    const flowFiles = flow.pathNodes.filter((n) => !n.startsWith('db::') && !n.startsWith('route::'));
    const allLegacy =
      flowFiles.length > 0 &&
      flowFiles.every((n) => fileByPath.get(n.replace(/\\/g, '/'))?.isLegacy);
    if (allLegacy) continue;

    const key = extractFeatureKey(flow);
    const list = rawGroups.get(key) ?? [];
    list.push(flow);
    rawGroups.set(key, list);
  }

  // Merge singular/plural duplicates (e.g. 'order' + 'orders') into the larger group
  const flowsByFeature = new Map<string, BusinessFlow[]>();
  const stemToKey = new Map<string, string>();
  const sortedKeys = [...rawGroups.entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  );
  for (const [key, list] of sortedKeys) {
    const stem = singularStem(key);
    const canonicalKey = stemToKey.get(stem) ?? key;
    stemToKey.set(stem, canonicalKey);
    const target = flowsByFeature.get(canonicalKey) ?? [];
    target.push(...list);
    flowsByFeature.set(canonicalKey, target);
  }

  const summaries: FeatureClusterSummary[] = [];
  for (const [featureKey, group] of flowsByFeature.entries()) {
    const keywords = new Set<string>([featureKey]);
    const controllersOrUi = new Set<string>();
    const services = new Set<string>();
    const repos = new Set<string>();
    const tables = new Set<string>();
    const featureFiles = new Set<string>();

    const chainGroups = new Map<
      string,
      { nodes: string[]; endpoints: EndpointDispatchEntry[]; tables: Set<string> }
    >();

    for (const flow of group) {
      keywords.add(flow.domain.toLowerCase());
      const cleanName = flow.name.replace(
        /^(API Flow:|UI Flow:|Background Flow:|Event Flow:)\s*/i,
        '',
      );
      for (const seg of cleanName.split(/[\s/{}:]+/)) {
        const lower = seg.trim().toLowerCase();
        if (lower.length >= 3 && !ROUTE_NOISE_SEGMENTS.has(lower)) {
          keywords.add(lower);
        }
      }

      const chainFiles: string[] = [];
      const flowTables = new Set<string>();
      for (const node of flow.pathNodes) {
        if (node.startsWith('route::')) continue;
        if (node.startsWith('db::')) {
          const tbl = node.slice(4);
          tables.add(tbl);
          flowTables.add(tbl);
          keywords.add(tbl.toLowerCase());
          continue;
        }
        const normNode = node.replace(/\\/g, '/');
        featureFiles.add(normNode);
        chainFiles.push(normNode);

        const shortName = normNode.split('/').pop() ?? normNode;
        if (/(Controller|Route|Screen|Page|App\.tsx|Explorer|Workspace)/i.test(shortName)) {
          controllersOrUi.add(shortName);
        } else if (/(Repository|Repo|Dao|Prisma)/i.test(shortName)) {
          repos.add(shortName);
        } else {
          services.add(shortName);
        }
      }

      const entrySym = flow.entryPointId ? symbolsById.get(flow.entryPointId) : undefined;
      const primaryFile = chainFiles[0] ?? entrySym?.filePath ?? '';
      const primaryShort = primaryFile ? primaryFile.split('/').pop() ?? primaryFile : '';
      const handlerRef = entrySym
        ? `${primaryShort || entrySym.filePath}::${entrySym.name} (L${entrySym.startLine}-${entrySym.endLine})`
        : primaryShort || '-';

      const canonicalSteps = [
        ...chainFiles.map((fp) => fp.split('/').pop() ?? fp),
        ...[...flowTables].sort().map((t) => `db::${t}`),
      ];
      const chainKey = canonicalSteps.join(' -> ') || cleanName;
      const existingCluster = chainGroups.get(chainKey);
      const endpointItem: EndpointDispatchEntry = {
        flowName: flow.name,
        entryLabel: cleanName,
        handlerRef,
        pathSummary: flow.pathNodes.join(' -> '),
      };
      if (existingCluster) {
        existingCluster.endpoints.push(endpointItem);
        for (const tbl of flowTables) existingCluster.tables.add(tbl);
      } else {
        chainGroups.set(chainKey, {
          nodes: canonicalSteps,
          endpoints: [endpointItem],
          tables: flowTables,
        });
      }
    }

    const sortedGroups = [...chainGroups.entries()].sort(
      (a, b) => b[1].endpoints.length - a[1].endpoints.length || a[0].length - b[0].length,
    );
    const primaryCount = sortedGroups[0]?.[1].endpoints.length ?? 0;
    const clusters: CanonicalChainCluster[] = sortedGroups.map(([chainDisplay, val], idx) => ({
      chainDisplay,
      flowCount: val.endpoints.length,
      endpoints: val.endpoints,
      tables: [...val.tables].sort(),
      isExtended: idx > 0 && val.endpoints.length < primaryCount && val.nodes.length >= 4,
    }));

    const featureStemSet = new Set<string>([toSafeSlug(featureKey)]);
    for (const fp of featureFiles) {
      const base = (fp.split('/').pop() ?? fp)
        .replace(/\.(ts|tsx|js|jsx|java|py|go)$/i, '')
        .replace(/(Controller|Service|ServiceImpl|Impl|Repository|Dao)$/i, '')
        .toLowerCase();
      if (base.length >= 3) featureStemSet.add(base);
    }

    const linkedTests = testFiles
      .filter((tf) => {
        const lower = tf.path.toLowerCase();
        for (const stem of featureStemSet) {
          if (lower.includes(stem)) return true;
        }
        return false;
      })
      .map((tf) => tf.path)
      .slice(0, 6);

    const hotspots: Array<{ filePath: string; hotspotScore: number }> = [];
    for (const fp of featureFiles) {
      const fNode = fileByPath.get(fp);
      if (fNode && fNode.hotspotScore >= 0.35) {
        hotspots.push({ filePath: fp, hotspotScore: fNode.hotspotScore });
      }
    }
    hotspots.sort((a, b) => b.hotspotScore - a.hotspotScore);

    const coChanges: Array<{ fileA: string; fileB: string; confidenceScore: number }> = [];
    for (const pair of (input.strongCoChanges ?? []) as CoChangePair[]) {
      if (featureFiles.has(pair.fileA) || featureFiles.has(pair.fileB)) {
        coChanges.push({
          fileA: pair.fileA,
          fileB: pair.fileB,
          confidenceScore: pair.confidenceScore,
        });
      }
    }
    coChanges.sort((a, b) => b.confidenceScore - a.confidenceScore);

    const signatures: FeatureClusterSummary['signatures'] = [];
    for (const fp of featureFiles) {
      for (const sym of symbolsByFile.get(fp) ?? []) {
        if (!sym.exported && sym.kind !== 'route') continue;
        signatures.push({
          fileName: fp.split('/').pop() ?? fp,
          kind: sym.kind,
          signature: sym.signature,
          lineSpan: `L${sym.startLine}-${sym.endLine}`,
        });
      }
    }

    const relatedDbEntities: DbEntity[] = [];
    for (const tbl of tables) {
      const matched =
        dbByLowerTable.get(tbl.toLowerCase()) ??
        dbByLowerTable.get((tbl.split('.').pop() ?? tbl).toLowerCase());
      if (matched) relatedDbEntities.push(matched);
    }

    summaries.push({
      featureKey,
      shardFileName: `features/${toSafeSlug(featureKey)}.md`,
      flowsCount: group.length,
      keywords: [...keywords].slice(0, 10),
      controllersOrUi: [...controllersOrUi],
      services: [...services],
      repos: [...repos],
      tables: [...tables],
      linkedTests,
      hotspots: hotspots.slice(0, 4),
      coChanges: coChanges.slice(0, 4),
      clusters,
      signatures: signatures.slice(0, 14),
      relatedDbEntities,
    });
  }

  return summaries;
}

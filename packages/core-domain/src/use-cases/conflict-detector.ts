import type { ConflictCategory, ConflictItem, ConflictResolution } from '../entities/graph.js';

interface ConflictRulePair {
  id: string;
  category: ConflictCategory;
  title: string;
  description: string;
  tagA: string;
  labelA: string;
  tagB: string;
  labelB: string;
}

const COMPETING_PATTERNS: readonly ConflictRulePair[] = [
  {
    id: 'conflict_api_http_client',
    category: 'api-style',
    title: 'Mixed HTTP client patterns (axios vs raw fetch)',
    description:
      'Repository mixes axios client calls and raw fetch() calls across modules.',
    tagA: 'http:axios',
    labelA: 'Axios client instance',
    tagB: 'http:fetch',
    labelB: 'Direct fetch() calls',
  },
  {
    id: 'conflict_state_management',
    category: 'state-management',
    title: 'Competing client state management libraries',
    description:
      'Repository uses both Zustand stores and Redux/Redux Toolkit.',
    tagA: 'state:zustand',
    labelA: 'Zustand stores',
    tagB: 'state:redux',
    labelB: 'Redux / RTK stores',
  },
  {
    id: 'conflict_db_access_layer',
    category: 'architecture',
    title: 'Mixed ORM and raw SQL driver usage',
    description:
      'Repository mixes ORM/query builder (Drizzle/Prisma) and direct raw SQL driver calls.',
    tagA: 'db:orm',
    labelA: 'Typed ORM (Drizzle / Prisma / JPA)',
    tagB: 'db:raw-sql',
    labelB: 'Raw SQL driver calls',
  },
  {
    id: 'conflict_react_component_style',
    category: 'architecture',
    title: 'Mixed React class components and functional hooks',
    description:
      'UI codebase contains both legacy React class components and modern functional components.',
    tagA: 'ui:react-hooks',
    labelA: 'Functional React components with Hooks',
    tagB: 'ui:react-class',
    labelB: 'Legacy React.Component class components',
  },
  {
    id: 'conflict_validation_library',
    category: 'architecture',
    title: 'Mixed runtime schema validation libraries',
    description:
      'Repository mixes Zod schemas with legacy validation libraries (Yup/Joi).',
    tagA: 'validation:zod',
    labelA: 'Zod schemas',
    tagB: 'validation:legacy',
    labelB: 'Yup / Joi validation',
  },
];

export interface DetectConflictsInput {
  filePatternTags: Map<string, string[]>;
  fileRecencyScores: Record<string, number>;
  gitConflicts: ConflictItem[];
  existingConflicts: ConflictItem[];
}

export function detectMultiCategoryConflicts(input: DetectConflictsInput): ConflictItem[] {
  const existingResolutionMap = new Map<string, ConflictResolution>(
    input.existingConflicts.map((c) => [c.id, c.resolution]),
  );

  const filesByTag = new Map<string, string[]>();
  for (const [filePath, tags] of input.filePatternTags.entries()) {
    for (const tag of tags) {
      const list = filesByTag.get(tag) ?? [];
      list.push(filePath);
      filesByTag.set(tag, list);
    }
  }

  const results: ConflictItem[] = input.gitConflicts.map((c) => ({
    ...c,
    resolution: existingResolutionMap.get(c.id) ?? c.resolution,
  }));

  const avgRecency = (paths: string[]): number => {
    if (paths.length === 0) return 0;
    const sum = paths.reduce((acc, p) => acc + (input.fileRecencyScores[p] ?? 0.5), 0);
    return Number((sum / paths.length).toFixed(2));
  };

  for (const rule of COMPETING_PATTERNS) {
    const filesA = Array.from(new Set(filesByTag.get(rule.tagA) ?? [])).sort();
    const filesB = Array.from(new Set(filesByTag.get(rule.tagB) ?? [])).sort();

    if (filesA.length === 0 || filesB.length === 0) continue;

    const recencyA = avgRecency(filesA);
    const recencyB = avgRecency(filesB);
    const total = filesA.length + filesB.length;
    const scoreA = recencyA * 0.65 + (filesA.length / total) * 0.35;
    const scoreB = recencyB * 0.65 + (filesB.length / total) * 0.35;
    const aDominates = scoreA >= scoreB;

    results.push({
      id: rule.id,
      category: rule.category,
      title: rule.title,
      description: rule.description,
      dominantPattern: aDominates ? rule.labelA : rule.labelB,
      legacyPattern: aDominates ? rule.labelB : rule.labelA,
      dominantFiles: (aDominates ? filesA : filesB).slice(0, 15),
      legacyFiles: (aDominates ? filesB : filesA).slice(0, 15),
      recencyScoreDominant: aDominates ? recencyA : recencyB,
      recencyScoreLegacy: aDominates ? recencyB : recencyA,
      resolution: existingResolutionMap.get(rule.id) ?? 'pending',
    });
  }

  return results;
}

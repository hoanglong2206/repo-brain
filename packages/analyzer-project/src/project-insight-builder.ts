import type {
  DirectoryMap,
  TechnologyProfile,
  VerificationProfileItem,
} from '@repo-brain/core-domain';
import type { DependencyInventory } from './dependency-inventory-analyzer.js';

export type ProjectInsightCategory =
  'analysis-coverage' | 'dependency-health' | 'documentation' | 'structure' | 'verification';
export type ProjectInsightPriority = 'high' | 'medium' | 'low';

export interface ProjectInsight {
  id: string;
  category: ProjectInsightCategory;
  priority: ProjectInsightPriority;
  title: string;
  rationale: string;
  actions: string[];
  evidencePaths: string[];
  confidence: number;
}

export interface ProjectInsightInput {
  technologyProfile: TechnologyProfile | null;
  directoryMap: DirectoryMap;
  domainGlossary: Record<string, string>;
  businessFlowsCount: number;
  verificationProfiles: VerificationProfileItem[];
  dependencyInventory?: DependencyInventory | null;
}

const PRIORITY_ORDER: Record<ProjectInsightPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export class ProjectInsightBuilder {
  build(input: ProjectInsightInput): ProjectInsight[] {
    const insights: ProjectInsight[] = [];

    for (const finding of input.technologyProfile?.findings ?? []) {
      if (finding.category !== 'language' || finding.parserSupported !== false) continue;

      insights.push({
        id: `unsupported-language:${finding.name}`,
        category: 'analysis-coverage',
        priority: 'medium',
        title: `Limited code analysis for ${finding.name}`,
        rationale: `Repo Brain detected ${finding.name}, but its AST parser does not currently support this language. Technology detection remains available, while symbol and relationship analysis may be incomplete.`,
        actions: [
          `Add or enable an AST extractor for ${finding.name} to improve structural analysis.`,
        ],
        evidencePaths: finding.evidencePaths,
        confidence: finding.confidence,
      });
    }

    for (const directory of input.directoryMap.directories) {
      if (
        directory.path === '.' ||
        directory.directFileCount === 0 ||
        (directory.purposeCategory !== 'unknown' && directory.confidence >= 0.5)
      ) {
        continue;
      }

      insights.push({
        id: `unknown-directory:${directory.path}`,
        category: 'structure',
        priority: 'low',
        title: `Clarify the purpose of ${directory.path}`,
        rationale: `The directory map could not confidently identify this folder's responsibility (${Math.round(directory.confidence * 100)}% classification confidence).`,
        actions: [
          `Add a short README.md or improve the folder naming to explain ${directory.path}.`,
        ],
        evidencePaths: directory.evidencePaths,
        confidence: 1 - directory.confidence,
      });
    }

    const hasVerificationCommands = input.verificationProfiles.some((profile) =>
      Object.values(profile.commands).some((command) => Boolean(command?.trim())),
    );
    if (!hasVerificationCommands) {
      insights.push({
        id: 'missing-verification-commands',
        category: 'verification',
        priority: 'medium',
        title: 'No verification commands captured',
        rationale:
          'Repo Brain has no verification commands recorded for this project. This does not imply that the project has no tests or quality checks.',
        actions: [
          'Record the existing lint, typecheck, test, and build commands in a verification profile, then compile the Context Pack.',
        ],
        evidencePaths: [],
        confidence: 1,
      });
    }

    if (input.businessFlowsCount > 0 && Object.keys(input.domainGlossary).length === 0) {
      insights.push({
        id: 'missing-domain-glossary',
        category: 'documentation',
        priority: 'low',
        title: 'Document core domain terms',
        rationale: `Repo Brain has recorded ${input.businessFlowsCount} business flow(s), but no domain glossary entries are available to explain the project's key terms.`,
        actions: [
          'Add definitions for the core domain terms to the project glossary and recompile the Context Pack.',
        ],
        evidencePaths: [],
        confidence: 1,
      });
    }

    const dependencyDeclarations = new Map<string, Map<string, Set<string>>>();
    for (const dependency of input.dependencyInventory?.dependencies ?? []) {
      if (dependency.specKind !== 'semver') continue;
      const byManifest =
        dependencyDeclarations.get(dependency.name) ?? new Map<string, Set<string>>();
      const versions = byManifest.get(dependency.manifestPath) ?? new Set<string>();
      versions.add(dependency.declaredVersion);
      byManifest.set(dependency.manifestPath, versions);
      dependencyDeclarations.set(dependency.name, byManifest);
    }

    for (const [name, declarations] of dependencyDeclarations) {
      if (declarations.size < 2) continue;
      const versions = new Set(
        [...declarations.values()].flatMap((manifestVersions) => [...manifestVersions]),
      );
      if (versions.size < 2) continue;
      const evidencePaths = [...declarations.keys()].sort((left, right) =>
        left.localeCompare(right),
      );
      insights.push({
        id: `dependency-range-mismatch:${name}`,
        category: 'dependency-health',
        priority: 'medium',
        title: `Review declared ranges for ${name}`,
        rationale: `The same dependency is declared with different version ranges across ${evidencePaths.length} manifests (${[...versions].sort().join(', ')}). These differences may be intentional, but should be reviewed for workspace compatibility.`,
        actions: [
          'Check whether the package ranges should be aligned across workspaces; keep intentional differences when required.',
        ],
        evidencePaths,
        confidence: 0.9,
      });
    }

    return insights.sort(
      (left, right) =>
        PRIORITY_ORDER[left.priority] - PRIORITY_ORDER[right.priority] ||
        left.id.localeCompare(right.id),
    );
  }
}

import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type {
  BusinessCapabilitiesBuilder,
  BusinessFlow,
  DbEntity,
  ProjectBusinessCapabilities,
  ProjectCapabilityItem,
  TechnologyProfile,
} from '@repo-brain/core-domain';

export interface ProjectCapabilityAnalyzerInput {
  projectName: string;
  technologyProfile?: TechnologyProfile;
  flows: BusinessFlow[];
  dbEntities: DbEntity[];
  dependencyNames?: string[];
}

const NOISE_DOMAINS = new Set([
  'shared',
  'utils',
  'util',
  'components',
  'component',
  'props',
  'common',
  'health',
  'lib',
  'libs',
  'core',
  'app',
  'src',
  'index',
  'main',
  'root',
  'unknown',
  'general',
  'misc',
  'types',
  'hooks',
  'config',
  'constants',
  'ui',
]);

const INTEGRATION_RULES: Array<{ label: string; pattern: RegExp }> = [
  { label: 'JWT / Auth', pattern: /^(jsonwebtoken|passport.*|next-auth|@auth\/.*|jose|spring-boot-starter-security)$/i },
  { label: 'Redis Cache', pattern: /^(redis|ioredis|@redis\/.*|spring-boot-starter-data-redis)$/i },
  { label: 'Message Queue', pattern: /^(kafkajs|amqplib|bullmq|bull|spring-kafka|spring-boot-starter-amqp)$/i },
  { label: 'Payment (Stripe)', pattern: /^(stripe|@stripe\/.*)$/i },
  { label: 'Email (SMTP)', pattern: /^(nodemailer|@sendgrid\/mail|spring-boot-starter-mail)$/i },
  { label: 'Cloud Storage (S3)', pattern: /^(@aws-sdk\/client-s3|aws-sdk|multer-s3|@google-cloud\/storage)$/i },
  { label: 'AI / LLM', pattern: /^(openai|@anthropic-ai\/sdk|ai|@ai-sdk\/.*|@google\/generative-ai|ollama|langchain)$/i },
  { label: 'WebSocket', pattern: /^(ws|socket\.io|socket\.io-client)$/i },
  { label: 'GraphQL', pattern: /^(graphql|@apollo\/.*|apollo-server.*)$/i },
];

export function normalizeDomain(raw: string): string {
  const lowered = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (lowered.length > 3 && lowered.endsWith('ies')) return `${lowered.slice(0, -3)}y`;
  if (lowered.length > 3 && /(ses|xes|ches|shes)$/.test(lowered)) return lowered.slice(0, -2);
  if (lowered.length > 3 && lowered.endsWith('s') && !lowered.endsWith('ss')) {
    return lowered.slice(0, -1);
  }
  return lowered;
}

function titleCase(value: string): string {
  return value
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

type FlowKind = 'api' | 'ui' | 'background' | 'other';

function classifyFlow(flow: BusinessFlow): FlowKind {
  if (flow.name.startsWith('API Flow')) return 'api';
  if (flow.name.startsWith('UI Flow')) return 'ui';
  if (flow.name.startsWith('Background Flow') || flow.name.startsWith('Event Flow')) {
    return 'background';
  }
  return 'other';
}

function describeAction(flow: BusinessFlow): string | null {
  const entry = flow.name.replace(/^[A-Za-z ]+Flow:\s*/, '').trim();
  const kind = classifyFlow(flow);
  if (kind === 'api') {
    const match = /^(GET|POST|PUT|PATCH|DELETE)\s+(\S+)/i.exec(entry);
    if (!match) return entry;
    const verb = (match[1] ?? '').toUpperCase();
    const segments = (match[2] ?? '')
      .split('/')
      .filter((s) => s && !s.startsWith(':') && !s.startsWith('{') && !/^v\d+$/.test(s) && s !== 'api');
    const last = segments[segments.length - 1] ?? 'resource';
    const verbText: Record<string, string> = {
      GET: 'view',
      POST: 'create',
      PUT: 'update',
      PATCH: 'update',
      DELETE: 'delete',
    };
    const isItem = /[:{]/.test(match[2] ?? '');
    const action = verbText[verb] ?? verb.toLowerCase();
    return `${action} ${last}${verb === 'GET' && !isItem ? ' (list)' : ''}`.trim();
  }
  if (kind === 'ui') return `screen ${entry}`;
  if (kind === 'background') return entry.toLowerCase();
  return null;
}

function mergeUnique(target: string[], value: string | null, limit: number): void {
  if (!value || target.includes(value) || target.length >= limit) return;
  target.push(value);
}

export class ProjectCapabilityAnalyzer {
  analyze(input: ProjectCapabilityAnalyzerInput): ProjectBusinessCapabilities {
    const groups = new Map<
      string,
      { item: ProjectCapabilityItem; weight: number; rawNames: Set<string> }
    >();

    const ensure = (domainKey: string) => {
      let group = groups.get(domainKey);
      if (!group) {
        group = {
          item: {
            domain: domainKey,
            label: titleCase(domainKey),
            summary: '',
            actions: [],
            apiCount: 0,
            uiCount: 0,
            backgroundCount: 0,
            tables: [],
            sampleEntrypoints: [],
          },
          weight: 0,
          rawNames: new Set(),
        };
        groups.set(domainKey, group);
      }
      return group;
    };

    for (const flow of input.flows) {
      const key = normalizeDomain(flow.domain);
      if (!key || NOISE_DOMAINS.has(key)) continue;
      const kind = classifyFlow(flow);
      const group = ensure(key);
      group.rawNames.add(flow.domain);
      group.weight += 1;
      if (kind === 'api') group.item.apiCount += 1;
      else if (kind === 'ui') group.item.uiCount += 1;
      else if (kind === 'background') group.item.backgroundCount += 1;
      mergeUnique(group.item.actions, describeAction(flow), 8);
      if (kind !== 'other') {
        mergeUnique(
          group.item.sampleEntrypoints,
          flow.name.replace(/^[A-Za-z ]+Flow:\s*/, '').trim(),
          4,
        );
      }
    }

    for (const entity of input.dbEntities) {
      const key = normalizeDomain(entity.tableName.replace(/^.*\./, ''));
      if (!key || NOISE_DOMAINS.has(key)) continue;
      const matched = [...groups.keys()].find(
        (candidate) => candidate === key || key.startsWith(`${candidate}-`) || candidate.startsWith(`${key}-`),
      );
      const group = matched ? groups.get(matched) : undefined;
      if (group) {
        mergeUnique(group.item.tables, entity.tableName, 6);
        group.weight += 1;
      }
    }

    const ranked = [...groups.values()]
      .filter((g) => g.weight > 0)
      .sort((a, b) => b.weight - a.weight || a.item.domain.localeCompare(b.item.domain))
      .slice(0, 12)
      .map((group) => {
        const item = group.item;
        const parts: string[] = [];
        if (item.apiCount > 0) parts.push(`${item.apiCount} API`);
        if (item.uiCount > 0) parts.push(`${item.uiCount} UI`);
        if (item.backgroundCount > 0) parts.push(`${item.backgroundCount} background job`);
        const base = parts.length > 0 ? parts.join(', ') : 'module nghiệp vụ';
        item.summary = `${item.label}: ${base}${
          item.tables.length > 0 ? `, bảng ${item.tables.slice(0, 3).join(', ')}` : ''
        }.`;
        return item;
      });

    const externalIntegrations = detectIntegrations(input.dependencyNames ?? []);
    const readmeHighlights = input.technologyProfile?.readmeHighlights ?? [];
    const purpose = input.technologyProfile?.classification?.purposeSummary;

    const topLabels = ranked.slice(0, 5).map((c) => c.label);
    const headlineParts: string[] = [];
    if (purpose) headlineParts.push(purpose.replace(/\.+$/, ''));
    if (topLabels.length > 0) {
      headlineParts.push(`${ranked.length} phân hệ nghiệp vụ chính: ${topLabels.join(', ')}`);
    }
    if (externalIntegrations.length > 0) {
      headlineParts.push(`tích hợp: ${externalIntegrations.slice(0, 4).join(', ')}`);
    }
    const headline =
      headlineParts.length > 0
        ? `${headlineParts.join(' — ')}.`
        : `${input.projectName}: chưa nhận diện được phân hệ nghiệp vụ rõ ràng.`;

    return {
      headline,
      capabilities: ranked,
      externalIntegrations,
      readmeHighlights,
      generatedAt: new Date().toISOString(),
    };
  }
}

export function createBusinessCapabilitiesBuilder(): BusinessCapabilitiesBuilder {
  const analyzer = new ProjectCapabilityAnalyzer();
  return async (params) =>
    analyzer.analyze({
      projectName: basename(params.projectRoot),
      technologyProfile: params.technologyProfile,
      flows: params.flows,
      dbEntities: params.dbEntities,
      dependencyNames: await readRootDependencyNames(params.projectRoot),
    });
}

function detectIntegrations(dependencyNames: string[]): string[] {
  const found: string[] = [];
  for (const rule of INTEGRATION_RULES) {
    if (dependencyNames.some((name) => rule.pattern.test(name)) && !found.includes(rule.label)) {
      found.push(rule.label);
    }
  }
  return found;
}

export async function readRootDependencyNames(projectRoot: string): Promise<string[]> {
  const names = new Set<string>();
  try {
    const raw = await readFile(join(projectRoot, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as Record<string, unknown>;
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      const section = pkg[field];
      if (section && typeof section === 'object') {
        for (const name of Object.keys(section as Record<string, unknown>)) names.add(name);
      }
    }
  } catch {
    // no root package.json
  }
  try {
    const pom = await readFile(join(projectRoot, 'pom.xml'), 'utf8');
    for (const match of pom.matchAll(/<artifactId>([^<]+)<\/artifactId>/g)) {
      if (match[1]) names.add(match[1].trim());
    }
  } catch {
    // no pom.xml
  }
  try {
    const req = await readFile(join(projectRoot, 'requirements.txt'), 'utf8');
    for (const line of req.split(/\r?\n/)) {
      const name = /^([A-Za-z0-9_.-]+)/.exec(line.trim())?.[1];
      if (name) names.add(name.toLowerCase());
    }
  } catch {
    // no requirements.txt
  }
  return [...names];
}

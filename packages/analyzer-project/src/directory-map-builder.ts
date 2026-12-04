import type {
  ArchitectureLayer,
  CodeEdge,
  DirectoryDependencyFlow,
  DirectoryFileItem,
  DirectoryMap,
  DirectoryMapNode,
  DirectoryPurposeCategory,
  FileNode,
  NormalizedDirectoryPattern,
} from '@repo-brain/core-domain';

const MAX_EVIDENCE_PATHS = 5;

const LAYER_LABELS: Record<ArchitectureLayer, string> = {
  presentation: 'Presentation / API',
  application: 'Application / Use Cases',
  domain: 'Domain Core',
  infrastructure: 'Infrastructure / Adapters',
  data: 'Data & Persistence',
  shared: 'Shared & Contracts',
  tooling: 'Tooling & Tests',
  unknown: 'Other',
};

interface MutableDirectoryNode {
  path: string;
  parentPath: string | null;
  directFileCount: number;
  totalFileCount: number;
  legacyFileCount: number;
  languageCounts: Map<string, number>;
  roleCounts: Map<string, number>;
  evidencePaths: string[];
  directFileNames: string[];
  featuredFiles: Map<string, DirectoryFileItem>;
  childDirs: Set<string>;
}

interface PurposeClassification {
  category: DirectoryPurposeCategory;
  purpose: string;
  layer: ArchitectureLayer;
  confidence: number;
}

const DIRECTORY_PURPOSES: Record<string, PurposeClassification> = {
  screens: {
    category: 'routes',
    purpose: 'Các màn hình cấp cao gắn route điều hướng giao diện.',
    layer: 'presentation',
    confidence: 0.95,
  },
  pages: {
    category: 'routes',
    purpose: 'Các trang/route giao diện người dùng.',
    layer: 'presentation',
    confidence: 0.95,
  },
  views: {
    category: 'components',
    purpose: 'Các view trình bày giao diện người dùng.',
    layer: 'presentation',
    confidence: 0.92,
  },
  components: {
    category: 'components',
    purpose: 'Chứa các thành phần giao diện có thể tái sử dụng.',
    layer: 'presentation',
    confidence: 0.95,
  },
  component: {
    category: 'components',
    purpose: 'Chứa các thành phần giao diện có thể tái sử dụng.',
    layer: 'presentation',
    confidence: 0.95,
  },
  ui: {
    category: 'components',
    purpose: 'Bộ UI primitives dùng chung (buttons, dialog, badge, tabs).',
    layer: 'presentation',
    confidence: 0.95,
  },
  layout: {
    category: 'components',
    purpose: 'Khung bố cục chính của ứng dụng (sidebar, header, shell).',
    layer: 'presentation',
    confidence: 0.95,
  },
  features: {
    category: 'features',
    purpose: 'Chứa các module được tổ chức theo từng tính năng sản phẩm.',
    layer: 'presentation',
    confidence: 0.95,
  },
  controller: {
    category: 'routes',
    purpose: 'Tiếp nhận HTTP/REST requests, validate đầu vào và điều phối tới Service.',
    layer: 'presentation',
    confidence: 0.95,
  },
  controllers: {
    category: 'routes',
    purpose: 'Tiếp nhận HTTP/REST requests, validate đầu vào và điều phối tới Service.',
    layer: 'presentation',
    confidence: 0.95,
  },
  interfaces: {
    category: 'routes',
    purpose: 'Cổng giao tiếp vào/ra (REST controllers, CLI, MCP handlers).',
    layer: 'presentation',
    confidence: 0.92,
  },
  http: {
    category: 'routes',
    purpose: 'Định nghĩa HTTP server, REST endpoints và WebSocket transport.',
    layer: 'presentation',
    confidence: 0.95,
  },
  mcp: {
    category: 'routes',
    purpose: 'MCP Server cung cấp tools/context cho AI agent bên ngoài.',
    layer: 'presentation',
    confidence: 0.95,
  },
  routes: {
    category: 'routes',
    purpose: 'Chứa định nghĩa route hoặc HTTP endpoint.',
    layer: 'presentation',
    confidence: 0.95,
  },
  routers: {
    category: 'routes',
    purpose: 'Chứa định nghĩa route hoặc HTTP endpoint.',
    layer: 'presentation',
    confidence: 0.95,
  },
  api: {
    category: 'routes',
    purpose: 'Định nghĩa API endpoints hoặc client API layer.',
    layer: 'presentation',
    confidence: 0.9,
  },
  hooks: {
    category: 'hooks',
    purpose: 'Chứa React hooks quản lý state/query theo tính năng hoặc dùng chung.',
    layer: 'application',
    confidence: 0.9,
  },
  stores: {
    category: 'features',
    purpose: 'Quản lý state ứng dụng (Zustand/Redux stores).',
    layer: 'application',
    confidence: 0.92,
  },
  application: {
    category: 'services',
    purpose: 'Điều phối use cases, services và luồng xử lý ở tầng ứng dụng.',
    layer: 'application',
    confidence: 0.95,
  },
  'use-cases': {
    category: 'services',
    purpose: 'Chứa các Use Cases xử lý luồng nghiệp vụ chính.',
    layer: 'application',
    confidence: 0.96,
  },
  usecases: {
    category: 'services',
    purpose: 'Chứa các Use Cases xử lý luồng nghiệp vụ chính.',
    layer: 'application',
    confidence: 0.96,
  },
  services: {
    category: 'services',
    purpose: 'Chứa logic dịch vụ xử lý nghiệp vụ hoặc tích hợp.',
    layer: 'application',
    confidence: 0.92,
  },
  service: {
    category: 'services',
    purpose: 'Chứa logic dịch vụ xử lý nghiệp vụ hoặc tích hợp.',
    layer: 'application',
    confidence: 0.92,
  },
  impl: {
    category: 'services',
    purpose: 'Chứa các class triển khai cụ thể (*Impl) cho Service / Port interface.',
    layer: 'application',
    confidence: 0.94,
  },
  scheduler: {
    category: 'services',
    purpose: 'Chứa các tác vụ lập lịch định kỳ (cron jobs / batch runners).',
    layer: 'application',
    confidence: 0.92,
  },
  job: {
    category: 'services',
    purpose: 'Chứa background jobs xử lý bất đồng bộ.',
    layer: 'application',
    confidence: 0.9,
  },
  batch: {
    category: 'services',
    purpose: 'Chứa các luồng xử lý dữ liệu theo lô (batch processing).',
    layer: 'application',
    confidence: 0.9,
  },
  workers: {
    category: 'services',
    purpose: 'Chạy tác vụ nặng hoặc quét mã nguồn trên background thread.',
    layer: 'infrastructure',
    confidence: 0.92,
  },
  domain: {
    category: 'source',
    purpose: 'Chứa mô hình domain, entities và quy tắc nghiệp vụ cốt lõi.',
    layer: 'domain',
    confidence: 0.95,
  },
  entities: {
    category: 'data',
    purpose: 'Chứa domain entities / bảng dữ liệu cốt lõi.',
    layer: 'domain',
    confidence: 0.94,
  },
  entity: {
    category: 'data',
    purpose: 'Chứa domain entity hoặc JPA entity mapping bảng DB.',
    layer: 'domain',
    confidence: 0.94,
  },
  ports: {
    category: 'source',
    purpose: 'Định nghĩa interfaces/ports tách biệt domain khỏi hạ tầng.',
    layer: 'domain',
    confidence: 0.96,
  },
  infrastructure: {
    category: 'source',
    purpose: 'Triển khai adapter kết nối DB, file system, cache và dịch vụ ngoài.',
    layer: 'infrastructure',
    confidence: 0.95,
  },
  adapters: {
    category: 'source',
    purpose: 'Adapters chuyển đổi giữa domain ports và hệ thống bên ngoài.',
    layer: 'infrastructure',
    confidence: 0.94,
  },
  security: {
    category: 'configuration',
    purpose: 'Xử lý xác thực, phân quyền, JWT/OAuth và security filters.',
    layer: 'infrastructure',
    confidence: 0.94,
  },
  filter: {
    category: 'source',
    purpose: 'HTTP filters / middleware xử lý request trước khi vào controller.',
    layer: 'infrastructure',
    confidence: 0.9,
  },
  interceptor: {
    category: 'source',
    purpose: 'Interceptors chặn và bổ sung context/logging cho request.',
    layer: 'infrastructure',
    confidence: 0.9,
  },
  client: {
    category: 'services',
    purpose: 'Client gọi API / Feign / REST tới các microservice bên ngoài.',
    layer: 'infrastructure',
    confidence: 0.9,
  },
  kafka: {
    category: 'services',
    purpose: 'Producer/Consumer tích hợp event streaming qua Kafka.',
    layer: 'infrastructure',
    confidence: 0.92,
  },
  repository: {
    category: 'data',
    purpose: 'Tầng truy cập dữ liệu, định nghĩa query & thao tác tới Database.',
    layer: 'data',
    confidence: 0.95,
  },
  repositories: {
    category: 'data',
    purpose: 'Tầng truy cập dữ liệu, định nghĩa query & thao tác tới Database.',
    layer: 'data',
    confidence: 0.95,
  },
  dao: {
    category: 'data',
    purpose: 'Data Access Objects thao tác trực tiếp với Database.',
    layer: 'data',
    confidence: 0.95,
  },
  database: {
    category: 'data',
    purpose: 'Chứa schema, migration hoặc mã truy cập dữ liệu.',
    layer: 'data',
    confidence: 0.95,
  },
  db: {
    category: 'data',
    purpose: 'Chứa schema, migration hoặc mã truy cập dữ liệu.',
    layer: 'data',
    confidence: 0.95,
  },
  prisma: {
    category: 'data',
    purpose: 'Chứa Prisma schema và cấu hình sinh client DB.',
    layer: 'data',
    confidence: 0.96,
  },
  migration: {
    category: 'data',
    purpose: 'Chứa các script migration (DDL/DML) thay đổi cấu trúc & dữ liệu DB.',
    layer: 'data',
    confidence: 0.96,
  },
  migrations: {
    category: 'data',
    purpose: 'Chứa các migration thay đổi cấu trúc dữ liệu.',
    layer: 'data',
    confidence: 0.95,
  },
  models: { category: 'data', purpose: 'Chứa model hoặc cấu trúc dữ liệu.', layer: 'data', confidence: 0.9 },
  model: { category: 'data', purpose: 'Chứa model hoặc cấu trúc dữ liệu.', layer: 'data', confidence: 0.9 },
  shared: {
    category: 'library',
    purpose: 'Chứa thành phần dùng chung giữa nhiều module/tính năng.',
    layer: 'shared',
    confidence: 0.92,
  },
  common: {
    category: 'library',
    purpose: 'Chứa tiện ích, hằng số và base classes dùng chung toàn hệ thống.',
    layer: 'shared',
    confidence: 0.92,
  },
  lib: {
    category: 'library',
    purpose: 'Cấu hình thư viện dùng chung (HTTP client, query client, helpers).',
    layer: 'shared',
    confidence: 0.9,
  },
  utils: { category: 'library', purpose: 'Chứa hàm tiện ích thuần túy dùng chung.', layer: 'shared', confidence: 0.9 },
  util: { category: 'library', purpose: 'Chứa hàm tiện ích thuần túy dùng chung.', layer: 'shared', confidence: 0.9 },
  helper: { category: 'library', purpose: 'Các helper chuẩn hóa xử lý lặp lại.', layer: 'shared', confidence: 0.9 },
  constant: {
    category: 'configuration',
    purpose: 'Chứa các hằng số, mã lỗi, enum trạng thái và loại nghiệp vụ.',
    layer: 'shared',
    confidence: 0.95,
  },
  constants: {
    category: 'configuration',
    purpose: 'Chứa các hằng số, mã lỗi, enum trạng thái và loại nghiệp vụ.',
    layer: 'shared',
    confidence: 0.95,
  },
  enum: {
    category: 'configuration',
    purpose: 'Chứa các kiểu liệt kê (Enum) dùng chung trong nghiệp vụ.',
    layer: 'shared',
    confidence: 0.95,
  },
  types: {
    category: 'library',
    purpose: 'Định nghĩa TypeScript types và interfaces nội bộ.',
    layer: 'shared',
    confidence: 0.92,
  },
  dto: {
    category: 'library',
    purpose: 'Data Transfer Objects dùng trao đổi payload giữa API và các tầng.',
    layer: 'shared',
    confidence: 0.95,
  },
  request: {
    category: 'library',
    purpose: 'Các class/type biểu diễn payload Request đầu vào của API.',
    layer: 'shared',
    confidence: 0.93,
  },
  response: {
    category: 'library',
    purpose: 'Các class/type biểu diễn payload Response trả về từ API.',
    layer: 'shared',
    confidence: 0.93,
  },
  mapper: {
    category: 'library',
    purpose: 'Chuyển đổi (mapping) dữ liệu giữa Entity, Domain Model và DTO.',
    layer: 'shared',
    confidence: 0.93,
  },
  exception: {
    category: 'library',
    purpose: 'Định nghĩa custom exceptions và bộ xử lý lỗi tập trung.',
    layer: 'shared',
    confidence: 0.93,
  },
  validator: {
    category: 'library',
    purpose: 'Kiểm tra tính hợp lệ của dữ liệu và quy tắc ràng buộc.',
    layer: 'shared',
    confidence: 0.92,
  },
  assets: { category: 'assets', purpose: 'Chứa tài nguyên tĩnh của dự án.', layer: 'presentation', confidence: 0.95 },
  public: {
    category: 'assets',
    purpose: 'Chứa tài nguyên tĩnh được phục vụ trực tiếp.',
    layer: 'presentation',
    confidence: 0.95,
  },
  static: { category: 'assets', purpose: 'Chứa tài nguyên tĩnh của dự án.', layer: 'presentation', confidence: 0.95 },
  resources: {
    category: 'configuration',
    purpose: 'Tài nguyên cấu hình (application.yml, migration SQL, i18n, templates).',
    layer: 'tooling',
    confidence: 0.92,
  },
  config: {
    category: 'configuration',
    purpose: 'Chứa cấu hình ứng dụng hoặc công cụ phát triển.',
    layer: 'tooling',
    confidence: 0.95,
  },
  configs: {
    category: 'configuration',
    purpose: 'Chứa cấu hình ứng dụng hoặc công cụ phát triển.',
    layer: 'tooling',
    confidence: 0.95,
  },
  configuration: {
    category: 'configuration',
    purpose: 'Chứa cấu hình ứng dụng hoặc Spring/module beans.',
    layer: 'tooling',
    confidence: 0.95,
  },
  doc: { category: 'documentation', purpose: 'Chứa tài liệu dự án.', layer: 'tooling', confidence: 0.95 },
  docs: { category: 'documentation', purpose: 'Chứa tài liệu dự án.', layer: 'tooling', confidence: 0.95 },
  documentation: { category: 'documentation', purpose: 'Chứa tài liệu dự án.', layer: 'tooling', confidence: 0.95 },
  scripts: {
    category: 'scripts',
    purpose: 'Chứa script tự động hóa hoặc công cụ bảo trì.',
    layer: 'tooling',
    confidence: 0.95,
  },
  tools: { category: 'scripts', purpose: 'Chứa công cụ hỗ trợ phát triển.', layer: 'tooling', confidence: 0.85 },
  source: { category: 'source', purpose: 'Chứa mã nguồn của dự án.', layer: 'application', confidence: 0.9 },
  src: { category: 'source', purpose: 'Chứa mã nguồn chính của dự án.', layer: 'application', confidence: 0.9 },
  test: { category: 'tests', purpose: 'Chứa kiểm thử tự động.', layer: 'tooling', confidence: 0.95 },
  tests: { category: 'tests', purpose: 'Chứa kiểm thử tự động.', layer: 'tooling', confidence: 0.95 },
  testing: { category: 'tests', purpose: 'Chứa kiểm thử tự động.', layer: 'tooling', confidence: 0.95 },
  __tests__: { category: 'tests', purpose: 'Chứa kiểm thử tự động.', layer: 'tooling', confidence: 0.99 },
};

const APPLICATION_PURPOSES: Record<string, { purpose: string; layer: ArchitectureLayer }> = {
  cli: { purpose: 'Ứng dụng dòng lệnh và các lệnh vận hành.', layer: 'presentation' },
  daemon: { purpose: 'Dịch vụ nền xử lý API, phân tích và đồng bộ.', layer: 'infrastructure' },
  desktop: { purpose: 'Ứng dụng giao diện desktop.', layer: 'presentation' },
  web: { purpose: 'Ứng dụng web frontend giao diện người dùng.', layer: 'presentation' },
  frontend: { purpose: 'Ứng dụng web frontend giao diện người dùng.', layer: 'presentation' },
  api: { purpose: 'Dịch vụ backend cung cấp REST/GraphQL API.', layer: 'application' },
  backend: { purpose: 'Dịch vụ backend xử lý nghiệp vụ và dữ liệu.', layer: 'application' },
};

const PACKAGE_PURPOSES: Record<string, { purpose: string; layer: ArchitectureLayer }> = {
  'analyzer-project': {
    purpose: 'Phân tích công nghệ, cấu trúc thư mục và quy ước dự án.',
    layer: 'infrastructure',
  },
  'analyzer-ast': {
    purpose: 'Phân tích AST trích xuất symbol và quan hệ gọi hàm.',
    layer: 'infrastructure',
  },
  'analyzer-db': {
    purpose: 'Phân tích schema DB (Prisma, SQL, Drizzle, JPA).',
    layer: 'infrastructure',
  },
  'analyzer-git': {
    purpose: 'Khai thác lịch sử Git (recency, hotspots, co-changes, branch/commit rules).',
    layer: 'infrastructure',
  },
  'context-compiler': {
    purpose: 'Biên dịch bộ Context Pack dùng chung cho App 2.',
    layer: 'infrastructure',
  },
  'llm-synthesizer': {
    purpose: 'Tổng hợp Business Flows (hỗ trợ deterministic-only 0 token).',
    layer: 'infrastructure',
  },
  'core-domain': {
    purpose: 'Chứa entities, ports và quy tắc nghiệp vụ cốt lõi.',
    layer: 'domain',
  },
  contracts: {
    purpose: 'Chứa schema và kiểu dữ liệu trao đổi giữa các ứng dụng.',
    layer: 'shared',
  },
  'storage-sqlite': {
    purpose: 'Lưu trữ graph và dữ liệu phân tích trong SQLite.',
    layer: 'data',
  },
};

function increment(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function normalizeFilePath(filePath: string): string[] {
  return filePath
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .split('/')
    .filter((segment) => segment.length > 0);
}

function createNode(path: string, parentPath: string | null): MutableDirectoryNode {
  return {
    path,
    parentPath,
    directFileCount: 0,
    totalFileCount: 0,
    legacyFileCount: 0,
    languageCounts: new Map(),
    roleCounts: new Map(),
    evidencePaths: [],
    directFileNames: [],
    featuredFiles: new Map(),
    childDirs: new Set(),
  };
}

function classifyFeaturedFileKind(
  fileName: string,
  roleTag?: string,
): DirectoryFileItem['kind'] | null {
  const lower = fileName.toLowerCase();
  if (
    lower.endsWith('.prisma') ||
    lower.endsWith('.sql') ||
    roleTag === 'db-schema'
  ) {
    return 'schema';
  }
  if (lower.endsWith('.md')) {
    return 'doc';
  }
  if (
    lower === 'package.json' ||
    lower === 'pom.xml' ||
    lower === 'build.gradle' ||
    lower === 'build.gradle.kts' ||
    lower === 'settings.gradle' ||
    lower === 'settings.gradle.kts' ||
    lower === 'go.mod' ||
    lower === 'go.sum' ||
    lower === 'pyproject.toml' ||
    lower === 'requirements.txt' ||
    lower === 'cargo.toml' ||
    lower === 'turbo.json' ||
    lower === 'bunfig.toml' ||
    lower === 'nx.json' ||
    lower === 'pnpm-workspace.yaml' ||
    lower === '.env.example' ||
    lower === '.gitignore' ||
    /^tsconfig(?:\..+)?\.json$/.test(lower) ||
    /^(?:vite|vitest|next|tailwind|postcss|eslint|prettier)\.config\./.test(lower) ||
    /^application(?:-[a-z0-9_-]+)?\.(?:yml|yaml|properties)$/.test(lower) ||
    /^bootstrap(?:-[a-z0-9_-]+)?\.(?:yml|yaml|properties)$/.test(lower) ||
    /^docker-compose(?:\.[a-z0-9_-]+)?\.(?:yml|yaml)$/.test(lower) ||
    /^dockerfile/i.test(lower)
  ) {
    return 'config';
  }
  return null;
}

function countRecord(counts: Map<string, number>): Record<string, number> {
  return Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

function classifyDirectory(node: MutableDirectoryNode): PurposeClassification {
  const path = node.path;
  if (path === '.') {
    return {
      category: 'project-root',
      purpose: 'Gốc dự án; tổng hợp các thư mục và file đã được index.',
      layer: 'shared',
      confidence: 1,
    };
  }

  const segments = path.toLowerCase().split('/');
  if (segments.length === 1 && (segments[0] === 'apps' || segments[0] === 'packages')) {
    return {
      category: 'workspace',
      purpose:
        segments[0] === 'apps'
          ? 'Tập hợp các ứng dụng của monorepo.'
          : 'Tập hợp các package và thư viện của monorepo.',
      layer: 'shared',
      confidence: 0.95,
    };
  }

  if (segments.length === 2 && segments[0] === 'apps') {
    const applicationName = segments[1] ?? '';
    const appInfo = APPLICATION_PURPOSES[applicationName];
    return {
      category: 'application',
      purpose:
        appInfo?.purpose ?? `Ứng dụng hoặc executable "${applicationName}" trong monorepo.`,
      layer: appInfo?.layer ?? 'application',
      confidence: appInfo ? 0.95 : 0.8,
    };
  }

  if (segments.length === 2 && segments[0] === 'packages') {
    const packageName = segments[1] ?? '';
    const pkgInfo = PACKAGE_PURPOSES[packageName];
    return {
      category: 'library',
      purpose:
        pkgInfo?.purpose ?? `Package "${packageName}" có thể được tái sử dụng trong monorepo.`,
      layer: pkgInfo?.layer ?? 'shared',
      confidence: pkgInfo ? 0.95 : 0.8,
    };
  }

  const hasImplChild = [...node.childDirs].some((c) => c.toLowerCase().endsWith('/impl'));
  const hasInterfaceLikeFiles = node.directFileNames.some((n) =>
    /Service\.java$|Repository\.java$|UseCase\.ts$/.test(n),
  );
  if (hasImplChild && hasInterfaceLikeFiles) {
    return {
      category: 'services',
      purpose:
        'Chứa các Interface định nghĩa contract dịch vụ và thư mục con impl/ chứa các class triển khai cụ thể.',
      layer: 'application',
      confidence: 0.95,
    };
  }

  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const seg = segments[index] ?? '';
    const classification = DIRECTORY_PURPOSES[seg];
    if (classification) return classification;
    if (seg.includes('controller')) return DIRECTORY_PURPOSES['controller']!;
    if (seg.includes('service')) return DIRECTORY_PURPOSES['services']!;
    if (seg.includes('repo')) return DIRECTORY_PURPOSES['repositories']!;
    if (seg.includes('entity')) return DIRECTORY_PURPOSES['entity']!;
    if (seg.includes('mig_')) return DIRECTORY_PURPOSES['migration']!;
    if (seg.includes('dto')) return DIRECTORY_PURPOSES['dto']!;
    if (seg.includes('constant') || seg.includes('enum')) return DIRECTORY_PURPOSES['constant']!;
    if (seg.includes('security') || seg.includes('auth')) return DIRECTORY_PURPOSES['security']!;
  }

  // Infer from dominant file roles when folder is domain-named (e.g. `approval/`, `orders/`, `workflow/`)
  const dominantRole = [...node.roleCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (dominantRole === 'controller') {
    return {
      category: 'routes',
      purpose: `Module tiếp nhận API endpoints theo domain "${segments[segments.length - 1]}".`,
      layer: 'presentation',
      confidence: 0.85,
    };
  }
  if (dominantRole === 'service') {
    return {
      category: 'services',
      purpose: `Module xử lý nghiệp vụ cho domain "${segments[segments.length - 1]}".`,
      layer: 'application',
      confidence: 0.85,
    };
  }
  if (dominantRole === 'persistence' || dominantRole === 'db-schema') {
    return {
      category: 'data',
      purpose: `Module lưu trữ / schema DB cho domain "${segments[segments.length - 1]}".`,
      layer: 'data',
      confidence: 0.85,
    };
  }
  if (dominantRole === 'ui') {
    return {
      category: 'components',
      purpose: `Module giao diện cho tính năng "${segments[segments.length - 1]}".`,
      layer: 'presentation',
      confidence: 0.85,
    };
  }

  return {
    category: 'unknown',
    purpose: 'Chưa đủ dữ liệu để suy luận chức năng; xem các thư mục con hoặc file mẫu bên trong.',
    layer: 'unknown',
    confidence: 0,
  };
}

function buildNormalizedPatterns(nodes: Map<string, MutableDirectoryNode>): NormalizedDirectoryPattern[] {
  const patterns: NormalizedDirectoryPattern[] = [];
  const paths = [...nodes.keys()];

  const implDirs = paths.filter((p) => p.toLowerCase().endsWith('/impl'));
  if (implDirs.length > 0) {
    patterns.push({
      pattern: '<module>/service/*Service + impl/*ServiceImpl',
      layer: 'application',
      layerLabel: LAYER_LABELS.application,
      description:
        'Các service tách Interface hợp đồng ở thư mục cha và chứa class triển khai trong thư mục con impl/.',
      matchedCount: implDirs.length,
      examples: implDirs.slice(0, 3),
    });
  }

  const controllerGroups = paths.filter((p) => /\/controller[^/]*$/i.test(p));
  if (controllerGroups.length > 0) {
    patterns.push({
      pattern: 'interfaces/controller_*/<domain>/*Controller',
      layer: 'presentation',
      layerLabel: LAYER_LABELS.presentation,
      description:
        'REST Controllers được nhóm theo kênh/nhóm nghiệp vụ, nhận HTTP request và gọi xuống Application Service.',
      matchedCount: controllerGroups.length,
      examples: controllerGroups.slice(0, 3),
    });
  }

  const featureDirs = paths.filter((p) => /\/features\/[^/]+$/i.test(p));
  if (featureDirs.length > 0) {
    patterns.push({
      pattern: 'features/<feature>/{components,hooks,services,stores}',
      layer: 'presentation',
      layerLabel: LAYER_LABELS.presentation,
      description:
        'Kiến trúc Feature-Sliced: mỗi tính năng đóng gói UI components, React hooks, API services và store riêng.',
      matchedCount: featureDirs.length,
      examples: featureDirs.slice(0, 3),
    });
  }

  const migrationDirs = paths.filter((p) => /\/(db\/migration|migrations)(\/|$)/i.test(p));
  if (migrationDirs.length > 0) {
    patterns.push({
      pattern: 'db/migration/**/<DDL|DML>.sql',
      layer: 'data',
      layerLabel: LAYER_LABELS.data,
      description: 'Tập hợp script migration đánh số tuần tự thay đổi cấu trúc & dữ liệu DB.',
      matchedCount: migrationDirs.length,
      examples: migrationDirs.slice(0, 3),
    });
  }

  const constantDirs = paths.filter((p) => /\/(constant|constants|dto|enum)$/i.test(p));
  if (constantDirs.length > 0) {
    patterns.push({
      pattern: '*/{constant,dto,enum}/*',
      layer: 'shared',
      layerLabel: LAYER_LABELS.shared,
      description: 'Hằng số, enum trạng thái và DTO payload được tách riêng để tái sử dụng liên tầng.',
      matchedCount: constantDirs.length,
      examples: constantDirs.slice(0, 3),
    });
  }

  return patterns;
}

function extractFilePathFromNodeId(nodeId: string): string | null {
  const cleaned = nodeId.replace(/\\/g, '/');
  const sepIndex = cleaned.indexOf('::');
  const filePart = sepIndex >= 0 ? cleaned.slice(0, sepIndex) : cleaned;
  if (!filePart.includes('/') && !filePart.includes('.')) return null;
  return filePart.replace(/^\.\/+/, '');
}

function getParentDirectory(filePath: string): string {
  const lastSlash = filePath.lastIndexOf('/');
  return lastSlash > 0 ? filePath.slice(0, lastSlash) : '.';
}

function computeDirectoryDependencyFlows(
  edges: CodeEdge[],
  knownDirectories: Set<string>,
): DirectoryDependencyFlow[] {
  const pairMap = new Map<
    string,
    { sourceDir: string; targetDir: string; edgeCount: number; edgeTypes: Set<string> }
  >();

  for (const edge of edges) {
    const srcFile = extractFilePathFromNodeId(edge.sourceId);
    const tgtFile = extractFilePathFromNodeId(edge.targetId);
    if (!srcFile || !tgtFile || srcFile === tgtFile) continue;

    const sourceDir = getParentDirectory(srcFile);
    const targetDir = getParentDirectory(tgtFile);
    if (
      sourceDir === targetDir ||
      !knownDirectories.has(sourceDir) ||
      !knownDirectories.has(targetDir)
    ) {
      continue;
    }

    const key = `${sourceDir}-->${targetDir}`;
    const current = pairMap.get(key);
    if (current) {
      current.edgeCount += 1;
      current.edgeTypes.add(edge.edgeType);
    } else {
      pairMap.set(key, {
        sourceDir,
        targetDir,
        edgeCount: 1,
        edgeTypes: new Set([edge.edgeType]),
      });
    }
  }

  return [...pairMap.values()]
    .map((entry) => ({
      sourceDir: entry.sourceDir,
      targetDir: entry.targetDir,
      edgeCount: entry.edgeCount,
      edgeTypes: [...entry.edgeTypes].sort(),
    }))
    .sort((a, b) => b.edgeCount - a.edgeCount || a.sourceDir.localeCompare(b.sourceDir));
}

export class DirectoryMapBuilder {
  build(
    files: FileNode[],
    edges: CodeEdge[] = [],
    extraRelativePaths: string[] = [],
  ): DirectoryMap {
    const nodes = new Map<string, MutableDirectoryNode>([['.', createNode('.', null)]]);

    const ensureDirectoryChain = (relPath: string): string => {
      const segments = normalizeFilePath(relPath);
      const directorySegments = segments.slice(0, -1);
      const directoryPaths = ['.'];
      for (let index = 0; index < directorySegments.length; index += 1) {
        directoryPaths.push(directorySegments.slice(0, index + 1).join('/'));
      }

      let parentPath: string | null = null;
      for (const path of directoryPaths) {
        if (!nodes.has(path)) {
          nodes.set(path, createNode(path, parentPath));
        }
        if (parentPath) {
          nodes.get(parentPath)?.childDirs.add(path);
        }
        parentPath = path;
      }

      return directoryPaths[directoryPaths.length - 1] ?? '.';
    };

    for (const file of files) {
      const segments = normalizeFilePath(file.path);
      if (segments.length === 0) continue;

      const normalizedPath = segments.join('/');
      const fileName = segments[segments.length - 1] ?? '';
      const directorySegments = segments.slice(0, -1);
      const directoryPaths = ['.'];
      for (let index = 0; index < directorySegments.length; index += 1) {
        directoryPaths.push(directorySegments.slice(0, index + 1).join('/'));
      }

      const directDirectoryPath = ensureDirectoryChain(normalizedPath);
      for (const path of directoryPaths) {
        const node = nodes.get(path);
        if (!node) continue;

        node.totalFileCount += 1;
        increment(node.languageCounts, file.lang || 'unknown');
        increment(node.roleCounts, file.roleTag || 'unknown');
        if (node.evidencePaths.length < MAX_EVIDENCE_PATHS) {
          node.evidencePaths.push(normalizedPath);
        }
        if (file.isLegacy) node.legacyFileCount += 1;
      }

      const directNode = nodes.get(directDirectoryPath);
      if (directNode) {
        directNode.directFileCount += 1;
        if (fileName) directNode.directFileNames.push(fileName);
        const featuredKind = classifyFeaturedFileKind(fileName, file.roleTag);
        if (featuredKind && fileName) {
          directNode.featuredFiles.set(normalizedPath, {
            name: fileName,
            path: normalizedPath,
            kind: featuredKind,
          });
        }
      }
    }

    for (const extraPath of extraRelativePaths) {
      const segments = normalizeFilePath(extraPath);
      if (segments.length === 0) continue;
      const normalizedPath = segments.join('/');
      const fileName = segments[segments.length - 1] ?? '';
      const featuredKind = classifyFeaturedFileKind(fileName);
      if (!featuredKind || !fileName) continue;

      const directDirectoryPath = ensureDirectoryChain(normalizedPath);
      const directNode = nodes.get(directDirectoryPath);
      if (directNode) {
        directNode.featuredFiles.set(normalizedPath, {
          name: fileName,
          path: normalizedPath,
          kind: featuredKind,
        });
      }
    }

    const knownDirectories = new Set(nodes.keys());
    const dependencies = computeDirectoryDependencyFlows(edges, knownDirectories);
    const normalizedPatterns = buildNormalizedPatterns(nodes);

    const directories: DirectoryMapNode[] = [...nodes.values()]
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((node) => {
        const classification = classifyDirectory(node);
        const featuredFiles = [...node.featuredFiles.values()].sort(
          (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
        );
        return {
          path: node.path,
          parentPath: node.parentPath,
          purposeCategory: classification.category,
          purpose: classification.purpose,
          layer: classification.layer,
          layerLabel: LAYER_LABELS[classification.layer],
          confidence: classification.confidence,
          directFileCount: node.directFileCount,
          totalFileCount: node.totalFileCount,
          legacyFileCount: node.legacyFileCount,
          languageCounts: countRecord(node.languageCounts),
          roleCounts: countRecord(node.roleCounts),
          evidencePaths: node.evidencePaths,
          featuredFiles,
        };
      });

    return {
      indexedFilesCount: files.length,
      directoryCount: directories.length,
      directories,
      dependencies,
      normalizedPatterns,
    };
  }
}

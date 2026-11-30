import type {
  DirectoryMap,
  DirectoryMapNode,
  DirectoryPurposeCategory,
  FileNode,
} from '@repo-brain/core-domain';

const MAX_EVIDENCE_PATHS = 5;

interface MutableDirectoryNode {
  path: string;
  parentPath: string | null;
  directFileCount: number;
  totalFileCount: number;
  legacyFileCount: number;
  languageCounts: Map<string, number>;
  roleCounts: Map<string, number>;
  evidencePaths: string[];
}

interface PurposeClassification {
  category: DirectoryPurposeCategory;
  purpose: string;
  confidence: number;
}

const DIRECTORY_PURPOSES: Record<string, PurposeClassification> = {
  assets: { category: 'assets', purpose: 'Chứa tài nguyên tĩnh của dự án.', confidence: 0.95 },
  components: {
    category: 'components',
    purpose: 'Chứa các thành phần giao diện có thể tái sử dụng.',
    confidence: 0.95,
  },
  component: {
    category: 'components',
    purpose: 'Chứa các thành phần giao diện có thể tái sử dụng.',
    confidence: 0.95,
  },
  config: {
    category: 'configuration',
    purpose: 'Chứa cấu hình ứng dụng hoặc công cụ phát triển.',
    confidence: 0.95,
  },
  configs: {
    category: 'configuration',
    purpose: 'Chứa cấu hình ứng dụng hoặc công cụ phát triển.',
    confidence: 0.95,
  },
  configuration: {
    category: 'configuration',
    purpose: 'Chứa cấu hình ứng dụng hoặc công cụ phát triển.',
    confidence: 0.95,
  },
  database: {
    category: 'data',
    purpose: 'Chứa schema, migration hoặc mã truy cập dữ liệu.',
    confidence: 0.95,
  },
  db: {
    category: 'data',
    purpose: 'Chứa schema, migration hoặc mã truy cập dữ liệu.',
    confidence: 0.95,
  },
  doc: { category: 'documentation', purpose: 'Chứa tài liệu dự án.', confidence: 0.95 },
  docs: { category: 'documentation', purpose: 'Chứa tài liệu dự án.', confidence: 0.95 },
  documentation: {
    category: 'documentation',
    purpose: 'Chứa tài liệu dự án.',
    confidence: 0.95,
  },
  features: {
    category: 'features',
    purpose: 'Chứa các module được tổ chức theo tính năng sản phẩm.',
    confidence: 0.95,
  },
  hooks: {
    category: 'hooks',
    purpose: 'Chứa hooks dùng chung hoặc theo tính năng.',
    confidence: 0.9,
  },
  migrations: {
    category: 'data',
    purpose: 'Chứa các migration thay đổi cấu trúc dữ liệu.',
    confidence: 0.95,
  },
  models: { category: 'data', purpose: 'Chứa model hoặc cấu trúc dữ liệu.', confidence: 0.9 },
  public: {
    category: 'assets',
    purpose: 'Chứa tài nguyên tĩnh được phục vụ trực tiếp.',
    confidence: 0.95,
  },
  routes: { category: 'routes', purpose: 'Chứa định nghĩa route hoặc endpoint.', confidence: 0.95 },
  routers: {
    category: 'routes',
    purpose: 'Chứa định nghĩa route hoặc endpoint.',
    confidence: 0.95,
  },
  scripts: {
    category: 'scripts',
    purpose: 'Chứa script tự động hóa hoặc công cụ bảo trì.',
    confidence: 0.95,
  },
  services: { category: 'services', purpose: 'Chứa logic dịch vụ hoặc tích hợp.', confidence: 0.9 },
  service: { category: 'services', purpose: 'Chứa logic dịch vụ hoặc tích hợp.', confidence: 0.9 },
  source: { category: 'source', purpose: 'Chứa mã nguồn của dự án.', confidence: 0.9 },
  src: { category: 'source', purpose: 'Chứa mã nguồn của dự án.', confidence: 0.9 },
  static: { category: 'assets', purpose: 'Chứa tài nguyên tĩnh của dự án.', confidence: 0.95 },
  test: { category: 'tests', purpose: 'Chứa kiểm thử tự động.', confidence: 0.95 },
  tests: { category: 'tests', purpose: 'Chứa kiểm thử tự động.', confidence: 0.95 },
  testing: { category: 'tests', purpose: 'Chứa kiểm thử tự động.', confidence: 0.95 },
  tools: { category: 'scripts', purpose: 'Chứa công cụ hỗ trợ phát triển.', confidence: 0.85 },
  __tests__: { category: 'tests', purpose: 'Chứa kiểm thử tự động.', confidence: 0.99 },
};

const APPLICATION_PURPOSES: Record<string, string> = {
  cli: 'Ứng dụng dòng lệnh và các lệnh vận hành.',
  daemon: 'Dịch vụ nền xử lý API, phân tích và đồng bộ.',
  desktop: 'Ứng dụng giao diện desktop.',
};

const PACKAGE_PURPOSES: Record<string, string> = {
  'analyzer-project': 'Phân tích công nghệ và cấu trúc dự án.',
  'core-domain': 'Chứa entities, ports và quy tắc nghiệp vụ cốt lõi.',
  contracts: 'Chứa schema và kiểu dữ liệu trao đổi giữa các ứng dụng.',
  'storage-sqlite': 'Lưu trữ graph và dữ liệu phân tích trong SQLite.',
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
  };
}

function countRecord(counts: Map<string, number>): Record<string, number> {
  return Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

function classifyDirectory(path: string): PurposeClassification {
  if (path === '.') {
    return {
      category: 'project-root',
      purpose: 'Gốc dự án; tổng hợp các thư mục và file đã được index.',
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
      confidence: 0.95,
    };
  }

  if (segments.length === 2 && segments[0] === 'apps') {
    const applicationName = segments[1] ?? '';
    return {
      category: 'application',
      purpose:
        APPLICATION_PURPOSES[applicationName] ??
        `Ứng dụng hoặc executable "${applicationName}" trong monorepo.`,
      confidence: APPLICATION_PURPOSES[applicationName] ? 0.95 : 0.8,
    };
  }

  if (segments.length === 2 && segments[0] === 'packages') {
    const packageName = segments[1] ?? '';
    return {
      category: 'library',
      purpose:
        PACKAGE_PURPOSES[packageName] ??
        `Package "${packageName}" có thể được tái sử dụng trong monorepo.`,
      confidence: PACKAGE_PURPOSES[packageName] ? 0.95 : 0.8,
    };
  }

  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const classification = DIRECTORY_PURPOSES[segments[index] ?? ''];
    if (classification) return classification;
  }

  return {
    category: 'unknown',
    purpose: 'Chưa đủ dữ liệu để suy luận chức năng; xem các file bằng chứng.',
    confidence: 0,
  };
}

export class DirectoryMapBuilder {
  build(files: FileNode[]): DirectoryMap {
    const nodes = new Map<string, MutableDirectoryNode>([['.', createNode('.', null)]]);

    for (const file of files) {
      const segments = normalizeFilePath(file.path);
      if (segments.length === 0) continue;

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
        parentPath = path;
      }

      const directDirectoryPath = directoryPaths[directoryPaths.length - 1] ?? '.';
      for (const path of directoryPaths) {
        const node = nodes.get(path);
        if (!node) continue;

        node.totalFileCount += 1;
        increment(node.languageCounts, file.lang || 'unknown');
        increment(node.roleCounts, file.roleTag || 'unknown');
        if (file.isLegacy) node.legacyFileCount += 1;
        if (node.evidencePaths.length < MAX_EVIDENCE_PATHS) {
          node.evidencePaths.push(file.path.replace(/\\/g, '/'));
        }
      }

      const directNode = nodes.get(directDirectoryPath);
      if (directNode) directNode.directFileCount += 1;
    }

    const directories: DirectoryMapNode[] = [...nodes.values()]
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((node) => {
        const classification = classifyDirectory(node.path);
        return {
          path: node.path,
          parentPath: node.parentPath,
          purposeCategory: classification.category,
          purpose: classification.purpose,
          confidence: classification.confidence,
          directFileCount: node.directFileCount,
          totalFileCount: node.totalFileCount,
          legacyFileCount: node.legacyFileCount,
          languageCounts: countRecord(node.languageCounts),
          roleCounts: countRecord(node.roleCounts),
          evidencePaths: node.evidencePaths,
        };
      });

    return {
      indexedFilesCount: files.length,
      directoryCount: directories.length,
      directories,
    };
  }
}

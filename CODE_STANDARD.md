# `CODE_STANDARD.md` — Chuẩn mực Mã nguồn & Kiểm thử

Mọi mã nguồn đóng góp vào `repo-brain` (bởi kỹ sư hoặc AI Agent) phải tuân thủ đầy đủ các quy chuẩn dưới đây.

---

## 1. Quy ước đặt tên (Naming Conventions)

| Đối tượng | Quy ước | Ví dụ đúng | Ví dụ sai |
| :--- | :--- | :--- | :--- |
| **Tên file & thư mục** | `kebab-case` | `sqlite-graph-repository.ts`, `scan-dashboard/` | `SqliteGraphRepo.ts`, `ScanDashboard/` |
| **Class, Interface, Type, Enum** | `PascalCase` | `RunFullScanUseCase`, `SymbolNode` | `runFullScanUseCase`, `symbol_node` |
| **Port Interface (`core-domain`)** | Tiền tố `I` + `PascalCase` | `IGraphRepository`, `ILanguageExtractor` | `GraphRepositoryPort`, `LanguageExtractor` |
| **Hàm, biến, method, tham số** | `camelCase` | `queryImpactSubgraph`, `hotspotScore` | `QueryImpactSubgraph`, `hotspot_score` |
| **Hằng số toàn cục / cấu hình** | `UPPER_SNAKE_CASE` | `DEFAULT_MAX_TOKENS`, `CO_CHANGE_THRESHOLD` | `defaultMaxTokens` |
| **Zod Schema & DTO liên kết** | `<Name>Schema` + `type <Name>` | `ImpactQueryInputSchema`, `ImpactQueryInput` | `impactQuerySchema` |
| **Test files** | `*.test.ts` hoặc `*.spec.ts` | `query-impact-subgraph.test.ts` | `test-impact.ts` |

---

## 2. Cấu trúc thư mục nội bộ

### Trong `packages/core-domain`
- `src/entities/`: Pure domain models, value objects và `Result<T, E>`.
- `src/ports/`: Chỉ chứa TypeScript interfaces (`I*`) và input/output types thuần domain.
- `src/use-cases/`: Mỗi use case là một class đơn nhiệm (`execute(input)`), nhận ports qua constructor (Dependency Injection).
- `src/index.ts`: Barrel export công khai.

### Trong các Infra Packages (`packages/storage-sqlite`, `analyzer-*`, `llm-synthesizer`, `context-compiler`)
- `src/`: Triển khai adapter tương ứng với port trong `core-domain`.
- `src/__tests__/` hoặc `test/`: Unit/integration tests dùng `:memory:` hoặc fixture tạm.

### Trong `apps/desktop` (Screen → Feature → Shared Layers)
- `src/app/`: Layout shell, `QueryClientProvider`, điều hướng màn hình.
- `src/screens/`: Các màn hình chính, import container component từ `src/features/*`.
- `src/features/<feature-name>/`: Cấu trúc chuẩn gồm `<FeatureName>.tsx` (Container Component chỉ nối hooks & layout), `index.ts`, `types.ts`, `hooks/`, `services/`, `stores/` (nếu có), và `components/<group>/`.
- `src/component/ui/`: Shadcn/ui primitives và UI custom (`text-underline`, `select`, ...).
- `src/component/shared/`: Thành phần dùng chung kết hợp từ `component/ui` và domain chung.
- `src/hooks/`, `src/constant/`, `src/lib/` (`utils.ts`, `axios/`, `react-query/`), `src/stores/`: Các tầng dùng chung toàn ứng dụng Desktop.

---

## 3. Chuẩn xử lý lỗi (`Result<T, E>`)

Trong **`packages/core-domain`** và các use case:
- **Không `throw` exception cho các lỗi nghiệp vụ dự đoán được** (ví dụ: đường dẫn repo không tồn tại, xung đột chưa được duyệt, cấu hình invalid, vượt giới hạn, lỗi parse file đơn lẻ).
- Bắt buộc trả về `Result<T, DomainError>` từ `packages/core-domain/src/entities/result.ts`:
  ```ts
  export type Result<T, E = DomainError> =
    | { ok: true; value: T }
    | { ok: false; error: E };
  ```
- Định nghĩa `DomainError` với trường `code` rõ ràng (ví dụ: `'INVALID_INPUT' | 'NOT_FOUND' | 'REPOSITORY_ERROR' | 'CONFLICT' | 'SYNC_FAILED' | 'LLM_ERROR'`), `message` dễ hiểu và `cause?: unknown`.
- Ở tầng biên giao tiếp ngoài cùng (**Fastify HTTP routes**, **MCP tool handlers**, **CLI commands**), chuyển đổi `Result` lỗi thành HTTP status code chuẩn (`400`, `404`, `409`, `500`), MCP tool error payload có `isError: true`, hoặc CLI exit code khác `0`.
- Chỉ cho phép `throw` khi gặp lỗi lập trình bất biến (invariant violation) ở startup composition root (ví dụ thiếu port cấu hình bắt buộc).

---

## 4. Chuẩn Structured Logging

- Mọi log tại `apps/daemon` và các adapter backend phải dùng định dạng **JSON có cấu trúc** (tương thích `Pino`), tối thiểu gồm các trường:
  - `level`: `'debug' | 'info' | 'warn' | 'error'`
  - `component`: Tên module phát sinh (`daemon.http`, `daemon.mcp`, `worker.scan`, `sync.orchestrator`, `llm.synthesizer`)
  - `correlationId`: Mã định danh xuyên suốt cho mỗi lần scan, sync hoặc MCP tool invocation
  - `projectId` / `durationMs` (khi phù hợp)
- **Nguyên tắc bảo mật log:**
  - **Tuyệt đối không log** API key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`), token xác thực, hoặc header bí mật.
  - **Không log toàn văn source code** của dự án đích vào log hệ thống; chỉ log `filePath`, `symbolCount`, `hash` rút gọn hoặc thống kê số lượng.

---

## 5. Chuẩn viết Unit Test & Integration Test

- Sử dụng **Vitest** (`vitest.config.ts`) cho toàn bộ workspace (tương thích cú pháp chạy nhanh `bun run test` và `bun test`).
- **Tổ chức test theo mô hình AAA (Arrange – Act – Assert):**
  - Đặt tên `describe` theo tên class/use case và `it` mô tả hành vi kỳ vọng rõ ràng.
  - Mỗi test phải độc lập, tự tạo fixture trong `os.tmpdir()` hoặc SQLite `:memory:` và dọn dẹp sạch trong `afterEach`.
- **Yêu cầu tối thiểu cho từng tầng:**
  - `core-domain`: Mock ports bằng in-memory stubs/fakes để kiểm chứng logic nghiệp vụ (Token Budget Guard, lọc `legacy_ignore`, Semantic Trigger).
  - `storage-sqlite`: Dùng SQLite `:memory:` thật (không mock `better-sqlite3`), kiểm chứng schema, FTS5 search, BFS 2-hop traversal và `co_changes`.
  - `context-compiler`: Kiểm chứng xuất đủ 3 tệp Context Pack chuẩn hóa (`BUSINESS_FLOWS.md`, `PROJECT_SPEC.json`, `DB_SCHEMA.json`) trong `.repo-brain/shared/` trên thư mục tạm và dọn bỏ file legacy.
- Không tắt/skip test (`it.skip`, `describe.skip`) hoặc nới lỏng assertion để làm xanh pipeline CI.

---

## 6. Chuẩn Git Commit & Branch

- **Tên nhánh (Branch naming):**
  - `feat/<mo-ta-ngan>` — Tính năng mới (ví dụ: `feat/java-spring-extractor`)
  - `fix/<mo-ta-ngan>` — Sửa lỗi (ví dụ: `fix/fts5-quote-escaping`)
  - `refactor/<mo-ta-ngan>` — Tái cấu trúc không đổi hành vi
  - `chore/<mo-ta-ngan>` — Cấu hình build, deps, docs, CI
- **Conventional Commits:**
  ```text
  <type>(<scope>): <mô tả ngắn ở thể mệnh lệnh>
  ```
  Các `type` hợp lệ: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `perf`, `build`.
  Ví dụ:
  - `feat(analyzer-ast): add spring controller route extractor`
  - `fix(core-domain): enforce legacy_ignore filter before bfs expansion`
  - `test(storage-sqlite): verify 2-hop bfs and co-change enrichment`

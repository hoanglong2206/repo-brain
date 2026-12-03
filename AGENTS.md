# `AGENTS.md` — Điểm vào dành cho AI Agent

> **Đọc file này đầu tiên** khi bắt đầu phiên làm việc trên repository **`repo-brain`**. File này được tự động nạp vào ngữ cảnh phiên làm việc; mọi quy tắc bên dưới là **bắt buộc**, kể cả với các yêu cầu vibe coding ngắn.

---

## 0. Quy tắc bất biến khi Vibe Coding & Thực thi Task

1. **Đọc trước khi sửa:** Với mọi thay đổi code hoặc dependency, **bắt buộc đọc** [AGENT_RULES.md](AGENT_RULES.md) và [CODE_STANDARD.md](CODE_STANDARD.md) (kèm [AGENT_WORKFLOW.md](AGENT_WORKFLOW.md) cho task thêm tính năng / fix bug / refactor).
2. **Bảo toàn Clean Architecture (`packages/core-domain` = 0 dependencies):**
   - Tuyệt đối không import `drizzle-orm`, `better-sqlite3`, `fastify`, `react`, `electron`, `web-tree-sitter`, `ai`, `pino`, `zod` hay `node:*` vào `packages/core-domain`.
   - Use cases phải trả về `Result<T, DomainError>`, không `throw` lỗi nghiệp vụ dự đoán được.
3. **Đồng bộ `packages/contracts`:** Mọi thay đổi schema REST/WS/MCP/Context Pack phải cập nhật đồng bộ tới toàn bộ producer (`daemon`, `context-compiler`) và consumer (`desktop`, `cli`, tests).
4. **Ranh giới `apps/desktop/src` (Bắt buộc tuân thủ khi sửa UI):**
   - `screens/` chỉ import Container Component từ `features/*` (không gọi API trực tiếp trong screen).
   - Mỗi `features/<feature-name>/` phải giữ cấu trúc: `<FeatureName>.tsx` (Container chỉ nối hooks & layout), `index.ts`, `types.ts`, `hooks/`, `services/`, `stores/` (nếu có), `components/<group>/`.
   - Giao tiếp Daemon qua `lib/axios/instance.ts` (`daemonAxios`) + `constant/api.ts` + `lib/react-query/` + `hooks/` (WebSocket); UI dùng primitives từ `component/ui/` (`shadcn/ui` + custom UI) và `component/shared/`. Tuyệt đối không import `daemon`, `storage-sqlite`, `core-domain`, `analyzer-*` vào `apps/desktop`.
5. **Dual Storage & Privacy:** Không ghi file cục bộ (`.sqlite`, `llm-cache.json`) vào `.repo-brain/shared/`; không gọi LLM ra ngoài khi `REPO_BRAIN_LLM_MODE=deterministic-only` hoặc `ollama-local`; không log secret/API key.
6. **Kỷ luật thư viện & kiểm thử:** Không tự ý cài thêm package npm khi chưa được duyệt; không skip/xóa test cũ; không tự coi là xong nếu chưa chạy `bun typecheck`, `bun lint`, `bun run test` (và `bun run build` khi đổi cấu trúc/exports).

---

## 1. Vai trò kỹ thuật của AI trong dự án này

Bạn đóng vai **Senior Full-Stack & Clean Architecture Engineer** bảo trì và phát triển **`repo-brain`** — một **Living Codebase Intelligence Engine** gồm Desktop App (Electron + React), Local Daemon (Fastify + Worker Threads + MCP Server), Thin CLI (Git Hooks) và bộ phân tích đa tầng.

Mục tiêu tối thượng khi thay đổi mã nguồn:
1. **Bảo toàn tuyệt đối Clean Architecture:** `packages/core-domain` không phụ thuộc framework/infra.
2. **Bảo vệ ranh giới Dual Storage:** Không bao giờ làm lẫn dữ liệu cục bộ (`.repo-brain/local/`) vào thư mục chia sẻ Git (`.repo-brain/shared/`).
3. **Giữ hợp đồng nhất quán:** Mọi thay đổi trong `packages/contracts` phải đồng bộ tới toàn bộ producer và consumer.
4. **Chứng minh bằng kiểm chứng thật:** Không kết luận hoàn thành nếu chưa chạy `typecheck`, `lint`, `test` và `build` (khi thay đổi cấu trúc/exports).

---

## 2. Bản đồ cấu trúc Monorepo & Trách nhiệm

| Đường dẫn | Workspace | Trách nhiệm chính |
| :--- | :--- | :--- |
| `packages/contracts` | `@repo-brain/contracts` | Zod schemas, DTOs, REST/WS event payloads, MCP tool input/output contracts, 4-layer Context Pack schemas. |
| `packages/core-domain` | `@repo-brain/core-domain` | **0 dependencies.** Entities (`SymbolNode`, `CodeEdge`, `DbEntity`, `BusinessFlow`, `LearnedRule`, `Result<T,E>`), Ports (`I*`), 5 Use Cases cốt lõi. |
| `packages/storage-sqlite` | `@repo-brain/storage-sqlite` | Drizzle ORM schema (8 bảng + `conflicts` + `symbols_fts` FTS5), `SqliteGraphRepository` triển khai `IGraphRepository`, BFS traversal + `co_changes`. |
| `packages/analyzer-ast` | `@repo-brain/analyzer-ast` | `LanguageExtractorRegistry` (`ILanguageExtractor`) + extractors cho TypeScript/JavaScript (`typescript` AST), Java (Spring), Python (FastAPI/Django) và Go (Gin/net-http). |
| `packages/analyzer-db` | `@repo-brain/analyzer-db` | `DbSchemaExtractor` (`IDbExtractor`) phân tích Prisma (`.prisma`) và SQL (`CREATE TABLE` trong `.sql`). |
| `packages/analyzer-git` | `@repo-brain/analyzer-git` | `GitIntelligenceMiner` (`IGitMiner`) chạy `git log` / `git diff` tính Recency Score, Co-change Matrix, Hotspot Score, Naming/Branch/Commit rules. |
| `packages/analyzer-project` | `@repo-brain/analyzer-project` | `ProjectProfiler`, `DirectoryMapBuilder`, `ConventionInspector` — phân loại dự án, chuẩn hóa cấu trúc thư mục & layer, kiểm tra naming/migration/DB/Git conventions hoàn toàn deterministic (0 token). |
| `packages/llm-synthesizer` | `@repo-brain/llm-synthesizer` | `VercelLlmSynthesizer` (`ILlmSynthesizer`) hỗ trợ `cloud`, `ollama-local`, `deterministic-only` kèm cache theo hash chữ ký hàm. |
| `packages/context-compiler` | `@repo-brain/context-compiler` | `SharedContextCompiler` (`IContextCompiler`) biên dịch 3 tệp Context Pack chuẩn hóa phục vụ App 2 (`BUSINESS_FLOWS.md`, `PROJECT_SPEC.json`, `DB_SCHEMA.json`) vào `.repo-brain/shared/`. |
| `apps/daemon` | `@repo-brain/daemon` | Composition Root (DI), Fastify REST + WebSocket hub, Worker Thread pool (`scripts/dev-daemon.mjs` watch từ repo root), Live Watcher, MCP Server (5 tools + Token Budget Guard, Stdio & Streamable HTTP). |
| `apps/cli` | `@repo-brain/cli` | Thin CLI với 4 lệnh: `init`, `install-hooks`, `notify-sync` (< 50ms timeout), `status`. |
| `apps/desktop` | `@repo-brain/desktop` | Electron shell (`.cts` → `.cjs`, không menu bar) + React 19 UI (`shadcn/ui`, `axios`, `@tanstack/react-query`, `zustand`, `@xyflow/react`) theo phân tầng `screens/` → `features/` → `component/` / `hooks/` / `constant/` / `lib/` / `stores/`. |

---

## 3. Bảng lệnh kiểm tra bắt buộc

Chạy các lệnh sau từ thư mục gốc repository:

| Mục đích | Lệnh chạy | Khi nào bắt buộc chạy |
| :--- | :--- | :--- |
| **Kiểm tra kiểu TypeScript** | `bun run typecheck` (hoặc `bun typecheck`) | Sau mọi chỉnh sửa `.ts` / `.tsx` / `tsconfig` |
| **Kiểm tra ESLint & ranh giới import** | `bun run lint` (hoặc `bun lint`) | Trước khi báo cáo hoàn thành bất kỳ task code nào |
| **Chạy toàn bộ tests (Vitest)** | `bun run test` | Sau khi sửa logic, bugfix hoặc thêm tính năng |
| **Chạy nhanh qua Bun test runner** | `bun test` | Kiểm tra nhanh trong vòng lặp phát triển |
| **Kiểm tra format Prettier** | `bun run format:check` | Trước khi chốt PR / commit |
| **Build toàn workspace** | `bun run build` | Khi thay đổi exports, `package.json`, `apps/daemon`, `apps/cli`, `apps/desktop` |
| **Kiểm tra phiên bản packages** | `bun run deps:versions` / `bun run deps:check` | Khi rà soát hoặc chuẩn bị nâng cấp thư viện |

---

## 4. Mục lục điều hướng tài liệu

| Tài liệu | Nội dung | Khi nào AI **BẮT BUỘC** phải đọc |
| :--- | :--- | :--- |
| [AGENT_RULES.md](AGENT_RULES.md) | Ranh giới kiến trúc, bảo mật, kỷ luật kỹ thuật | **Luôn đọc** trước khi sửa bất kỳ file code hoặc dependency nào |
| [AGENT_WORKFLOW.md](AGENT_WORKFLOW.md) | Quy trình từng bước cho Feature, Bugfix, Refactor, Learned Rule | Khi bắt đầu nhận task lập trình mới hoặc review PR |
| [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md) | Kiến trúc Headless-First, 4 chu kỳ, Dual Storage, Token Guard | Khi làm việc liên quan đến luồng dữ liệu, MCP, Sync, hoặc thay đổi kiến trúc |
| [CODE_STANDARD.md](CODE_STANDARD.md) | Quy ước đặt tên, `Result<T,E>`, cấu trúc `apps/desktop`, Pino log, Vitest, Git | Khi viết module mới, UI feature, error handling, logger hoặc unit test |
| [README.md](README.md) | Cài đặt, `.env`, cấu hình MCP, lệnh vận hành | Khi hướng dẫn người dùng hoặc chỉnh CLI / MCP / env config |

# `PROJECT_OVERVIEW.md` — Kiến trúc & Tư duy Thiết kế `repo-brain`

Tài liệu này mô tả thiết kế hệ thống của **`repo-brain`** (App 1 — Living Codebase Intelligence Engine), phục vụ quá trình onboarding kỹ sư và định hướng phát triển dài hạn.

---

## 1. Kiến trúc Headless-First (3 tiến trình độc lập)

`repo-brain` không nhúng logic phân tích trực tiếp vào UI Electron. Hệ thống tách thành **3 tiến trình tách biệt** để đảm bảo hiệu năng, khả năng chạy nền liên tục và phục vụ đồng thời cả con người (Desktop UI) lẫn AI Agent (App 2 qua MCP):

```text
+----------------------------------+          +-----------------------------------+
|  apps/desktop (Electron + React) |          |   App 2 / AI Coding Clients       |
|  - Scan Dashboard                |          |   (Cursor, Claude, Antigravity)   |
|  - Project Overview              |                                     |
|  - Convention Resolver           |          +-----------------+-----------------+
|  - Flow Explorer (React Flow)    |                            |
|  - Impact Simulator              |                            | MCP (Stdio / Streamable HTTP)
|  - Learned Rules Queue           |                            v
+----------------+-----------------+          +-----------------+-----------------+
                 | Local HTTP + WebSocket     |   apps/daemon (Node.js Process)   |
                 +--------------------------->|   - Fastify REST + WS Hub         |
                                              |   - MCP Server (5 Tools + Guard)  |
+----------------------------------+          |   - Worker Pool (AST / Git / DB)  |
|  apps/cli (Thin CLI in Git Hooks)|          |   - Incremental Sync Orchestrator |
|  - init / install-hooks / status |--------->|   - Composition Root (DI)         |
|  - notify-sync (< 50ms timeout)  | HTTP     +-----------------+-----------------+
+----------------------------------+                            |
                                                                v
                                              +-----------------------------------+
                                              |   Target Repository (.repo-brain) |
                                              |   - shared/ (Git committed)       |
                                              |   - local/graph.sqlite (.gitignored)
                                              +-----------------------------------+
```

### Lý do tách 3 tiến trình
1. **Desktop App (`apps/desktop`) thuần Presentation:** Chỉ render giao diện, quản lý UI state (Zustand) và server state (TanStack Query). **Đóng cửa sổ Desktop App không làm tắt Daemon**; AI Agent (App 2) và Git Hooks vẫn hoạt động bình thường.
2. **Local Daemon (`apps/daemon`) là trái tim xử lý:** Chạy độc lập trong background, giữ kết nối SQLite/FTS5 ổn định, đẩy các tác vụ nặng (parse AST, đọc `git log`) xuống **Worker Threads** để không nghẽn event loop của Fastify hoặc MCP Server.
3. **Thin CLI (`apps/cli`) siêu nhẹ cho Git Hooks:** Mỗi lần developer `git commit` hoặc `git merge`, hook chỉ chạy một HTTP request non-blocking/timeout ngắn (`< 50ms`) tới Daemon (`POST /projects/sync`) rồi thoát ngay. Thao tác Git của developer không bao giờ bị chậm.

---

## 2. Clean Architecture & Quy tắc phụ thuộc hướng vào trong

Monorepo áp dụng **Clean Architecture** nghiêm ngặt. Mọi phụ thuộc chỉ được phép trỏ vào trong (**Dependency Rule**):

```text
   apps/desktop    apps/daemon (Composition Root)    apps/cli
         \                 |                 /
          \                v                /
     packages/analyzer-*  packages/storage-sqlite  packages/llm-synthesizer  packages/context-compiler
                    \              |                    /               /
                     v             v                   v               v
                           packages/core-domain  (0 external dependencies!)
                     (Entities, Result<T,E>, Ports, Use Cases)
                                       ^
                                       | (DTO / Schema mapping tại Daemon & Adapters)
                           packages/contracts (Zod schemas, DTOs, MCP & WS contracts)
```

- **`packages/core-domain`** không chứa bất kỳ import nào tới `drizzle-orm`, `better-sqlite3`, `fastify`, `react`, `electron`, `web-tree-sitter`, `ai`, `node:fs` hay `node:child_process`. Toàn bộ I/O được trừu tượng hóa qua các Ports:
  - `IGraphRepository`
  - `ILanguageExtractor`
  - `IDbExtractor`
  - `IGitMiner`
  - `ILlmSynthesizer`
  - `IContextCompiler`
  - `IProjectProfiler`
- **`apps/daemon`** đóng vai trò **Composition Root**: khởi tạo concrete adapters (`SqliteGraphRepository`, `LanguageExtractorRegistry`, `DbSchemaExtractor`, `GitIntelligenceMiner`, `VercelLlmSynthesizer`, `SharedContextCompiler`) và inject vào 5 Use Cases trong `core-domain`.
- Ranh giới import được kiểm soát tự động bằng **ESLint (`no-restricted-imports`)**.

---

## 3. Luồng dữ liệu 4 chu kỳ vận hành

### Chu kỳ 1 — Full Scan & Phân tích lai (Deterministic First → LLM Synthesis)
```text
Target Repo
   │
   ├─[Pha 1: Deterministic 100%, không LLM]──────────────────────────────────┐
   │   ├── File Walker + SHA-256 hash                                        │
   │   ├── Technology Profiler (extensions + manifests) → Project Profile   │
   │   ├── Dependency Inventory (package.json + lockfile presence)           │
   │   ├── AST Extractor (TS/JS, Java plugin registry) → Symbols & Edges     │
   │   ├── DB Extractor (Prisma / SQL CREATE TABLE)    → DbEntities          │
   │   ├── Directory Map Builder (indexed paths) → Folder purpose & evidence│
   │   └── Git Intelligence Miner (git log stream)                           │
   │        ├── Recency Score (ưu tiên 90 ngày gần nhất tách chuẩn mới/cũ)   │
   │        ├── Co-change Matrix P(B|A)                                      │
   │        ├── Hotspot Score (tần suất commit fix:/hotfix:)                 │
   │        └── Naming / Branch / Commit regex patterns & Conflicts          │
   │                                                                         v
   │                                                SQLite (graph.sqlite + symbols_fts)
   │                                                                         │
   │   └── Profile/Directory Map/Dependency Inventory hiển thị ở Project Overview
   └─[Pha 2: LLM Synthesis (tùy mode, qua hash cache)]──────────────────────┘
       ├── Nén chữ ký hàm + cạnh đồ thị (không gửi tràn lan raw code)
       ├── Zod Structured Output → BusinessFlows (UI → API → Service → DB)
       └── Đề xuất Golden Exemplars & Conflict resolution hints
```

### Chu kỳ 2 — Human Curation & Compile Context Pack
```text
Developer trên Desktop UI
   ├── Project Overview: xem công nghệ, cấu trúc thư mục, architecture summary & domain glossary
   ├── Convention Resolver: Chọn chuẩn hiện hành, gắn cờ legacy_ignore cho module cũ
   ├── Flow Explorer: Xem/hiệu chỉnh sơ đồ React Flow, đánh dấu verified = true
   └── Bấm "Compile & Lock"
          │
          v
   CompileContextPackUseCase ──> IContextCompiler ──> .repo-brain/shared/*
```

Project Overview lấy technology profile và metrics từ project summary, directory map từ các file đã index,
architecture summary/domain glossary từ metadata scan hiện có hoặc `PLAYBOOK.md` đã biên dịch,
cùng inventory dependency tĩnh từ các `package.json` và Improvement Plan có bằng chứng về coverage,
cấu trúc, tài liệu, verification và range dependency khác nhau giữa các manifest.
Dependency Inventory không chạy package manager, cài package hay tra registry/CVE; các nguồn ngoài Node.js
chưa nằm trong phạm vi phân tích dependency ở giai đoạn này. Improvement Plan được tạo deterministic từ dữ liệu đã index,
không khởi chạy LLM synthesis mới;
Scan Dashboard vẫn chịu trách nhiệm scan, sync và compile.

### Chu kỳ 3 — Truy vấn động qua MCP (Token Budget Guard)
```text
App 2 gọi MCP Tool: query_impact_subgraph(query, entryFiles, depth=2, maxTokens=6000)
   │
   ├── 1. Tìm hạt giống (seed symbols): SQLite FTS5 match(query) + entryFiles
   ├── 2. Duyệt đồ thị BFS theo depth (mặc định 2-hop) trên edges
   ├── 3. Mở rộng láng giềng co-change có confidence_score > 0.6
   ├── 4. Lọc bỏ các file bị đánh dấu is_legacy = true (legacy_ignore)
   ├── 5. Gắn cảnh báo Hotspot cho file có hotspot_score cao
   └── 6. Token Budget Guard: ước lượng token từng nút/file, xếp hạng ưu tiên
          và cắt ngưỡng <= maxTokens (trả kèm truncated + estimatedTokens)
```

### Chu kỳ 4 — Đồng bộ gia tăng & Vòng lặp học ngược (Closed-Loop Learning)
```text
Developer git commit/merge
   └── .git/hooks/post-commit ──> repo-brain notify-sync (< 50ms)
          │
          v
   Daemon: RunIncrementalSyncUseCase
      ├── Chạy git diff --name-status <last_indexed_sha> HEAD
      ├── Chỉ re-parse các file Added / Modified / Deleted (1–3 giây)
      ├── Refresh Technology Profile để cập nhật ngôn ngữ và manifest
      └── [Semantic Trigger Gate]
             ├── Diff KHÔNG đổi exported signature, route hoặc DB schema → DỪNG (0 LLM call)
             └── Diff CÓ đổi public contract / route / DB schema        → Re-synthesize module liên quan

PR Review trên App 2
   └── Gọi MCP tool propose_learned_rule(...)
          │
          v
   SQLite (status = 'pending') ──> Desktop Learned Rules Queue
          │
          └── Developer bấm Approve ──> Ghi vào .repo-brain/shared/LEARNED_RULES.md
```

---

## 4. Kiến trúc lưu trữ kép (Dual Storage)

| Thư mục | Phạm vi Git | Nội dung & Vai trò |
| :--- | :--- | :--- |
| **`.repo-brain/shared/`** | **Commit vào Git** (dùng chung cả team & App 2) | `PLAYBOOK.md` (kiến trúc & glossary), `CONVENTIONS.json` (regex naming + `legacy_ignore`), `GIT_RULES.json` (mẫu branch/commit), `EXEMPLARS.json` (1–2 Golden Exemplars mỗi loại), `VERIFICATION.json` (lệnh `lint/typecheck/test/build` theo path), `LEARNED_RULES.md` (quy tắc đã được Approve kèm `scope_glob`). |
| **`.repo-brain/local/`** | **Thêm vào `.gitignore`** (chỉ mục cục bộ từng máy) | `graph.sqlite` (8 bảng dữ liệu + bảng ảo `symbols_fts` FTS5) và `llm-cache.json` (cache theo SHA-256 chữ ký hàm). |

Ranh giới này đảm bảo file nhị phân SQLite và cache cá nhân không bao giờ gây xung đột Git merge, trong khi tri thức kiến trúc đã duyệt luôn được chia sẻ nhất quán cho mọi thành viên và AI Agent.

---

## 5. Cơ chế bảo vệ chi phí & độ chính xác

1. **Token Budget Guard:**
   - Mọi phản hồi của `query_impact_subgraph` đều đi qua bộ đếm ước lượng token (`~4 chars/token`) với mức trần mặc định `6.000` tokens (có thể cấu hình theo request).
   - Thứ tự ưu tiên giữ lại: (1) Entry files & seed symbols khớp FTS5 trực tiếp → (2) Hàng xóm 1-hop & DB entities liên quan → (3) Hàng xóm 2-hop & cặp `co_changes` (`confidence_score > 0.6`). File `legacy_ignore` bị loại bỏ ngay từ bước lọc đồ thị.
2. **Semantic Trigger:**
   - Khi chạy đồng bộ gia tăng (`RunIncrementalSyncUseCase`), hệ thống so sánh tập chữ ký `exported` symbols, `EXPOSES_ROUTE` và `db_entities` trước và sau khi re-parse.
   - Nếu chỉ sửa body hàm nội bộ, comment, hoặc test mà không đổi public API / route / DB schema, Daemon bỏ qua hoàn toàn pha gọi LLM.
3. **3 chế độ LLM:**
   - `deterministic-only`: Chạy offline 100%, sinh Business Flows heuristic từ call graph + route → service → DB edges mà không gọi mạng.
   - `ollama-local`: Gửi chữ ký đã nén tới mô hình chạy cục bộ trên máy developer.
   - `cloud`: Dùng Vercel AI SDK gọi mô hình cloud (có cache theo hash để không tổng hợp lại module không đổi).

---

## 6. Lý do lựa chọn Tech Stack

- **Bun Workspaces + Turborepo + TypeScript Strict:** Tốc độ cài đặt/chạy script cực nhanh, build pipeline có cache theo workspace graph, kiểm soát type chặt chẽ giữa contracts và domain.
- **Electron + React 19 + Vite + Tailwind + `@xyflow/react` + `dagre` + Zustand + TanStack Query:** Electron chạy ổn định đa nền tảng mà không phụ thuộc Rust/Cargo toolchain trên máy developer; React Flow + Dagre trực quan hóa trực tiếp call graph/business flow và vùng ảnh hưởng.
- **Fastify + `@fastify/websocket` + Worker Threads + `@modelcontextprotocol/sdk`:** Fastify đạt throughput cao và schema validation gọn nhẹ; Worker Threads cô lập tác vụ CPU-bound (AST parsing); MCP SDK chính thức đảm bảo tương thích chuẩn cả `StdioServerTransport` lẫn `StreamableHTTPServerTransport`.
- **`better-sqlite3` + Drizzle ORM + SQLite FTS5:** Truy vấn đồng bộ siêu nhanh trên local disk không cần cài server DB rời; FTS5 cho phép tìm kiếm full-text symbol/signature tức thì; Drizzle cung cấp type-safe schema gọn nhẹ.
- **`web-tree-sitter` + TypeScript AST / Plugin `ILanguageExtractor`:** Hỗ trợ kiến trúc plugin đa ngôn ngữ (`TypeScript/JS`, `Java/Spring`, ...) với khả năng mở rộng an toàn.
- **Vercel AI SDK + Zod:** Chuẩn hóa structured output (JSON schema) khi tổng hợp luồng nghiệp vụ và dễ dàng chuyển đổi giữa provider cloud và Ollama local.

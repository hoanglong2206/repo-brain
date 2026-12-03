# `repo-brain` — Living Codebase Intelligence Engine

`repo-brain` (App 1) là hệ thống phân tích và quản trị tri thức mã nguồn sống (**Living Codebase Intelligence Engine**), giúp biến bất kỳ repository nào thành nguồn ngữ cảnh có cấu trúc, luôn đồng bộ theo Git và tối ưu hóa ngân sách token cho các AI Coding Agent (**App 2**) thông qua chuẩn **Model Context Protocol (MCP)**.

---

## 1. Bài toán `repo-brain` giải quyết

Các AI Agent thực thi task (App 2) thường gặp 4 vấn đề chí mạng khi làm việc với codebase thật:

1. **Context Drift (Ngữ cảnh lỗi thời):** Tài liệu `README` / wiki viết tay nhanh chóng lệch khỏi code sau vài chục commit.
2. **Legacy Trap (Học theo code cũ):** Codebase thường trộn lẫn mẫu thiết kế cũ (`legacy`) và chuẩn mới; nếu đọc ngẫu nhiên, AI dễ copy nhầm anti-pattern.
3. **Token Bloat (Tràn cửa sổ ngữ cảnh):** Đẩy cả repo hoặc các file không liên quan vào prompt làm tốn chi phí và giảm độ chính xác suy luận.
4. **Open-Loop Mistakes (Không học từ review):** Các góp ý sửa code trong Pull Request bị quên lãng ở các task sau.

`repo-brain` giải quyết triệt để qua **4 chu kỳ khép kín**:
- **Deterministic First → LLM Synthesis:** Phân tích chính xác 100% bằng AST (Tree-sitter/TS), DB Schema và Git Mining trước khi tổng hợp luồng nghiệp vụ.
- **Technology Profile:** Full Scan nhận diện ngôn ngữ từ phần mở rộng và framework/build tool/package manager/database từ manifest; kết quả có evidence path, phân biệt ngôn ngữ mới chỉ được nhận diện với ngôn ngữ đã có AST extractor.
- **Directory Map:** Hiển thị cây các thư mục có mã nguồn đã index, số file/ngôn ngữ/role và mục đích suy luận theo quy ước đường dẫn; mỗi mô tả có độ tin cậy và file bằng chứng, không đủ dữ liệu thì đánh dấu rõ.
- **Human-in-the-Loop (HITL):** Developer duyệt quy chuẩn, đánh dấu `legacy_ignore`, chỉnh sửa sơ đồ luồng nghiệp vụ và mô phỏng vùng ảnh hưởng trên Desktop App trước khi khóa Context Pack.
- **Incremental Sync & Semantic Trigger:** Git Hooks + Thin CLI đồng bộ gia tăng theo `git diff` trong 1–3 giây; chỉ gọi LLM khi thay đổi chữ ký public API, route hoặc DB schema.
- **MCP + Token Budget Guard + Closed-Loop Learning:** Phục vụ truy vấn đồ thị ảnh hưởng theo ngưỡng `maxTokens` (mặc định `6.000` tokens) và nhận góp ý PR review về hàng đợi duyệt `LEARNED_RULES.md`.

---

## 2. Tính năng chính

- **Kiến trúc Headless-First (3 tiến trình độc lập):**
  - `apps/daemon`: Local Daemon chạy nền (`Fastify` REST + WebSocket + Worker Threads + MCP Server Stdio & Streamable HTTP). Đóng Desktop App không làm tắt Daemon.
  - `apps/desktop`: Desktop App (`Electron` + `React 19` + `React Flow` + `TanStack Query`) gồm các màn hình: Dashboard, Repositories (thêm/sync/xóa kèm xác nhận), Settings và Project Workspace 3 tab (Overview & Architecture + DB Diagram, Business Flows, App 2 Context Pack).
  - `apps/cli`: Thin CLI gắn vào `.git/hooks` (`post-commit`, `post-merge`, `post-checkout`) để gửi tín hiệu `notify-sync` tới Daemon dưới 50ms.
- **Dual Storage trong dự án đích:**
  - `.repo-brain/shared/` (commit vào Git cho cả team & App 2): `BUSINESS_FLOWS.md`, `PROJECT_SPEC.json`, `DB_SCHEMA.json`.
  - `.repo-brain/local/` (`.gitignore` cục bộ từng máy): `graph.sqlite` (Knowledge Graph + FTS5) và `llm-cache.json`.
- **Ngôn ngữ & DB được phân tích AST/Schema (0 token):**
  - `TypeScript / JavaScript` (React, Next.js, NestJS, Express/Fastify)
  - `Java` (Spring), `Python` (FastAPI/Django), `Go` (Gin/net-http) — mở rộng qua plugin `ILanguageExtractor`
  - DB Schema: `Prisma` (`.prisma`), `Drizzle` (`.ts`/`.js`), `JPA Entity` (`.java`), `SQL Migrations` (`.sql`), và `Liquibase` (`.xml`/`.yaml`)
  - Technology Profile còn nhận diện thêm Rust, C#, PHP, Ruby, Kotlin, Swift, Scala, Dart, Elixir ở mức nhận diện project & thư mục.
- **3 chế độ LLM linh hoạt:** `deterministic-only` (không gửi dữ liệu ra ngoài), `ollama-local` (LLM cục bộ), `cloud` (OpenAI / Anthropic / Google qua Vercel AI SDK).

---

## 3. Yêu cầu môi trường

| Thành phần | Phiên bản khuyến nghị | Ghi chú |
| :--- | :--- | :--- |
| **Node.js** | `>= 22.0.0` (khuyến nghị `22` hoặc `24+`) | Chạy Local Daemon (`better-sqlite3@13`), Electron, Vitest |
| **Bun** | `>= 1.2.0` | Quản lý workspaces & chạy script nhanh |
| **Git** | `>= 2.35` | Bắt buộc có `git log`, `git diff`, Git Hooks |
| **Native Build Tools** | Python 3 + C++ Build Tools | Cần nếu `better-sqlite3` phải biên dịch native addon (Windows: Visual Studio Build Tools C++; macOS: Xcode CLT; Linux: `build-essential python3`) |

---

## 4. Cài đặt & Cấu hình

### Bước 1: Cài đặt dependencies
```bash
bun install
```

### Bước 2: Cấu hình biến môi trường (`.env`)
Sao chép tệp mẫu và chỉnh cấu hình theo nhu cầu:
```bash
cp .env.example .env
```

Chọn 1 trong 3 chế độ `REPO_BRAIN_LLM_MODE`:
1. **Chế độ bảo mật tối đa (mặc định — không dùng LLM):**
   ```env
   REPO_BRAIN_LLM_MODE=deterministic-only
   ```
2. **Chế độ LLM cục bộ (Ollama):**
   ```env
   REPO_BRAIN_LLM_MODE=ollama-local
   OLLAMA_BASE_URL=http://127.0.0.1:11434
   OLLAMA_MODEL=qwen2.5-coder:14b
   ```
3. **Chế độ Cloud LLM (Vercel AI SDK):**
   ```env
   REPO_BRAIN_LLM_MODE=cloud
   LLM_PROVIDER=openai
   OPENAI_API_KEY=sk-...
   LLM_MODEL=gpt-4o-mini
   ```

Các biến điều khiển Daemon khác:
```env
REPO_BRAIN_DAEMON_HOST=127.0.0.1
REPO_BRAIN_DAEMON_PORT=7432
REPO_BRAIN_LOG_LEVEL=info
```

---

## 5. Các lệnh chạy & kiểm chứng

### Chạy phát triển (Local Development)
```bash
# Chạy đồng thời cả Local Daemon (HTTP/WS/MCP) + Electron Desktop App qua Turborepo
bun run dev

# Chạy riêng Local Daemon (nền: Fastify REST + WebSocket + Streamable HTTP MCP)
bun run daemon

# Chạy riêng Desktop App (tự khởi động Vite UI + mở cửa sổ Electron)
bun run desktop

# Hoặc chỉ mở Vite UI trên trình duyệt (http://127.0.0.1:5173) nếu không cần cửa sổ Electron
bun run desktop:ui

# Chạy Thin CLI
bun run cli -- --help
```

### Kiểm tra phiên bản & cập nhật packages
```bash
bun run deps:versions       # Liệt kê dependency ở root/workspaces (4 nhóm) và kiểm tra bản mới qua bun outdated
bun run deps:check          # Kiểm tra nhanh các package có bản cập nhật mới qua bun outdated -r
bun run deps:update         # Cập nhật các package trong phạm vi semver an toàn (^)
bun run deps:update:latest  # Nâng cấp tất cả package lên phiên bản mới nhất (kể cả major)
```

`deps:versions` chỉ đọc manifest để lập danh sách; bước `bun outdated --recursive` tra cứu phiên bản mới
và có thể cần kết nối registry. Nếu root manifest không đọc được hoặc bước tra cứu thất bại, lệnh sẽ hiển thị
nguyên nhân và trả exit code khác 0; manifest workspace không hợp lệ sẽ được nêu thành cảnh báo. Script
không tự cài đặt hay cập nhật packages.

### Kiểm chứng chất lượng & Build
```bash
bun run typecheck   # Kiểm tra TypeScript strict trên toàn bộ workspaces (hoặc: bun typecheck)
bun run lint        # Kiểm tra ESLint + ranh giới Clean Architecture (hoặc: bun lint)
bun run test        # Chạy Vitest trên toàn monorepo
bun test            # Chạy kiểm thử nhanh qua Bun test runner
bun run build       # Build các packages và apps qua Turborepo
```

---

## 6. Kết nối MCP Server vào App 2 hoặc AI Clients

Local Daemon cung cấp **5 MCP Tools** (Stdio & Streamable HTTP):
1. `get_project_playbook(domains?: string[])`
2. `query_impact_subgraph(query: string, entryFiles?: string[], depth?: number, maxTokens?: number)`
3. `get_golden_exemplars(category: string)`
4. `get_verification_profile(affectedPaths: string[])`
5. `plan_task_context(task: string, entryFiles?: string[], maxTokens?: number)`

### Cách 1: Stdio Transport (Khuyên dùng cho Claude Desktop / Cursor / App 2 local process)
Đảm bảo đã chạy `bun run build` hoặc chạy trực tiếp qua `tsx`/`bun`:
```json
{
  "mcpServers": {
    "repo-brain": {
      "command": "node",
      "args": ["D:/DEV/Repo-Brain/apps/daemon/dist/mcp/stdio-entry.js"],
      "env": {
        "REPO_BRAIN_PROJECT_ROOT": "D:/path/to/target-repo",
        "REPO_BRAIN_LLM_MODE": "deterministic-only"
      }
    }
  }
}
```

### Cách 2: Streamable HTTP Transport (Kết nối vào Daemon đang chạy nền)
Khi Local Daemon đang chạy (`bun run daemon`), endpoint MCP Streamable HTTP mặc định nằm tại:
- `POST http://127.0.0.1:7432/mcp` (kèm header `x-repo-brain-project: D:/path/to/target-repo` hoặc query `?projectRoot=...`).

---

## 7. Tài liệu tham khảo nội bộ

- [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md): Kiến trúc tổng thể, 4 chu kỳ vận hành, Dual Storage, Token Budget Guard & Semantic Trigger.
- [CODE_STANDARD.md](CODE_STANDARD.md): Quy chuẩn code, `Result<T, E>`, Structured Logging, Testing và Git conventions.
- [AGENTS.md](AGENTS.md): Tài liệu điểm vào dành riêng cho AI Agent.
- [AGENT_RULES.md](AGENT_RULES.md): Ranh giới an toàn và kỷ luật kỹ thuật bắt buộc cho AI Agent.
- [AGENT_WORKFLOW.md](AGENT_WORKFLOW.md): Quy trình từng bước cho Feature, Bugfix, Refactor và Learned Rule extraction.

# `AGENT_RULES.md` — Nguyên tắc Cứng & Ranh giới An toàn (Guardrails)

Mọi thay đổi do AI Agent thực hiện trên `repo-brain` **không được phép** vi phạm các quy tắc dưới đây.

---

## 1. Quy tắc Kiến trúc (Architecture Guardrails)

1. **Bất khả xâm phạm `packages/core-domain`:**
   - **TUYỆT ĐỐI KHÔNG** import `drizzle-orm`, `better-sqlite3`, `fastify`, `@fastify/*`, `react`, `react-dom`, `@xyflow/*`, `electron`, `web-tree-sitter`, `ai`, `@ai-sdk/*`, `pino`, `simple-git`, `@modelcontextprotocol/*`, `commander`, hoặc bất kỳ module Node.js I/O (`node:fs`, `node:child_process`, `node:http`, `node:net`) nào vào `packages/core-domain`.
   - `packages/core-domain/package.json` phải giữ **0 runtime dependencies**.
   - Quy tắc này được kiểm tra tự động qua ESLint (`no-restricted-imports`). Không được thêm `eslint-disable` để lách rule ranh giới này.
2. **Bảo vệ tính nhất quán của `packages/contracts`:**
   - Không thay đổi tên trường, kiểu dữ liệu hoặc enum trong `packages/contracts` (REST, WebSocket, MCP Tools, Context Pack schemas) nếu chưa cập nhật đồng bộ toàn bộ producers (`apps/daemon`, `packages/context-compiler`) và consumers (`apps/desktop`, `apps/cli`, tests).
3. **Ranh giới Feature trong `apps/desktop`:**
   - Không import trực tiếp file nội bộ của `apps/daemon`, `packages/storage-sqlite`, hoặc `packages/analyzer-*` vào `apps/desktop`. Frontend chỉ giao tiếp qua `src/lib/axios` + `src/hooks` (WebSocket) và types từ `@repo-brain/contracts`.
4. **Giữ Daemon độc lập (Headless-First):**
   - Không đặt logic scan, parse AST, truy vấn SQLite hoặc MCP Server vào Electron main process (`apps/desktop/electron`). Toàn bộ nghiệp vụ phải chạy trong `apps/daemon`.

---

## 2. Bảo mật & Cách ly Dữ liệu (Security & Privacy Guardrails)

1. **Không rò rỉ Secret / Credentials:**
   - Không hardcode API keys, token hoặc mật khẩu vào mã nguồn, file test, hay file `.md`.
   - Không ghi giá trị biến môi trường nhạy cảm (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`) vào structured logs hoặc HTTP/MCP responses.
2. **Tuân thủ nghiêm ngặt chế độ LLM (`REPO_BRAIN_LLM_MODE`):**
   - Khi cấu hình là `deterministic-only`: **Tuyệt đối không** phát sinh bất kỳ HTTP request nào ra ngoài tới nhà cung cấp LLM.
   - Khi cấu hình là `ollama-local`: Chỉ được kết nối tới `OLLAMA_BASE_URL` cục bộ; không fallback lén sang cloud provider.
   - Khi cấu hình là `cloud`: Chỉ gửi chữ ký hàm đã nén & cấu trúc đồ thị module; không gửi file `.env`, secret hoặc toàn bộ kho mã nguồn thô.
3. **Bảo vệ ranh giới Dual Storage của dự án đích:**
   - Không ghi dữ liệu cục bộ (`graph.sqlite`, `llm-cache.json`, log tạm) vào `.repo-brain/shared/`.
   - Thư mục `.repo-brain/shared/` chỉ chứa đúng 6 tệp chuẩn hóa phục vụ team & App 2 (`PLAYBOOK.md`, `CONVENTIONS.json`, `GIT_RULES.json`, `EXEMPLARS.json`, `VERIFICATION.json`, `LEARNED_RULES.md`).
   - File `.repo-brain/local/` phải được đảm bảo nằm trong `.gitignore` của dự án đích khi khởi tạo (`repo-brain init`).

---

## 3. Kỷ luật Kỹ thuật (Engineering Discipline)

1. **Không tự ý thêm thư viện npm:**
   - Không chạy `bun add` / `npm install` hoặc thêm package mới vào bất kỳ `package.json` nào nếu chưa đề xuất rõ lý do, dung lượng/rủi ro và được người dùng xác nhận.
2. **Không sửa Migration SQLite đã phát hành:**
   - Khi schema trong `packages/storage-sqlite` đã được phát hành, không sửa ngược các migration cũ; mọi thay đổi bảng/cột phải tạo migration tăng tiến mới và bảo toàn dữ liệu hiện có.
3. **Không làm giả kết quả kiểm chứng:**
   - Không xóa, comment out, thêm `.skip` vào các test cũ, hoặc nới lỏng assertion để ép `bun run test` / `bun test` xanh.
   - Không tắt rule `strict` trong `tsconfig.base.json` hoặc thay bằng `@ts-ignore` / `any` tùy tiện để lách `typecheck`.
4. **Tôn trọng phạm vi Task:**
   - Không refactor hoặc sửa đổi các module không liên quan ngoài phạm vi yêu cầu hiện tại.
   - Luôn tôn trọng `legacy_ignore`: mọi gợi ý ngữ cảnh trả ra qua MCP `query_impact_subgraph` bắt buộc lọc bỏ file có `is_legacy = true`.

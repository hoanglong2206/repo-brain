# `AGENT_WORKFLOW.md` — Quy trình Vận hành cho AI Agent

Mọi tác vụ triển khai trong `repo-brain` phải đi theo chuỗi chuẩn mực dưới đây, sau đó áp dụng quy trình chuyên biệt cho từng loại task.

---

## Quy trình chuẩn bắt buộc cho mọi Task

```text
[1] Đọc yêu cầu & tài liệu liên quan (AGENTS.md, AGENT_RULES.md, CODE_STANDARD.md)
       │
       v
[2] Tìm files & contracts chịu ảnh hưởng (đọc có chọn lọc, kiểm tra Zod schemas & Ports)
       │
       v
[3] Lập kế hoạch ngắn (danh sách file sẽ sửa + chiến lược test)
    * Với task lớn / thay đổi contract / thêm dependency: CHỜ xác nhận trước khi code
       │
       v
[4] Triển khai theo từng bước nhỏ (Domain/Contracts → Adapters → Daemon/CLI/Desktop)
       │
       v
[5] Chạy đủ kiểm chứng: bun run typecheck && bun run lint && bun run test
    (chạy thêm bun run build nếu sửa exports, daemon, cli hoặc desktop)
       │
       v
[6] Tóm tắt ngắn gọn: files đã sửa, thay đổi chính, kết quả thực tế của từng lệnh test
```

---

## 1. Quy trình Thêm tính năng mới (New Feature)

Ví dụ: Thêm bộ phân tích ngôn ngữ mới (như Python hoặc Go) vào `packages/analyzer-ast`, hoặc thêm một MCP Tool mới trong `apps/daemon/src/mcp`.

1. **Kiểm tra Contract & Domain trước:**
   - Nếu có dữ liệu mới giao tiếp qua HTTP/WS/MCP/Context Pack: cập nhật Zod schema trong `packages/contracts`.
   - Nếu cần hành vi nghiệp vụ mới: kiểm tra hoặc mở rộng Port (`I*`) và Use Case trong `packages/core-domain`. Đảm bảo Use Case trả về `Result<T, DomainError>`.
2. **Triển khai Adapter / Plugin:**
   - Với ngôn ngữ mới: tạo class triển khai `ILanguageExtractor` trong `packages/analyzer-ast/src/extractors/` và đăng ký vào `LanguageExtractorRegistry`. Không sửa code lõi của `RunFullScanUseCase`.
   - Với MCP Tool mới: viết handler trong `apps/daemon/src/mcp/tools/`, validate input bằng Zod schema từ `packages/contracts`, gọi Use Case qua Composition Root và kiểm tra Token Budget nếu trả ngữ cảnh lớn.
3. **Cập nhật UI (nếu có):**
   - Chỉ thêm component trong `apps/desktop/src/features/<tên-feature>/` và endpoint tương ứng trong `src/shared/api-client.ts`.
4. **Kiểm thử & Kiểm chứng:**
   - Viết unit test mới với fixture cụ thể (cho extractor hoặc MCP tool).
   - Chạy `bun run typecheck`, `bun run lint`, `bun run test`.

---

## 2. Quy trình Sửa lỗi (Bugfix)

1. **Tái hiện lỗi bằng Test trước (Red):**
   - Tìm đúng tầng phát sinh lỗi (`core-domain`, `storage-sqlite`, `analyzer-*`, `daemon`, `cli`, `desktop`).
   - Viết một failing unit/integration test tái hiện chính xác kịch bản lỗi (ví dụ: FTS5 query chứa ký tự đặc biệt, BFS vượt quá `maxTokens`, `legacy_ignore` lọt vào subgraph, hoặc `notify-sync` không timeout).
2. **Sửa lỗi tối thiểu & đúng nguyên nhân gốc (Green):**
   - Chỉ sửa phần gây lỗi; giữ nguyên `Result<T, E>` và không phá contract hiện hành.
3. **Xác nhận không hồi quy (Regression Check):**
   - Test mới chuyển sang PASS; toàn bộ suite `bun run test`, `bun run typecheck`, `bun run lint` đều PASS.

---

## 3. Quy trình Refactor kiến trúc / Tối ưu hiệu năng đồ thị

Ví dụ: Tối ưu truy vấn BFS 2-hop, cải thiện tốc độ `SqliteGraphRepository` hoặc batch insert AST symbols.

1. **Đo lường & Khóa hành vi hiện tại:**
   - Đọc `PROJECT_OVERVIEW.md` phần Chu kỳ 1 & 3 để nắm rõ invariant (BFS depth, `co_change > 0.6`, `legacy_ignore` filter, `maxTokens` default `6000`).
   - Đảm bảo các test hiện có bao phủ đầy đủ đầu ra của hàm chuẩn bị tối ưu (bổ sung test nếu thiếu trước khi chạm code).
2. **Giữ nguyên Public Ports & Contracts:**
   - Tối ưu bên trong adapter (`packages/storage-sqlite`) bằng SQLite prepared statements, transaction batch, hoặc index phù hợp mà không làm rò chi tiết SQLite ra `IGraphRepository`.
3. **Kiểm tra boundary & độ chính xác:**
   - Chạy `bun run lint` để chắc chắn không vi phạm Clean Architecture imports.
   - Chạy `bun run test` và `bun run typecheck`.

---

## 4. Quy trình Review PR & Trích xuất Learned Rule

Chu kỳ khép kín đưa góp ý review từ App 2 / con người quay về tri thức nhóm:

1. **Nhận đề xuất từ PR review:**
   - App 2 hoặc reviewer gọi MCP tool `propose_learned_rule(prContext, reviewComment, suggestedScope)`.
   - `ProposeLearnedRuleUseCase` kiểm tra hợp lệ, chuẩn hóa tiêu đề/nội dung rule và lưu vào SQLite bảng `learned_rules` với `status = 'pending'`.
2. **Human Review trên Desktop UI:**
   - Developer mở màn hình **Learned Rules** trên `apps/desktop`, rà soát `rule_text`, `scope_glob` (ví dụ `apps/daemon/src/mcp/**`) và `source_pr`.
   - Bấm **Approve** hoặc **Reject** (hoặc chỉnh sửa `scope_glob` trước khi Approve).
3. **Cập nhật Context Pack dùng chung:**
   - Khi Approve (hoặc khi chạy **Compile & Lock**), `CompileContextPackUseCase` kết xuất toàn bộ rules có `status = 'approved'` vào `.repo-brain/shared/LEARNED_RULES.md`.
   - Developer commit `.repo-brain/shared/LEARNED_RULES.md` vào Git để mọi thành viên và App 2 tuân thủ ở các task tiếp theo.

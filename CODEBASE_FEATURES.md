# `CODEBASE_FEATURES.md` — Phân tích chi tiết Chức năng, Luồng Scan & Đầu ra Compile của `repo-brain`

> Tài liệu này tổng hợp từ việc đọc trực tiếp toàn bộ mã nguồn của repository `repo-brain`, mô tả chính xác các màn hình UI (`apps/desktop`), luồng Full Scan / Incremental Sync (`packages/core-domain`, `apps/daemon`, `packages/analyzer-*`), và cấu trúc đầu ra khi Compile Context Pack (`packages/context-compiler`).

---

## 1. Tổng quan Kiến trúc & Dual Storage

`repo-brain` được tổ chức theo mô hình Monorepo (Clean Architecture + Headless-First Daemon):

- **Apps:**
  - `apps/daemon`: Composition Root (DI), Fastify HTTP + WebSocket Hub (`/ws/events`), Worker Thread Pool (`ScanWorkerPool`), `WorkspaceWatcherManager`, và MCP Server (Stdio & Streamable HTTP `/mcp` với 5 tools).
  - `apps/desktop`: Electron + React 19 UI (`shadcn/ui`, `@tanstack/react-query`, `zustand`, `axios`, `@xyflow/react`, `dagre`).
  - `apps/cli`: Thin CLI (`init`, `install-hooks`, `notify-sync`, `status`).
- **Packages:**
  - `packages/contracts`: Zod schemas & DTOs dùng chung cho REST, WS, MCP và Context Pack.
  - `packages/core-domain`: 0 dependencies — Entities, Ports (`I*`) và Use Cases (`RunFullScanUseCase`, `RunIncrementalSyncUseCase`, `CompileContextPackUseCase`, `QueryImpactSubgraphUseCase`).
  - `packages/analyzer-ast`, `analyzer-db`, `analyzer-git`, `analyzer-project`: Các bộ phân tích mã nguồn, DB schema, lịch sử Git, cấu trúc thư mục và quy ước code.
  - `packages/llm-synthesizer`: Tổng hợp Business Flows (`deterministic-only`, `ollama-local`, `cloud`).
  - `packages/storage-sqlite`: Drizzle ORM + `better-sqlite3` (WAL mode + FTS5).
  - `packages/context-compiler`: `SharedContextCompiler` biên dịch Context Pack cho AI Agent (App 2).

**Nguyên tắc Dual Storage tại mỗi repository đích:**
- `.repo-brain/local/` *(gitignored)*: chứa `graph.sqlite`, `ast-cache.json`, `llm-cache.json`.
- `.repo-brain/shared/` *(commit lên Git)*: chứa đầu ra Context Pack đã compile (`BUSINESS_FLOWS.md`, `PROJECT_SPEC.json`, `DB_SCHEMA.json`, và `features/*.md` nếu ở chế độ shard).

---

## 2. Chi tiết từng Màn hình & Thành phần Chức năng (`apps/desktop/src`)

### 2.1. Shell, Điều hướng & Thành phần Toàn cục

- **Root (`apps/desktop/src/app/App.tsx`):**
  - Bọc `DesktopShell` trong `QueryClientProvider` (`appQueryClient`) và `TooltipProvider` (`delayDuration={120}`).
  - `DesktopShell` kết nối `useDaemonEvents()` (WebSocket `${daemonUrl}/ws/events`, tự động reconnect mỗi `2500ms` và invalidate React Query caches khi nhận `scan:completed`, `sync:completed`, `compile:completed`).
  - Render `<DesktopLayout>`, `<ScanModal />` (modal toàn cục) và `<Toaster />` (tối đa 5 toast góc dưới phải).
- **Routes (`apps/desktop/src/constant/routes.ts`):**
  1. `dashboard` (`/dashboard`, nhãn `"Dashboard"`, hiện trên Sidebar) → `<DashboardScreen />`
  2. `projects` (`/projects`, nhãn `"Repositories"`, hiện trên Sidebar) → `<ProjectListScreen />`
  3. `settings` (`/settings`, nhãn `"Settings"`, hiện trên Sidebar) → `<SettingsScreen />`
  4. `project` (`/project`, nhãn `"Project Workspace"`, ẩn trên Sidebar) → `<ProjectWorkspaceScreen />`
  - *Lưu ý:* File `apps/desktop/src/screens/ProjectOverviewScreen.tsx` có tồn tại và bọc `<ProjectOverview />`, nhưng không được export trong `screens/index.ts` hay mount trong `App.tsx`; thay vào đó `ProjectOverview` được render trực tiếp trong tab `overview` của `ProjectWorkspace`.
- **Layout Shell (`apps/desktop/src/component/layout/*`):**
  - `DesktopLayout`: Khung toàn màn hình (`h-screen overflow-hidden`) gồm `Sidebar` bên trái và cột phải gồm `Header` + `<main>` (`max-w-6xl`).
  - `Sidebar`: Hỗ trợ thu gọn/mở rộng (`w-64` ↔ `w-[64px]`), logo `"repo-brain / Codebase Intelligence"`, nút CTA chính `"Scan Repository"` (mở `ScanModal`), danh sách điều hướng (`Dashboard`, `Repositories`, `Settings`), và widget `<DaemonStatusPanel />` ở cuối.
  - `Header`: Thanh `h-14` chứa nút toggle thu gọn Sidebar (`PanelLeftClose` / `PanelLeftOpen`) và tiêu đề route đang mở.
  - `DaemonStatusPanel` (`component/shared/DaemonStatusPanel.tsx`): Poll `GET /health` mỗi `8000ms` (`useDaemonHealth`) và đọc `wsConnected` từ `useDesktopStore`, hiển thị trạng thái Daemon (`Connected` / `Offline`), WebSocket (`Live` / `Reconnecting`) và `Mode: <llmMode>`.
- **Global Store (`apps/desktop/src/stores/desktop.store.ts`):**
  - Quản lý `activeRoute`, `daemonUrl` (mặc định `http://127.0.0.1:7432`), `activeProjectId`, `wsConnected`, `sidebarCollapsed`, `scanModalOpen`, `scanProgress`, `lastEvent`, và `scanMetricsByProject` (lưu bền vào `localStorage` key `'repo-brain:scan-metrics'`).

### 2.2. Global Scan Modal (`features/scan-modal/ScanModal.tsx`)

- **Nhập & kiểm tra đường dẫn:**
  - Ô nhập `Repository Path` (debounce `300ms`) tự động gọi `POST /projects/validate-path` (`useScanModal`).
  - Nút `Browse` (hiển thị khi có Electron bridge `window.repoBrainDesktop`) gọi `selectDirectory()`.
  - Hiển thị trạng thái kiểm tra (`validating` / `valid` / `invalid`): nếu hợp lệ, hiện `resolvedPath` và các badge nhận diện (`isGitRepo` + `currentBranch` hoặc `"No .git"`, `"Node / TS"`, `"Java / Maven"`, `"Prisma"`, `"Indexed"`). Nếu lỗi, hiện `StatusBanner` (`tone="danger"`).
- **Thông báo engine & Tiến trình Live:**
  - Banner thông tin `"Zero-Token Static Engine (deterministic-only)"`.
  - Khi đang scan (`isScanning`), đọc `scanProgress` từ WebSocket để hiển thị pha hiện tại (`walking`, `technology`, `git`, `ast`, `db`, `linking`, `conventions`, `llm`, `storage`, `completed`), thông điệp, phần trăm `<Progress />` và các step pills.
- **Hành động:** Nút `Cancel` và `Start Full Scan` (`POST /projects/scan` với `{ projectRoot, llmMode: 'deterministic-only' }`, timeout `600_000ms`). Khi xong: ghi nhận metric qua `recordScanMetric`, invalidate query `projects`, đóng modal và điều hướng thẳng vào `ProjectWorkspace` của project vừa scan.

### 2.3. Màn hình 1: `DashboardScreen` (`features/dashboard/Dashboard.tsx`)

- **Dữ liệu:** `useProjects()` (`GET /projects` poll `5000ms`), `useDaemonHealth()`, `scanMetricsByProject`.
- **Thành phần chức năng:**
  - `PageHeader` (`"Intelligence Dashboard"`) kèm nút `"All Repositories (<count>)"` chuyển sang route `projects`.
  - **Lưới 4 `MetricCard`:**
    1. `Indexed Repositories` (tổng repo + tổng synthesized flows).
    2. `Total Files & Symbols` (tổng file + tổng AST symbols).
    3. `Latest Scan Performance` (thời gian scan gần nhất `ms` + tốc độ `files/sec`).
    4. `Daemon Engine` (`Online` / `Offline` + `Mode: <llmMode>`).
  - **`Recent Scanned Repositories`:** Hiển thị tối đa 3 repo gần nhất (sắp theo `completedAt` hoặc `lastSyncedAt`), click vào từng card để mở `ProjectWorkspace`; kèm badge số lượng files/symbols/flows, `"Compiled"`, branch, và thời gian scan.
  - **`Scan Performance & Index Telemetry`:** Bảng liệt kê toàn bộ repo với số `edgesCount`, `Duration` và `Throughput` (`files/s`).

### 2.4. Màn hình 2: `ProjectListScreen` (`features/project-list/ProjectList.tsx`)

- **Dữ liệu:** `useProjects()`, mutations Sync & Delete.
- **Thành phần chức năng:**
  - `PageHeader` (`"Indexed Repositories"`).
  - Thanh tìm kiếm lọc theo `name` hoặc `rootPath`.
  - Danh sách thẻ Repository: hiển thị `name`, badge `currentBranch`, badge `"Context Compiled"`, `rootPath`, thống kê (`filesCount`, `symbolsCount`, `edgesCount`, `flowsCount`) và `lastIndexedSha` (8 ký tự đầu).
  - **3 nút hành động trên mỗi repo:**
    - `Sync Changes`: gọi `POST /projects/sync` (`triggerSource: 'manual'`), invalidate `projects` và thông báo toast.
    - `Open Workspace`: gọi `openProjectWorkspace(proj.id)` mở màn hình chi tiết.
    - `Delete` (icon thùng rác): mở `Dialog` xác nhận `"Delete Repository Index?"` với checkbox `"Also delete .repo-brain/ folder on disk"` (mặc định bật) → gọi `DELETE /projects/:projectId?deleteArtifacts=true|false`.

### 2.5. Màn hình 3: `SettingsScreen` (`features/settings/Settings.tsx`)

- **Dữ liệu:** `useDesktopStore` (`daemonUrl`, `wsConnected`), `useDaemonHealth()`.
- **Thành phần chức năng:**
  - `PageHeader` (`"Engine & Settings"`).
  - **`Local Daemon Connection`:** Hiển thị badge `Daemon: Connected/Offline`, `WebSocket: Live/Reconnecting`, phiên bản `v<version>`; form chỉnh `Daemon HTTP Base URL` với nút `Apply` và `Reset` (về `http://127.0.0.1:7432`).
  - **`Zero-Token Scan Engine`:** Thẻ thông tin tĩnh mô tả chế độ `deterministic-only` (`0 LLM Tokens / Scan`).
  - **`Streamable HTTP MCP Endpoint`:** `<CodePreviewPanel>` chứa cấu hình JSON kết nối `${daemonUrl}/mcp` kèm header `x-repo-brain-project` và nút copy.

### 2.6. Màn hình 4: `ProjectWorkspaceScreen` (`features/project-workspace/ProjectWorkspace.tsx`)

Nếu chưa chọn project nào (`!activeProject`), hiển thị `<EmptyProjectState />` với nút quay về `Repositories`. Khi có project:

- **Header Workspace & Sync Banner:**
  - Nút quay lại `"Repositories"`, tên project, badge `currentBranch`, badge `"Context Compiled"`, `rootPath`.
  - Nút `"Sync Changes"` (`POST /projects/sync`) và `"Full Rescan"` (`POST /projects/scan` với `forceFull: true`).
  - `<SyncChangesCard />`: Banner có thể đóng (theo `report.syncedAt`) hiển thị `latestSyncReport` gồm: badge intent (`feature`, `bugfix`, `schema`, `refactor`, `removal`, `chore`), dải SHA (`fromSha -> toSha`), `headline`, `summaryLines`, `affectedFlowNames`, và phần mở rộng `"Inspect Diffs (<count>)"` liệt kê commits + thay đổi file/route/symbol/DB schema.

- **3 Tab chức năng:**

  1. **Tab `overview` (`"Overview & Architecture"`) → `<ProjectOverview />` (`features/project-overview/ProjectOverview.tsx`):**
     - Hook `useProjectOverview()` gọi `GET /projects/:id/overview`.
     - **Project Summary Card:** `name`, `rootPath`, `lastSyncedAt`, trạng thái `compiledAt`, `currentBranch`.
     - **`<ProjectMetricsGrid />`:** 4 `MetricCard` (`Indexed Files`, `AST Symbols & Routes`, `Graph Edges`, `Business Flows`).
     - **`<TechnologyProfileCard />`:** Phân loại dự án (`archetypeLabel`, độ tin cậy %, `subRoles`, `purposeSummary`, `primaryStack`), thanh phân bố ngôn ngữ (`AST` vs `Meta`), danh sách công nghệ theo nhóm (`framework`, `database`, `orm`, `ui-library`, `build-tool`, `package-manager`, `testing`) và cảnh báo phát hiện.
     - **`<DatabaseOverviewCard />`:** Hiển thị DB engines/ORMs, tổng số bảng & quan hệ, chip các bảng (tối đa 18 chip + `"+N more tables..."`), và nút `"Open DB Diagram"` mở **`<DbDiagramDialog />`**:
       - Modal cao `86vh` với 3 chế độ xem: `Focused Relations`, `Connected ER`, `Grouped Catalog`.
       - Có bộ lọc prefix bảng (`ALL`, `<prefix>_*`), sidebar tìm kiếm bảng/cột bên trái, canvas `@xyflow/react` + `dagre` ở giữa (node `DbTableNode`, `Background`, `Controls`, `MiniMap`; double-click ở Grouped Catalog sẽ nhảy vào `Focused Relations`), và panel inspector bên phải hiển thị cột (`PK`, kiểu dữ liệu, `NULL`/`NOT NULL`) cùng quan hệ khóa ngoại đi/đến có thể click.
     - **`<ConventionsCard />`:** Hiển thị các quy ước suy luận tĩnh: Files & Class Naming (style, confidence, suffixes, examples), Functions/Methods & Tests (+ constants & API route styles), DB & Migration Conventions, Logging Pattern (library, style, examples), và Git Branch & Commit Rules (`HEAD`, nhánh môi trường, branch patterns, commit format/types, recent commits).
     - **`<DirectoryMapCard />`:** Hiển thị `Normalized Structural Patterns`, bộ lọc theo architecture layer (`all`, `presentation`, `application`, `domain`, `infrastructure`, `data`, `shared`, `tooling`, `unknown`), ô tìm kiếm folder/file cấu hình, nút `Collapse` và `Refresh` (`GET /projects/:id/directory-map?refresh=true`), và cây thư mục có `Popover` chi tiết từng folder.

  2. **Tab `flows` (`"Business Flows (<flowsCount>)"`) → `<FlowExplorer />` (`features/flow-explorer/FlowExplorer.tsx`):**
     - Hook `useFlowExplorer()` gọi `GET /projects/:id/flows` và `GET /projects/:id/symbols?filePath=...`.
     - **`<FlowSidebar />`:** Chip lọc danh mục (`All`, `API Flows`, `UI Flows`), ô tìm kiếm (khi `flows.length > 3`), danh sách flow kèm badge `DB` (nếu có bước `db::`), số bước và preview đường đi.
     - **`<FlowCanvas />`:** Canvas `@xyflow/react` cao `540px` (chế độ chỉ đọc `viewMode="flow"` với `GraphNodeCard`, `Background`, `Controls`, `MiniMap`, công tắc `Hand`/`Select` và nhãn `"View only"`).
     - **`<NodeInspectorCard />`:** Khi click vào 1 node trên canvas:
       - Node `db`: liệt kê cột (`name`, `type`, `PK`, `null`) và quan hệ.
       - Node `file`: liệt kê AST symbols từ `GET /projects/:id/symbols` (`name`, `kind`, `exported`, khoảng dòng `L<start>-<end>`, `signature`).
       - Node `other`: hiển thị định danh logical node thô.

  3. **Tab `context` (`"App 2 Context Pack"`):**
     - **`<ProjectMetricsGrid />`**
     - **`<ContextPackPreviewCard />`:**
       - Gọi `GET /projects/:id/context-pack`. Hiển thị badge trạng thái (`compiled`, `Draft preview ready`, hoặc `ready`), nút `"Preview Output"` / `"Hide Preview"`, và nút `"Compile Context Pack"` (`POST /projects/:id/compile`).
       - Khi bật preview: hiển thị các tab cho file lõi (`BUSINESS_FLOWS.md`, `PROJECT_SPEC.json`, `DB_SCHEMA.json` kèm badge `Draft` nếu chưa ghi ra đĩa) và tab `"Feature Shards (<count>)"` cho `features/*` với dropdown `Select` + nút Previous/Next, render trong `<CodePreviewPanel />`.
     - **`<TaskBundleCard />`:**
       - Form nhập mô tả task và nút `"Generate Task Bundle"` (`POST /projects/:id/task-bundle`).
       - Hiển thị badge tóm tắt (`estimatedTokens`, `Flows`, `Files`, `Signatures`, `DB Tables`, `Next Migration`) và JSON bundle trong `<CodePreviewPanel />`.
     - **`<IntegrationPanelCard />`:**
       - Gọi `GET /projects/:id/integration-status`.
       - Nút `"Enable Live Watcher"` / `"Live Watcher: ON"` (`POST /projects/:id/watcher`) và `"Install Git Hooks"` / `"Reinstall Git Hooks"` (`POST /projects/:id/install-hooks`, disable nếu không có `.git`).
       - Badge trạng thái: `Git Repo`, `Live Watcher`, `post-commit`, `post-merge`, `post-checkout`, `Shared Pack Files: X/3`.
       - `<CodePreviewPanel />` hiển thị snippet JSON cấu hình MCP cho App 2 (Stdio + Streamable HTTP).

---

## 3. Luồng Scan & Incremental Sync — Logic từng Pha

### 3.1. Cơ chế kích hoạt & Điều phối Worker

1. **Full Scan (`POST /projects/scan` trong `apps/daemon/src/http/server.ts`):**
   - Validate bằng `TriggerScanRequestSchema`, lấy/tạo `ManagedProject` qua `registry.getOrCreateProject()`, và khóa tuần tự theo `project.id` qua `registry.runExclusive()` (`apps/daemon/src/project-registry.ts`) để tránh xung đột ghi SQLite.
   - Phát sự kiện WebSocket `scan:started`, gọi `workerPool.runScan(project, llmMode, onProgress)` (mỗi bước tiến trình phát `scan:progress`), sau khi xong lưu metadata cache (`namingRules`, `gitRules`, `exemplars`, `verificationProfiles`, `architectureSummary`, `domainGlossary`, `cachedOverview`) và phát `scan:completed` (hoặc `scan:failed` nếu lỗi).
   - **`ScanWorkerPool` (`apps/daemon/src/workers/worker-pool.ts`) → `scan-worker.ts`:**
     - Nếu chạy bản build JS (`scan-worker.js`) hoặc Bun runtime với `scan-worker.ts`, sẽ spawn `node:worker_threads` `Worker` với `{ repoId, projectRoot, sqlitePath, llmMode }`. Worker tự khởi tạo `SqliteGraphRepository` và các analyzer cục bộ, chạy `RunFullScanUseCase`, gửi `'progress'` / `'done'` / `'error'` qua `parentPort`, rồi đóng DB.
     - Nếu chạy TS trực tiếp trên Node không có JS worker build sẵn, fallback chạy `project.runFullScan.execute(...)` in-process.

2. **Incremental Sync (3 nguồn kích hoạt):**
   - **REST (`POST /projects/sync`):** Validate `IncrementalSyncRequestSchema`, chạy `runIncrementalSync.execute()` trong `registry.runExclusive`.
   - **CLI (`repo-brain notify-sync` trong `apps/cli/src/commands/notify-sync.ts`):** Được gọi từ Git hooks (`post-commit`, `post-merge`, `post-checkout`), gửi `POST /projects/sync` với `triggerSource: 'git-hook'` và timeout mặc định `45ms` (`<50ms` non-blocking).
   - **Live Watcher (`WorkspaceWatcherManager` trong `apps/daemon/src/watchers/workspace-watcher.ts`):** Bật/tắt qua `POST /projects/:id/watcher`. Dùng `fs.watch(projectRoot, { recursive: true })`, bỏ qua các thư mục (`/.git/`, `/.repo-brain/`, `/node_modules/`, `/dist/`, `/build/`, `/.turbo/`, `/target/`, `/vendor/`, `/__pycache__/`, `/.venv/`, v.v.), lọc theo `WATCHED_EXTENSIONS`, debounce `1500ms`, rồi gọi `runIncrementalSync.execute({ overrideChangedPaths })`.
   - Sau khi sync thành công: vô hiệu hóa `cachedOverview`; nếu `semanticChangeDetected && project.metadata.compiledAt` thì tự động re-compile Context Pack (`compile:completed`); cuối cùng phát `sync:completed`.

### 3.2. Chi tiết các Pha của Full Scan (`RunFullScanUseCase` — `packages/core-domain/src/use-cases/run-full-scan.ts`)

1. **Validate đầu vào:** Kiểm tra `projectRoot` không rỗng (`INVALID_INPUT`) và tồn tại trên đĩa (`NOT_FOUND`).
2. **Pha `walking` (`5%`):**
   - Chạy song song: `workspaceReader.listFiles()` (bỏ qua `DEFAULT_EXCLUDE_DIRS` và dot-dirs trừ `.github`, giữ `ALLOWED_EXTENSIONS` + file Liquibase XML/YAML trong thư mục migration/changelog), `workspaceReader.listFeaturedFiles()` (manifest/config như `package.json`, `pom.xml`, `tsconfig*.json`, `application*.yml`, `docker-compose*.yml`), và `workspaceReader.readAstCache()` (`.repo-brain/local/ast-cache.json`).
3. **Pha `technology` (`10%`):**
   - `projectProfiler.analyzeProject()` xác định `TechnologyProfile` (ngôn ngữ, framework, ORM, DB, build tools, testing, phân loại dự án).
4. **Pha `git` (`15%`):**
   - `gitMiner.mineRepository()` (cửa sổ `recencyWindowDays: 90`, `hotspotCommitPrefixes: ['fix:', 'hotfix:']`) tính Recency Score, Hotspot Score, Co-change Matrix, `namingRules`, `gitRules` và Git/naming `conflicts`.
5. **Pre-AST Metadata & Cache Setup:**
   - Đọc `existingFiles` (bảo toàn cờ `isLegacy`), `existingConflicts`, và `pathAliases` (từ `tsconfig*.json` và workspace `package.json`). Kiểm tra phiên bản cache `AST_CACHE_VERSION = 'v3'`.
6. **Pha `ast` (`20%` → `58%`):**
   - Xử lý theo batch `READ_EXTRACT_CONCURRENCY = 24` files (đọc tối đa `MAX_SCAN_FILE_BYTES = 512KB`/file), tính SHA-256 `contentHash`.
   - Nếu `ast-cache.json` khớp `contentHash`, tái sử dụng `FileExtractionBundle` (chỉ cập nhật `hotspotScore`, `isLegacy`, `updatedAt`). Ngược lại chạy `extractSingleFile()` (chạy `ILanguageExtractor` phù hợp đầu tiên + toàn bộ `IDbExtractor` phù hợp).
   - Cập nhật progress sau mỗi batch (`20 + round((processed/total)*38)%`) và ghi lại `.repo-brain/local/ast-cache.json`.
7. **Pha `db` (`62%`):**
   - Gọi `mergeDbEntities(allDbEntities)` để hợp nhất các khai báo DB từ SQL DDL, ALTER, Prisma, Drizzle, Liquibase và JPA `@Entity` (vẫn tách biệt nếu khác `schemaName`).
8. **Pha `linking` (`68%`):**
   - `linkCrossFileGraph()` (`graph-linker.ts`):
     - Phân giải `IMPORTS` (relative path, `pathAliases`, Java package imports, barrel re-exports tối đa sâu 3 tầng).
     - Phân giải `CALLS` và `IMPLEMENTS` thông qua `importBindings` / cùng package Java.
     - Tạo cạnh `USES_TABLE` từ `symbolTableHints` (trọng số `0.95`) và `tableHints` (`0.9`).
     - Liên kết FE/HTTP client `apiCallHints` tới backend `route` symbols (`EXPOSES_ROUTE`) thành cạnh `CALLS` (trọng số `0.92`), khớp HTTP method, URL segments, wildcard `:param`/`{param}`/`*` và tùy chọn bỏ prefix `/api`.
   - `detectMultiCategoryConflicts()` (`conflict-detector.ts`): gộp `gitResult.conflicts` với 5 cặp mẫu cạnh tranh (`http:axios` vs `http:fetch`, `state:zustand` vs `state:redux`, `db:orm` vs `db:raw-sql`, `ui:react-hooks` vs `ui:react-class`, `validation:zod` vs `validation:legacy`), chấm điểm dominance theo `recency * 0.65 + (count / total) * 0.35`, giữ nguyên `resolution` cũ.
9. **Pha `conventions` (`74%`, có điều kiện):**
   - Chạy khi được truyền `buildDirectoryMap` / `inspectConventions` (từ `scan-worker.ts`), tạo `DirectoryMap` và `ProjectConventionsSummary`.
10. **Pha `llm` (`82%`):**
    - Đọc `existingRules` (`getLearnedRules()`), gọi `llmSynthesizer.synthesize(...)` để tổng hợp `businessFlows`, `architectureSummary`, `domainGlossary`, `exemplars` và `learnedRules`.
11. **Pha `storage` (`92%`):**
    - Gọi `graphRepository.replaceFullScanSnapshot(...)`: thực thi trong 1 transaction SQLite duy nhất (`PRAGMA journal_mode = WAL`, `busy_timeout = 5000`, `foreign_keys = ON`), xóa dữ liệu cũ (`edges`, `symbols`, `symbols_fts`, `db_entities`, `co_changes`, `business_flows`, `conflicts`, `technology_profile`, `files` — giữ `learned_rules` và `sync_state` cho tới khi upsert) và ghi toàn bộ snapshot mới + chỉ mục FTS5.
12. **Verification Profiles & Pha `completed` (`100%`):**
    - Gọi `workspaceReader.detectVerificationProfiles()` (quét `package.json` scripts và `pom.xml`), phát sự kiện `completed` (`100%`).

### 3.3. Chi tiết Incremental Sync (`RunIncrementalSyncUseCase` — `packages/core-domain/src/use-cases/run-incremental-sync.ts`)

1. **Kiểm tra Baseline:** Đọc `syncState`. Nếu chưa có `lastIndexedSha` và không có `overrideChangedPaths` → trả về `reason: 'no_baseline_full_scan_required'`.
2. **Phát hiện thay đổi:** Dùng `overrideChangedPaths` (từ Watcher) kiểm tra `exists()` để phân loại `modified` / `deleted`, hoặc gọi `gitMiner.getDiffSince(projectRoot, lastIndexedSha)`. Nếu không có thay đổi và `headSha` trùng → trả về `reason: 'up_to_date'`.
3. **Chụp Before-Snapshot & Tìm Incoming Neighbors:** Lưu `beforeSymbols`, `beforeEdges`, `beforeDbEntities`, tính `beforeFingerprint = computeSemanticFingerprint(...)`, và tìm `incomingNeighborFiles` (các file 1-hop đang gọi tới file bị sửa/xóa).
4. **Xóa & Trích xuất lại có chọn lọc:** Xóa `deletedPaths` khỏi `files` và `business_flows`; với `upsertPaths` chạy lại `extractSingleFile()`, cập nhật `files`, `replaceFileSymbols()`, và merge `dbEntities` nếu có; đồng thời trích xuất in-memory các `incomingNeighborFiles`.
5. **Re-link cục bộ:** Chạy `linkCrossFileGraph()` cho các file cập nhật + neighbors, lọc cạnh xuất phát từ file đó và lưu qua `replaceFileOutgoingEdges()`.
6. **Semantic Trigger & Selective LLM Re-synthesis:**
   - Tính `afterFingerprint = computeSemanticFingerprint(...)` (chỉ hash chữ ký symbol exported/route, cạnh `EXPOSES_ROUTE`/`USES_TABLE` và schema DB).
   - Nếu `beforeFingerprint === afterFingerprint`: bỏ qua LLM (`llmInvoked = false`).
   - Nếu khác (`semanticChangeDetected = true`): gọi `selectIncrementalSynthesisScope()` thu hẹp phạm vi theo module domain + 1-hop neighbors + DB entities liên quan, chạy `llmSynthesizer.synthesize()`, xóa flows cũ theo `affectedList` và upsert flows mới.
7. **Cập nhật trạng thái & Báo cáo thay đổi (`sync-change-analyzer.ts`):** Chạy lại `projectProfiler.analyzeProject()`, cập nhật `technology_profile` và `sync_state`, gọi `buildSyncChangeReport()` để tạo `SyncChangeReport` (diff symbol/route/DB, phân loại intent commit `bugfix | feature | refactor | schema | removal | chore`, xác định `affectedFlowIds`/`affectedFlowNames`, tạo `headline` & `summaryLines`) và lưu qua `saveSyncReport()`.

### 3.4. Tóm tắt các Analyzer & Synthesizer

- **`packages/analyzer-ast`:** `LanguageExtractorRegistry` chứa 4 extractor (`TypeScriptLanguageExtractor`, `JavaSpringLanguageExtractor`, `PythonLanguageExtractor`, `GoLanguageExtractor`), trích xuất `SymbolNode[]`, `CodeEdge[]`, `imports`, `importBindings`, `reExports`, `tableHints`, `symbolTableHints`, `patternTags`, `apiCallHints`.
- **`packages/analyzer-db`:** `DbSchemaExtractor` phân tích Prisma (`.prisma`), SQL DDL/ALTER (`.sql`), Drizzle ORM (`.ts`/`.mts`/`.js`), Java JPA (`@Entity` trong `.java`), và Liquibase XML/YAML changelogs.
- **`packages/analyzer-git`:** `GitIntelligenceMiner` dùng `simple-git` (tối đa `300` commits) tính Recency, Hotspot, Co-change (commits có `2..30` files), Naming/Git rules, Conflicts, `getDiffSince()` và `getCommitRange()`.
- **`packages/analyzer-project`:**
  - `ProjectProfiler`: nhận diện ngôn ngữ, framework, ORM, DB, build/test tools và phân loại archetype dự án (deterministic).
  - `DirectoryMapBuilder`: ánh xạ thư mục vào `ArchitectureLayer` (`presentation`, `application`, `domain`, `infrastructure`, `data`, `shared`, `tooling`) và luồng phụ thuộc giữa các thư mục.
  - `ConventionInspector`: suy luận quy ước đặt tên file/class/function/migration/DB, logging pattern và Git conventions.
- **`packages/llm-synthesizer`:** `VercelLlmSynthesizer` tính `signatureDigest` (SHA-256) và kiểm tra `.repo-brain/local/llm-cache.json`. Khi cache miss: chạy `synthesizeDeterministic()` (0 token, dựng flow từ đồ thị kề) nếu là `deterministic-only`, hoặc gọi Vercel AI `generateObject()` với `LlmFlowOutputSchema` nếu là `ollama-local` / `cloud`.

---

## 4. Đầu ra khi Compile Context Pack (`packages/context-compiler`)

### 4.1. Kích hoạt & Dọn dẹp

- Thực hiện qua `CompileContextPackUseCase` (`packages/core-domain/src/use-cases/compile-context-pack.ts`) và `SharedContextCompiler` (`packages/context-compiler/src/shared-context-compiler.ts`).
- Kích hoạt bởi: `POST /projects/:id/compile`, hoặc tự động sau `POST /projects/sync` / `WorkspaceWatcherManager` khi `semanticChangeDetected === true` và dự án đã từng compile (`compiledAt` tồn tại). Ngoài ra `GET /projects/:id/context-pack` gọi `preview()` in-memory nếu thiếu file trên đĩa.
- Trước khi ghi vào `<projectRoot>/.repo-brain/shared/`, `SharedContextCompiler.compile()` xóa các file legacy (`PLAYBOOK.md`, `CONVENTIONS.json`, `GIT_RULES.json`, `EXEMPLARS.json`, `VERIFICATION.json`, `LEARNED_RULES.md`) và xóa đệ quy thư mục `features/`.

### 4.2. Các File Đầu ra tại `.repo-brain/shared/`

Luôn sinh ra **3 file lõi**:
1. `PROJECT_SPEC.json`
2. `DB_SCHEMA.json`
3. `BUSINESS_FLOWS.md`

Và sinh thêm **các file shard** khi `businessFlows.length > 20` (`FEATURE_SHARD_THRESHOLD = 20`):
4. `features/<toSafeSlug(featureKey)>.md` (mỗi feature cluster 1 file).

### 4.3. Chi tiết nội dung từng File

#### A. `PROJECT_SPEC.json` (`ProjectSpecPackSchema` — v`2.0.0`)
- `version`, `generatedAt`, `projectName`, `architectureOverview`.
- `projectClassification`: kết quả phân loại archetype từ `TechnologyProfile` (hoặc `null`).
- `techStack`: `{ languages, frameworks, databases, orms, uiLibraries, buildTools, testing }` (đã deduplicate từ `technologyProfile.findings`).
- `normalizedDirectoryStructure`:
  - `patterns`: `directoryMap.normalizedPatterns`
  - `layerSummary`: map `layer -> string[]` (tối đa **15** đường dẫn mỗi layer)
  - `whereToCreate`: gợi ý thư mục tạo mới ngắn nhất cho 11 slots (`controller`, `serviceInterface`, `serviceImpl`, `repository`, `entity`, `dto`, `constant`, `migration`, `uiScreen`, `uiFeature`, `test`)
  - `whereToCreateByScope`: gom nhóm `whereToCreate` theo `backend`, `frontend`, `shared`
- `codeConventions`: `ProjectConventionsSummary | null`
- `activeNamingRules`: `Array<{ scope, pattern, description, confidence }>`
- `gitRules`: `{ branchPatterns, commitMessageRegex, commitFormat, commitTypes, prChecklist }`
- `exemplars`: `Array<{ category, title, filePath, reason, symbols }>`
- `verificationProfiles`: `Array<{ scopeGlob, moduleName, commands: { lint?, typecheck?, test?, build? } }>`

#### B. `DB_SCHEMA.json` (`DbSchemaPackSchema` — v`2.0.0`)
- `version`, `generatedAt`, `engines` (tên DB/ORM), `totalTables`, `totalRelations`.
- `nextMigrationSequence`: số thứ tự migration kế tiếp suy luận từ tên file (dạng `03` cho `NN.ddl_*` hoặc `V<N+1>` cho Flyway `VN__*`, hoặc `null`).
- `schemas`: `Array<{ schemaName, tableCount, tableStyle }>` (`UPPER_SNAKE_CASE | snake_case | PascalCase | Mixed | N/A`).
- `tables`: từng bảng gồm `tableName`, `schemaName`, `mappedSymbolId`, `columns` (`name, type, nullable, isPrimaryKey`), `relations` (`field, targetTable, kind`), `referencedBy` (quan hệ FK trỏ tới bảng này), `referencedInCodeFiles` (các file code có cạnh `USES_TABLE`), và `highFanIn` (`true` nếu `referencedBy.length >= 3 || referencedInCodeFiles.length >= 4`).

#### C. `BUSINESS_FLOWS.md`
Được gom nhóm bởi `buildFeatureClusters()` (`packages/context-compiler/src/flow-clustering.ts`) theo `featureKey` và các `CanonicalChainCluster` (sắp theo số endpoint giảm dần). Gồm 6 phần:
1. **`## 1. App 2 Single-Read Rules & Task Execution Playbook`**: phân loại dự án, quy mô index, `Next DB Migration Sequence`, `Where to Create New Files`, `Golden Exemplars` (tối đa 4), `Verify Commands` (tối đa 3), `legacy_ignore` (tối đa 8), và 3 Task Execution Recipes.
2. **`## 2. Feature & Resource Routing Matrix`**: bảng Markdown tóm tắt mỗi feature (`Keywords / Aliases`, `Sample Entrypoints`, `Controller / UI`, `Service & Repo`, `DB Tables`, `Canonical Flow & Risk`).
3. **`## 3. Normalized Architecture Flow Blueprint`**: tóm tắt blueprint cho `API Flow`, `UI Flow`, `Background/Event Flow` và `normalizedPatterns`.
4. **`## 4. End-to-End Business Flow Chains`**:
   - Chế độ *Sharded* (`> 20` flows): in chuỗi chính (tối đa 5 endpoints) + tối đa 3 chuỗi mở rộng (tối đa 3 endpoints/chuỗi), phần còn lại nằm trong `features/<slug>.md`.
   - Chế độ *Non-sharded* (`<= 20` flows): in toàn bộ cluster (tối đa 12 endpoints/chuỗi) + tối đa 10 `Key Public Signatures & Guards`.
   - Kèm `Linked Tests` (tối đa 6), `Hotspot Alert` (tối đa 4, `hotspotScore >= 0.35`) và `Co-change Coupling` (tối đa 2 cặp trên trang chính).
5. **`## 5. Inline Key Database Summary`** *(ẩn nếu không có bảng)*: tối đa 20 bảng (mỗi bảng tối đa 10 cột + danh sách FK).
6. **`## 6. Recent Sync Changes`** *(ẩn nếu chưa có `latestSyncReport`)*: `dominantIntent`, `headline` và tối đa 5 `summaryLines`.

#### D. `features/<slug>.md` *(chỉ có khi `businessFlows.length > 20`)*
- Header (`projectName`, `featureKey`, `compiledAt`, `flowsCount`, `keywords`).
- `## 1. Execution Flow Clusters & Exact Dispatch Map`: toàn bộ cluster (tối đa 50 endpoints/cluster).
- `## 2. Key Public Signatures & Guards`: tối đa 14 signatures.
- `## 3. Feature Database Entities`: các bảng DB liên quan (tối đa 18 cột/bảng).
- `## 4. Tests, Hotspots & Co-change Alerts`: `linkedTests` (tối đa 6), `hotspots` (tối đa 4), `coChanges` (tối đa 4).

### 4.4. Tiêu thụ qua Task Bundle & MCP Server (`task-bundle.ts` & `mcp-server.ts`)

- **`buildTaskContextBundle` (`apps/daemon/src/task-bundle.ts`):**
  - Chạy `queryImpactSubgraph.execute({ query: task, depth: 2, maxTokens: 5000 })` kết hợp đọc `PROJECT_SPEC.json` và `DB_SCHEMA.json` trên đĩa.
  - Trả về gói ngữ cảnh giới hạn kích thước: `matchedFlows` (tối đa 12), `impactFiles` (tối đa 40), `keySignatures` (tối đa 35), `dbImpactTables` (tối đa 15 bảng, 20 cột/bảng), `whereToCreate`, `nextMigrationSequence`, `matchedExemplars` (tối đa 4), `verificationProfiles` lọc theo `scopeGlob`, và `estimatedTokens`.
- **`createRepoBrainMcpServer` (`apps/daemon/src/mcp/mcp-server.ts`) — 5 MCP Tools:**
  1. `get_project_playbook`: đọc `BUSINESS_FLOWS.md` (hỗ trợ lọc theo `domains`).
  2. `query_impact_subgraph`: truy vấn FTS5 + 2-hop BFS + Co-change + Hotspot với Token Budget Guard.
  3. `get_golden_exemplars`: đọc `exemplars` từ `PROJECT_SPEC.json` (lọc theo `category`).
  4. `get_verification_profile`: đọc `verificationProfiles` từ `PROJECT_SPEC.json` (khớp `scopeGlob` theo `affectedPaths`).
  5. `plan_task_context`: gọi `buildTaskContextBundle()` cho task cụ thể.

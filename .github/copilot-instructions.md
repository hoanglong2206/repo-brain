# GitHub Copilot Repository Instructions (`repo-brain`)

Before proposing or applying code changes in `repo-brain`:
1. Follow all guardrails and workspace boundaries in `AGENTS.md` and `AGENT_RULES.md`.
2. Follow naming, `Result<T, E>`, logging, and `apps/desktop/src` layered UI rules (`screens/` -> `features/` -> `component/` / `hooks/` / `constant/` / `lib/` / `stores/`) in `CODE_STANDARD.md`.
3. Follow the task execution workflow in `AGENT_WORKFLOW.md` and verify with `bun typecheck`, `bun lint`, and `bun run test`.

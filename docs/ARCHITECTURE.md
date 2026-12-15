# AI Team Hub — Architecture Assessment & Technical Roadmap

> Phase 1 deliverable. This document records the assessment of the existing
> codebase as found at commit `39fc132` and the incremental roadmap used to
> transform it into an autonomous multi-agent workforce with full Android
> support. It is kept up to date as phases land.

## Status (all 7 phases complete)

| Phase | Scope | Status |
|---|---|---|
| 1 | Roadmap & assessment | ✅ |
| 2 | Workforce, spawning, messages, checkpoints, pause/resume, model routing | ✅ |
| 3 | Universal providers, capability registry, web-session hardening | ✅ |
| 4 | Workspaces, sandboxed exec, approval gates, artifacts/export | ✅ |
| 5 | Independent AI Jury (6 reviewers + judge, blocking, post-hoc) | ✅ |
| 6 | Android app (Capacitor shell + CI-built APK) | ✅ |
| 7 | Accounts/sessions, audit, rate limits, security tests | ✅ |

Verification: `npm test` → server 125 tests + mobile 13 tests, all green;
`npm run typecheck` clean across server, web and mobile workspaces.

---

## 1. Assessment of the existing system

### What already works (preserved)

| Area | Status at baseline | Notes |
|---|---|---|
| Gateway | ✅ | `apps/server` Express + `http-proxy` serves API, WebSocket hub and proxies the Next.js console on one port. |
| Persistence | ✅ | Dialect-agnostic `SqlDb` (SQLite via `node:sqlite`, PostgreSQL via `pg`), forward-only migrations, JSON-as-TEXT columns so DDL is portable. |
| Provider adapters | ✅ | Plugin layer: `OpenAiAdapter` (covers Groq/Perplexity/OpenRouter/Ollama/LM Studio/custom), `AnthropicAdapter`, `GeminiAdapter`, `MockAdapter`. `createAdapter` is the single factory. |
| Credentials | ✅ | AES-256-GCM encryption at rest (`util/crypto.ts`), key previews only in API responses. |
| Orchestration | ✅ | Planner LLM → validated DAG (zod + cycle detection + JSON repair) → topological waves → parallel/sequential execution → reviewer verdict → writer revision pass → finalize. |
| Reliability | ✅ | Retries with provider failover, `Retry-After`-aware rate-limit handling, cancellation, cost/token accounting, PII redaction, local-only mode. |
| Live UI | ✅ | React Flow workflow graph, per-task token streaming over WebSocket with reconnect, compare-a-vote-merge flow, spend dashboards. |
| Tests | ✅ | 50 vitest tests (unit + integration incl. WS streaming and failover) — all green at baseline. |

### Gaps vs. the mission

1. **Roles** — only 7 fixed roles; no specialist workforce (architect, Android dev, security auditor…), no dynamic agent creation.
2. **Providers** — 9 presets; missing NVIDIA NIM, Together, DeepSeek, Mistral, Cerebras, Fireworks. No model-capability registry or model-selection engine. Web-session connectors expose raw session headers to the client and have no expiry/permission model.
3. **Coordination** — no structured agent-to-agent messages, no shared structured communication channel beyond concatenated task outputs.
4. **Execution** — no real project workspaces (agents cannot create files), no code execution, no artifacts/version history/git, no approval gates for high-impact actions.
5. **Quality control** — single linear reviewer; no independent multi-perspective jury, no blocking of delivery on critical issues.
6. **Persistence** — runs do not survive restarts; no checkpoints, no pause/resume.
7. **Accounts** — shared `HUB_TOKEN` only; no users, login, sessions, project-level permissions, audit logs, notifications.
8. **Android** — none.
9. **Security hardening** — no rate limiting, no audit trail, session headers stored in plaintext, no cost budgets.

### Architectural principles adopted

- **Incremental evolution, not rewrite.** Every change extends existing seams: `ROLES` maps, `createAdapter`, `ToolRegistry`, migrations, `Orchestrator` phases.
- **One business logic.** Android is a Capacitor shell over the same Next.js console + same `/api/v1` backend — zero duplicated logic.
- **Honest capability claims.** Model capabilities come from a conservative registry with `source` attribution (`registry` / `declared` / `unknown`); unverified features are never advertised.
- **No fake integrations.** Browser-based providers are explicit, permissioned, expiring `web-session` connectors against user-hosted bridges — never screen-scraping or CAPTCHA bypass.

---

## 2. Roadmap

### Phase 2 — Autonomous workforce & advanced orchestration
- 16 specialist roles + legacy role aliases (equivalence groups) in `ROLES`, planner schema, mock provider and web console.
- **Dynamic agent spawning**: a plan may reference a role the team lacks → engine creates the agent (persisted, marked `spawned`) and routes its model through the selection engine.
- **Structured agent messages**: `send_message` tool + `agent_messages` table + WS `message` events; messages addressed to a role are injected into that agent's next prompt (bounded, no free-running conversations).
- **Checkpoints / resume / pause**: run checkpoint JSON after every wave; on boot, interrupted runs are re-queued and resume from persisted task state; `pause`/`resume` endpoints.
- **Model selection engine** (`core/router.ts`): task-type → capability/cost/latency-aware model choice with fallback chains.

### Phase 3 — Universal provider integrations
- Presets for NVIDIA NIM, Together AI, DeepSeek, Mistral, Cerebras, Fireworks AI (all OpenAI-compatible) — full API list covered.
- Explicit provider **categories**: `api` · `oauth` · `browser_session` · `local` · `mock`.
- Web-session hardening: session headers encrypted at rest and never returned to clients, `expires_at` with reconnection flow, per-provider isolation, permission manifest.
- Capability detection: `GET /providers/:id/capabilities`, health checks, model discovery (existing `listModels`), rate-limit + error taxonomy.

### Phase 4 — Real project execution & artifacts
- Per-project **workspaces** (`data/workspaces/<projectId>`) with path-jailed read/write tools, file CRUD API, **version history**, zip **export** and best-effort **git** commits.
- **Sandboxed execution**: `run_command` allowlist (no shell), jailed cwd, stripped env, timeouts, output caps; destructive patterns blocked.
- **Approval gates**: high-impact tasks (deploy/publish/production) pause the run until the owner approves or rejects.
- Cost **budgets** per project enforced by the engine.

### Phase 5 — Independent AI Jury
- Six independent reviewers (technical, security, UX, business, performance, critic) score the solution **without seeing each other**.
- A judge synthesizes reviews into a readiness decision; critical issues **block delivery** (run → `blocked`) and trigger up to two automatic revision rounds.
- `reviews` persistence + Review Center UI + `POST /runs/:id/jury` for post-hoc evaluation.

### Phase 6 — Android application
- Capacitor evaluated first (decision record in `docs/ANDROID.md`): the existing Next.js console already implements every required screen, so wrapping it guarantees **zero business-logic duplication** and a genuinely native shell (share intent, local notifications, secure preferences, offline/error/reconnection states).
- Android Studio project generated under `apps/mobile/android`, CI workflow (`.github/workflows/android.yml`) builds the installable APK; see `docs/ANDROID.md`.

### Phase 7 — Security, testing, production readiness
- Users/sessions (scrypt-hashed passwords, hashed session tokens, httpOnly cookies + bearer support), first-user-admin, project-level permissions.
- Audit log, API/login rate limiting, notification center, PII redaction retained.
- Tests for every new subsystem (target: ~100+ tests), full typecheck/build, deployment docs.

---

## 3. Data model additions (migration `002_workforce`)

| Table / column | Purpose |
|---|---|
| `users`, `sessions` | Accounts, login, sessions |
| `agent_messages` | Structured agent-to-agent communication |
| `reviews` | AI Jury reviewer + judge decisions |
| `approvals` | High-impact action approval gates |
| `notifications` | Completed tasks, approval requests, jury verdicts |
| `file_versions` | Workspace file version history |
| `audit_logs` | Security audit trail |
| `runs.checkpoint` | Wave-level execution checkpoint (resume) |
| `providers.expires_at`, `providers.meta` | Session expiry + permission/capability metadata |
| `agents.spawned` | Dynamically created specialists |

---

## 4. Verification strategy

- Every phase ends with `npm run typecheck` + `npm test` (existing 50 tests must stay green; new tests cover each subsystem).
- Mock provider remains the zero-key end-to-end path — jury, spawn, messages and approvals are all exercised through it.
- Android: 13 unit tests (connect/health logic) + JUnit/instrumented tests in the Gradle project; CI builds the APK (this sandbox has no Android SDK/JDK — see `docs/ANDROID.md`).
- Security: `test/unit/security.test.ts` (crypto roundtrip/tamper, cookie flags, token precedence, frontend static scan) + `test/integration/security.test.ts` (secrets encrypted at rest, API redaction, hashed passwords/sessions, input validation).

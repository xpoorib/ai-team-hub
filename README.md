# AI Team Hub

**Connect multiple web-based AI services — ChatGPT, Claude, Gemini, Groq, Perplexity, local models — and run them together as one coordinated team.**

One prompt goes in. A Planner decomposes it into subtasks, role agents (Researcher, Coder, Fact-Checker, Reviewer, Designer…) execute them in parallel with retries and provider failover, a Reviewer verifies the outputs, and a Writer synthesizes the final result — all visible live on a workflow graph.

> **Zero-config demo:** the hub ships with a built-in **Mock provider** that simulates an entire team run — streaming tokens, tool loops, review passes — without a single API key. Run `npm run dev` and go.

---

## Screenshots

**Dashboard** — spend, runs, providers and teams at a glance:

![Dashboard](docs/screenshots/dashboard.png)

**Live workflow** — plan → research → verify → review → write, with per-task streams, tool calls, retries and costs:

![Run workflow](docs/screenshots/run-workflow.png)

**Compare AIs side by side** — same prompt to several providers, vote on the best answer:

![Compare](docs/screenshots/compare-results.png)

**Providers** — one-click presets, encrypted keys, health tests:

![Providers](docs/screenshots/providers.png)

**Team editor** — roles, per-agent provider/model, tools, temperature:

![Teams](docs/screenshots/teams.png)

---

## Features

### Providers
- **Add AI providers via API key** (AES-256-GCM encrypted at rest), **OAuth** (Google/Gemini reference flow with token exchange + refresh), or **browser-based connectors** — a `web-session` provider kind that forwards session headers to a user-hosted bridge for web-only services.
- Built-in presets for **OpenAI, Anthropic Claude, Google Gemini, Groq, Perplexity, OpenRouter, NVIDIA NIM, Together AI, DeepSeek, Mistral, Cerebras, Fireworks, Ollama, LM Studio**, plus any **custom OpenAI-compatible** endpoint (vLLM, LiteLLM, Azure proxies).
- Explicit provider **categories** — `api` · `oauth` · `web-session` · `local` · `mock` — with capability detection (`GET /providers/:id/capabilities`), session **expiry**, and one-click **health tests**, model discovery, per-provider **priority** and price overrides.
- **Web-session hardening**: session headers are AES-256-GCM sealed at rest and never returned by the API (only header *names* + expiry); decryption happens server-side inside the adapter only.

### AI Workforce (22 specialist roles)
- **Chief Orchestrator, PM, Researcher, Fact-Checker, Architect, Frontend, Backend, Android Dev, UI/UX, DB, QA, Security Auditor, Code Reviewer, Tech Writer, Data Analyst, Creative, Deployment** and more — each with its own provider, model, temperature, system prompt and tool allow-list.
- **Dynamic spawning**: if the plan needs a specialist the team lacks, the engine creates the agent on the fly (persisted, marked *spawned*) and routes its model through the selection engine.
- **Structured agent messages**: `send_message` / `inbox` tools + a Communication tab — messages are injected into the addressee's next prompt (bounded, no free-running chats).
- Example workflows are seeded: *Research & Report Squad*, *Debug & Improve Crew*, *Landing Page Studio*.

### Orchestration
- **One prompt → a whole team.** The Planner LLM (or a deterministic heuristic fallback) produces a validated **DAG of subtasks** (`dependsOn` edges, cycle detection, JSON repair).
- **Parallel execution** in topological waves (configurable concurrency) or **sequential** mode.
- **Retries with provider failover**: rate-limits honor `Retry-After`; 5xx/network errors fall through the provider chain — the run still completes if any provider survives.
- **Reviewer verdicts** (`VERDICT: approve|revise`) trigger an automatic writer **revision pass**.
- **Conflict resolution & merge**: compare runs support voting and an optional resolver model that merges candidate answers into one.
- **Pause / resume / checkpoints**: every wave persists a checkpoint; paused or interrupted runs resume from persisted task state (auto-recovery on boot). Control them from the **Task Queue** screen.
- **Model selection engine** (`core/router.ts`): task type → capability/cost/latency-aware model choice with fallback chains.
- **Independent AI Jury** (opt-in per run): six reviewers (technical, security, UX, business, performance, critic) assess the deliverable **without seeing each other**; a judge synthesizes a readiness score. Critical issues **block delivery** and trigger up to two automatic revision rounds. Post-hoc evaluation available for any completed run.

### Live visual workflow
- **React Flow DAG** showing every agent node, dependency edges, running/done/failed states, retry counts, per-task cost.
- **WebSocket streaming**: token-level deltas per task, tool-call events, run state changes — with auto-reconnect.

### Compare AIs side by side
- Send one prompt to 2–6 provider/model pairs **in parallel**, stream all answers, **vote** on the best, optionally **merge** them with a resolver model.

### Knowledge & tools
- **Shared project memory** (auto-summarized run results + manual notes) with MiniSearch keyword retrieval injected into future prompts.
- **Tool integrations** with a model-driven JSON tool loop: `web_search` (DuckDuckGo no-key, Tavily, Brave), `memory_search`, `file_read` — every call is traced in the UI.
- **File uploads** (20 MB, text extraction for code/markdown/CSV) attachable to runs.
- **Reusable prompt templates** with `{{variable}}` placeholders.
- **Export** any run to **Markdown or PDF**.
- **Project workspaces**: every project gets a real, path-jailed workspace where agents create/edit files (`workspace_write`), run **sandboxed commands** (allowlist, no shell, node runs under `--experimental-permission`, timeouts, output caps) and export artifacts as a **ZIP**. Destructive commands hit an **approval gate** — they block until the owner approves or times out as rejected.
- **Project Files screen**: browse, edit, create and delete workspace files, then export the whole workspace.

### Operations & privacy
- **Cost tracking** per task/run/provider with a built-in price table for common models (override per provider) and a spend dashboard.
- **Rate-limit handling** (Retry-After aware) and **provider failover** chains.
- **Privacy controls**: global or per-project **PII redaction** (emails, phones, cards, API keys) before anything leaves the hub, **local-only mode** (only Ollama/LM Studio/Mock), optional **`HUB_TOKEN`** shared-secret auth for API + WebSocket.
- **Accounts & sessions**: first registered user becomes admin (later registrations admin-only), scrypt-hashed passwords, SHA-256-hashed 30-day session tokens, **httpOnly cookie + Bearer** auth, login rate-limiting (20/min/IP), audit log of sensitive actions, and a notification center (approval requests, jury verdicts, run completion) — live-pushed over WebSocket.
- **Mobile app**: a real Android app (Capacitor + CI-built APK) connects the same console — see [`docs/ANDROID.md`](docs/ANDROID.md).
- **Token usage** accounting per task, run, provider, day and role.

### Plugin-friendly architecture
- New providers = one adapter class registered in `createAdapter` (most services are just an OpenAI-compatible `baseUrl`).
- New tools = one method on `ToolRegistry` + a protocol entry.
- New roles = one entry in `ROLES` (server) and `ROLES_CLIENT` (web) — presets, colors, prompts included.

---

## Architecture

```mermaid
flowchart TB
    subgraph client["Browser"]
        UI["Next.js web console<br/>(React 18 · Tailwind · Zustand · React Flow)"]
    end

    subgraph gateway["Gateway :3000 (apps/server)"]
        GW["HTTP gateway<br/>express + http-proxy"]
        API["REST API /api/v1<br/>(zod-validated)"]
        WS["WebSocket hub /ws<br/>(run rooms)"]
        Q["Run queue<br/>(in-memory or BullMQ/Redis)"]
        ORCH["Orchestrator engine<br/>plan → waves → revise → finalize"]
        EXEC["Executor<br/>retries · failover · tool loop · cost"]
        TOOLS["Tool registry<br/>web_search · memory_search · file_read"]
        DB[("SQLite (node:sqlite)<br/>or PostgreSQL")]
        subgraph adapters["Provider adapters (plugin layer)"]
            A1["OpenAI-compatible<br/>(OpenAI · Groq · Perplexity · OpenRouter · Ollama · custom)"]
            A2["Anthropic"]
            A3["Gemini"]
            A4["Mock (built-in demo)"]
        end
    end

    subgraph next["Next.js :3100 (apps/web)"]
        SSR["SSR + static assets"]
    end

    UI -->|"REST /api/v1"| GW
    UI <-->|"WS /ws live events"| WS
    GW -->|"proxy /"| SSR
    GW --> API --> ORCH
    API --> Q --> ORCH
    ORCH --> EXEC --> TOOLS
    EXEC --> A1 & A2 & A3 & A4
    API -.-> DB
    ORCH -.-> DB
    WS -.-> DB
```

**Repository layout**

```
ai-team-hub/
├── apps/
│   ├── server/                 # API server, orchestrator, provider adapters
│   │   ├── src/
│   │   │   ├── core/           # engine, planner, executor, roles, pricing, tools, search
│   │   │   │   ├── adapters/   # openai · anthropic · gemini · mock  (plugin point)
│   │   │   ├── db/             # dialect-agnostic store (node:sqlite / pg) + migrations
│   │   │   ├── services/       # providers, runs, usage, settings, export (md/pdf)
│   │   │   ├── app.ts          # express app factory (+ async error patch)
│   │   │   ├── index.ts        # gateway: API + WS + proxy to web app
│   │   │   └── ws.ts           # WebSocket hub (run rooms)
│   │   ├── scripts/seed.ts     # example teams, templates, demo project
│   │   └── test/               # unit + integration (vitest)
│   └── web/                    # Next.js 14 console
│       └── src/
│           ├── app/            # dashboard, new, compare, runs, teams, providers,
│           │                   # projects, templates, settings
│           ├── components/     # FlowGraph (React Flow), UI kit, MarkdownView, Sidebar
│           └── lib/            # api client, ws client, zustand run store, types
├── docs/screenshots/           # real screenshots from the running app
├── docker-compose.yml          # server + web + postgres + redis
└── README.md
```

---

## Quick start (local development)

Requirements: **Node.js ≥ 22.5** (uses the built-in `node:sqlite` — no native database dependencies).

```bash
# 1. install
npm install

# 2. seed example teams, templates and a demo project
npm run seed

# 3. run API gateway (:3000) + web console (:3100)
npm run dev
```

Open **http://localhost:3000** — the gateway serves both the API and the web UI.

> **First run:** the app starts in open mode. Register the first account — it becomes the **admin**; afterwards all API routes require login (httpOnly session cookie or `Authorization: Bearer` token).

- The **Mock AI provider** is enabled by default: create a team run from the UI and watch the full workflow live, no keys needed.
- To use real models, go to **Providers**, pick a preset (OpenAI / Claude / Gemini / Groq / Perplexity / OpenRouter / Ollama…) and paste an API key. Keys are encrypted at rest; set `APP_SECRET` in production.
- Enable **web search** in *Settings* (DuckDuckGo works with no key; Tavily/Brave optional).

### Environment

Copy `.env.example` to `.env` for production-grade settings (APP_SECRET, HUB_TOKEN, DATABASE_URL, REDIS_URL, SEARCH_PROVIDER…). Everything works with sane defaults locally.

### Tests

```bash
npm test        # vitest: 125 server tests + 13 mobile tests
npm run typecheck
```

Covered: plan parsing/validation (cycles, dangling deps, fences), heuristic fallback, wave scheduling, pricing table & overrides, secret encryption round-trip + tamper detection, PII redaction, mock provider behaviors (plan JSON, tool loop, verdicts), OpenAI/Anthropic/Gemini SSE parsing against a local fake server, 401/429/5xx → typed ProviderErrors, full REST API (providers never leak keys), team run end-to-end, memory persistence, MD/PDF export, cancel, compare + voting, **provider failover to mock**, WebSocket live events and HUB_TOKEN auth on both HTTP and WS — plus **22-role registry + model router**, **workspace jail/exec/ZIP**, **dynamic spawn + messages + pause/resume + jury e2e (incl. INSECURE_DEMO blocking)**, **auth (7 tests)**, **security suite (28: crypto, redaction, hashed credentials, cookie flags, frontend static scan)** and **mobile connect logic (13)**.

---

## Docker / self-hosted

```bash
# full stack: gateway + web + postgres + redis
docker compose up --build
# → http://localhost:3000
```

- `server` — gateway, API, WebSocket, orchestrator (single container, `node dist/index.js`)
- `web` — Next.js console (proxied behind the gateway; also reachable directly in dev setups)
- `postgres` — production storage (`DATABASE_URL=postgres://…`)
- `redis` — BullMQ-backed run queue for multi-instance deployments

Self-hosted single-binary mode: the gateway can also run **without** Postgres/Redis — SQLite + in-memory queue are the zero-dependency defaults (`docker compose` simply upgrades them).

---

## API overview

`/api/v1` (all JSON; set `Authorization: Bearer $HUB_TOKEN` when configured):

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` · `/meta` | liveness · provider presets & role metadata |
| `GET/POST/PATCH/DELETE` | `/providers(/:id)` | manage providers (keys encrypted, never returned) |
| `POST` | `/providers/:id/test` | connectivity + model discovery |
| `GET` | `/providers/:id/oauth/start` → `/providers/oauth/callback` | OAuth connect (Gemini reference flow) |
| `GET/POST/PATCH/DELETE` | `/teams(/:id)` | teams incl. agent roster |
| `GET/POST/PATCH/DELETE` | `/templates(/:id)` | prompt templates |
| `GET/POST/PATCH/DELETE` | `/projects(/:id)` · `/projects/:id/memory(/search)` | projects & shared memory |
| `POST/GET/DELETE` | `/files(/:id/download)` | uploads (multipart) |
| `POST` | `/runs` | start team run `{teamId, prompt, mode, options}` or compare `{kind:"compare", options.targets}` |
| `GET` | `/runs/:id` | run + tasks (status, outputs, usage, costs, tool traces) |
| `POST` | `/runs/:id/cancel` | abort a running workflow |
| `POST` | `/runs/:id/tasks/:taskId/vote` | vote on compare candidates |
| `GET` | `/runs/:id/export?format=md|pdf` | export |
| `GET/PATCH` | `/settings` | search provider, privacy toggles |
| `GET` | `/usage/summary` | cost/token breakdown by provider/day/role |
| `POST` | `/search` | direct web search |

**WebSocket** `ws://host/ws` — `{"type":"subscribe","runId":"…"}` → events `run`, `task`, `chunk` (token deltas), `tool`, `done`.

---

## Example team workflows

Seeded by `npm run seed`:

1. **Research and write a report** — *Research & Report Squad*: Planner → Researcher (web_search) → Fact-Checker (web_search) → Reviewer → Writer. Template: `Research and write a report on: {{topic}}`.
2. **Debug and improve code** — *Debug & Improve Crew* (sequential): Planner → Coder → Reviewer (verdict can trigger a writer revision) → Writer. Template: paste code + expected behavior.
3. **Create a product landing page** — *Landing Page Studio*: Planner → Designer (palette/typography/layout) + Coder (implementation) → Reviewer → Writer.

Run them from **New team run** by picking the team and the matching template.

---

## Roadmap

### Shipped (7-phase transformation)

- [x] **22-role AI workforce** with dynamic agent spawning & structured messages
- [x] **Checkpoints, pause/resume** and restart recovery
- [x] **Model selection engine** (task-type → capability routing)
- [x] **All universal providers** + capability registry + web-session hardening
- [x] **Project workspaces** — sandboxed execution, approvals, artifacts, ZIP export
- [x] **Independent AI Jury** — 6 reviewers + judge, critical issues block delivery
- [x] **Android app** — Capacitor shell + GitHub Actions APK ([`docs/ANDROID.md`](docs/ANDROID.md))
- [x] **Accounts, sessions, audit log, notifications, rate limits, security test suite**

### Next

- [ ] **Anthropic-style native tool-use APIs** (function calling instead of the JSON text protocol)
- [ ] **Vector memory** (pgvector / sqlite-vec embeddings alongside keyword search)
- [ ] **Scheduled runs & webhooks** (cron a research digest, post results to Slack)
- [ ] **Git integration** — coder agents that open branches/PRs with their patches
- [ ] **Browser-based connectors v2** — companion extension exporting session cookies into `web-session` providers, with per-provider sandboxing
- [ ] **Multiplayer** — shared workspaces, comments on runs, approval gates before expensive steps
- [ ] **Agent marketplace** — import/export team definitions (roles + prompts + models) as JSON presets
- [ ] **Cost budgets** — per-project spend caps with automatic downgrade to cheaper models
- [ ] **Desktop builds** (Electron/Tauri wrapper bundling gateway + console)
- [ ] **Evaluator harness** — LLM-graded scoring of compare candidates instead of manual votes

## License

[MIT](LICENSE)

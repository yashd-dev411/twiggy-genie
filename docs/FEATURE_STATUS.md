# Feature status — Twiggy Genie

Status of every requirement in the brief. Verified locally on 24 Dec 2026.

## Core requirements

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| M1 | Authentication and user profiles | Done | `/api/auth/signup`, `/api/auth/login`, `POST /api/auth/token` (login or eval profile), `GET/PATCH /api/me`. Public demo login `demo@twiggy.in / genie123`. scrypt hashes, hashed bearer tokens stored in SQLite, profile fields (address, diet, allergens, budget). |
| M2 | Commerce API | Done | `GET /api/restaurants` (cuisine, veg, nonveg, jain, max_price, min_rating, max_eta_minutes, max_distance_km, open_now, sort), `GET /api/restaurants/:id/menu`, `GET /api/restaurants/:id/availability`, `GET/POST/DELETE /api/cart`, `GET/POST /api/orders`, cancellation, closed-kitchen and lifecycle rules. Dataset seeded into SQLite: 120 restaurants, 3,000 dishes. |
| M3 | MCP server | Done | `POST /mcp` Streamable HTTP via official `@modelcontextprotocol/sdk`; exactly the 8 required tool names; typed Zod input and output schemas; per-user bearer auth; single-use confirmation IDs; verified with the official SDK client (`server/smoke.mjs`). |
| M4 | Genie AI agent | Done | Streaming chat with visible tool-call trace, multi-turn edits, clarifying questions, explicit confirmation. When served by the Twiggy server, every commerce tool call goes to `POST /mcp` as real MCP JSON-RPC; the app never invents restaurants, prices or confirmations. |
| M5 | Guardrails | Done | Allergen, diet (veg/jain/egg/vegan/nonveg), budget approval, second explicit yes above ₹2,000 or over the profile budget, prompt-injection defence (untrusted descriptions truncated; injected rows ignored), strict per-user isolation. Tested in evals and smoke tests. |
| M6 | Evaluation system | Done | `npx tsx scripts/eval.ts` runs all 40 supplied intents + 8 extra traps (48 total, fresh backend per task) and reports success rate, constraint violations, tool calls, latency, cost. Latest: 46/48, 0 safety violations. |

## Good-to-have and bonus

| Feature | Status | Notes |
| --- | --- | --- |
| G1 Streaming replies + readable tool-call trace | Done | Word-by-word reply streaming, named tool runs with arguments, result summaries and timing |
| G2 Preference memory ("my usual", reorder) | Done | Rebuilds a past order with a fresh confirmation |
| G3 Live order tracking via SSE | Done | `GET /api/events` server-sent events push each order status change; server appends the update message to chat |
| Voice ordering (speech in/out) | Done (browser support permitting) | Web Speech API with graceful fallback to typing |
| Hinglish | Done | Quantity words, request phrases and Hinglish replies |
| Group ordering with shared cart | Done | `POST /api/groups`, join by code, shared cart with per-person tags, host-only confirmed checkout; UI from the header **Group** button |
| Smart suggestions (time of day / weather) | Done | `GET /api/context` (Open-Meteo, no key, offline fallback) and suggestion chips on the landing page |

## REST API surface

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/api/auth/token` | No | Login (`email`, `password`) or evaluation profile → bearer token |
| POST | `/api/auth/signup`, `/api/auth/login` | No | Account creation / login |
| POST | `/api/eval/token` | No (rate limited) | Fresh isolated evaluation user + token |
| GET, PATCH | `/api/me` | Bearer | Read / update profile |
| GET | `/api/restaurants` | Bearer | Search kitchens with filters |
| GET | `/api/restaurants/:id/menu` | Bearer | Menu annotated for the user |
| GET | `/api/restaurants/:id/availability` | Bearer | Open state, city match, ETA, distance |
| GET, POST, DELETE | `/api/cart` | Bearer | View cart / add an item / clear cart |
| POST | `/api/cart/items` | Bearer | Add, set or remove a line |
| POST | `/api/orders/preview` (alias `/api/preview`) | Bearer | Revalidate cart + mint confirmation id |
| GET, POST | `/api/orders` | Bearer | Order history / place order with `confirmation_id` |
| GET | `/api/orders/:id` | Bearer | One order |
| POST | `/api/orders/:id/cancel` | Bearer | Cancel before dispatch |
| GET, POST, DELETE | `/api/chat` | Bearer | Conversation transcript |
| GET, PUT | `/api/agent` | Bearer | Multi-turn agent state |
| GET | `/api/events` | Bearer / `?token=` | SSE order updates |
| GET | `/api/context` | No | Time-of-day + weather suggestions |
| POST, GET | `/api/groups`, `/api/groups/:code` | Mixed | Create group (bearer) / read shared cart |
| POST | `/api/groups/join` | Optional bearer | Join with code + name |
| POST, DELETE | `/api/groups/:code/items` | Member capability | Add / remove shared cart items |
| POST | `/api/groups/:code/checkout` | Host bearer | Confirm and place the shared order |
| GET | `/api/health` | No | Liveness, tool list, database counts |
| POST | `/mcp` | Bearer | MCP JSON-RPC (initialize, tools/list, tools/call) |

## MCP tools (exact names)

`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Engineering and submission checklist

| Item | Status |
| --- | --- |
| README.md (overview, install, env, DB, run, deploy, test login, MCP, token, features, AI usage) | Done |
| `.env.example` | Done |
| `.env` / secrets in repo | None; `.env` ignored, production DB file ignored |
| `AI_USAGE.md` | Done (`docs/AI_USAGE.md`, summarised in README) |
| Feature status documented | This file |
| ARCHITECTURE.md with diagrams, data model, auth, MCP, agent flow, security, trade-offs | Done |
| Database | SQLite (`server/twiggy.db`), seeded with the supplied dataset on boot; tokens and sessions survive restarts |
| Rate limiting | In-memory token bucket: token/signup/login strict, 300/min general, 600/min MCP; 429 + `Retry-After` |
| Tests and verification scripts | `scripts/eval.ts`, `server/smoke.mjs`, `server/smoke-extras.mjs`, `scripts/browser-e2e.mjs` |
| Dockerfile | Node 22 slim, single process, `/data` volume for SQLite |
| Git history across five days / public GitHub repo | Local repository initialised with commit; **owner must push to a public GitHub repo** before submission |
| Live deployment in incognito | **Owner step:** deploy with Docker or any Node 22 host, set `TWIGGY_DB_FILE` on a persistent disk, add the live URL to the README |

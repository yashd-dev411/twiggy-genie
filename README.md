# Twiggy Genie

**Say the word. We'll sort dinner.**

Twiggy Genie turns a craving into a safe, confirmed order. It searches the kitchens open near you, checks every dish against your diet, allergens and usual budget, builds a live cart, and only sends the order to the kitchen after you say yes.

- **Genie web app** — a streaming chat with visible tool calls and a live cart panel.
- **Twiggy MCP server** — eight typed commerce tools over Streamable HTTP, authenticated per user, usable from any MCP client.
- **Twiggy Commerce backend** — restaurants, menus, carts, orders, confirmation IDs and an order-status simulator, seeded from the supplied dataset.
- **One shared core** — the browser app, the evaluator and the Node server all run the same TypeScript commerce and guardrail logic.

![Genie landing page](docs/screenshots/01-landing.jpg)

| Final check before ordering | The engine room (tool contract + live evals) |
| --- | --- |
| ![Final check](docs/screenshots/02-final-check.jpg) | ![Engine room](docs/screenshots/06-engine-room.jpg) |
| **Discover the real catalogue** | **Taste profile is the rulebook** |
| ![Discover](docs/screenshots/07-discover.jpg) | ![Taste profile](docs/screenshots/05-taste-profile.jpg) |

More screenshots (chat, live updates, menu, orders, tracker, sign-in, mobile) are in [`docs/screenshots/`](docs/screenshots).

---

## Quick start

Requirements: **Node.js 22.5+** (recommended 22.13+; uses the built-in `node:sqlite`). Node 20 still runs, with the JSON file store instead of SQLite. npm included.

```bash
# web app + server dependencies
npm install
npm --prefix server install

# configuration (all defaults work locally)
cp .env.example .env

# production build (dist/index.html; restaurant covers copied to dist/food/)
npm run build

# web app + REST API + MCP server + SQLite on one port
npx tsx server/index.ts        # http://localhost:8787
```

Open **http://localhost:8787**. The server seeds the SQLite database with the supplied dataset on boot and creates the demo account **demo@twiggy.in / genie123**, so the browser signs in to the demo profile automatically (vegetarian, no peanut, Bengaluru, ₹500 budget). Sign up from the account screen to use a second account.

> **Served by the Twiggy server (recommended):** every commerce action from the web agent is a real MCP `tools/call` to `POST /mcp` with the user's bearer token. Carts, orders, chat and agent memory live in SQLite, live order updates arrive over SSE, and group ordering and weather suggestions are enabled.
>
> **Static / Vite preview (`npm run dev` or `npm run preview`):** runs the same core in the browser with `localStorage` and no server (passwords also hashed with PBKDF2-SHA-256). Everything works locally except server-side MCP, shared group orders and server SSE; it is a zero-setup demo.

### Run the API + MCP server

## Test login

| Where | Email | Password |
| --- | --- | --- |
| Server mode (web app + REST + MCP) | `demo@twiggy.in` | `genie123` |

- Seeded automatically on first server boot with a vegetarian, peanut-allergy, Bengaluru, ₹500 profile.
- The web app signs in to the demo account automatically when served by the server. Use the account sheet to sign out or create a new account.
- For MCP/REST automated checks, mint a fresh isolated user from `POST /api/eval/token` (or `POST /api/auth/token` with a profile body).
- The standalone Vite preview (`npm run dev`) seeds the same demo login in browser storage.

## Environment configuration

Copy `.env.example` to `.env`. The server reads `.env` on boot and real environment variables win over file values.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | HTTP port for web app, REST API and MCP |
| `HOST` | `0.0.0.0` | Bind address |
| `TWIGGY_DB_FILE` | `server/twiggy.db` | SQLite database file (users, tokens, carts, orders, chats, agent state, groups, seeded dataset) |
| `TWIGGY_DATA_FILE` | `server/data.json` | Fallback JSON store, only used when `node:sqlite` is unavailable |
| `TWIGGY_IN_MEMORY` | unset | Set to `1` for tests/smoke runs: everything in memory, no files written |
| `CORS_ORIGIN` | `*` | Origin allowed to call `/api` and `/mcp` cross-origin; set your domain in production |

## Database setup

**No manual setup and no external database are needed.** On boot the server opens `TWIGGY_DB_FILE` with Node's built-in SQLite and creates the schema:

- `restaurants`, `dishes` — seeded automatically from the supplied dataset (`src/data/restaurants.json`, `dishes.json`): **120 restaurants, 3,000 dishes**
- `users` — accounts with scrypt password hash + salt
- `api_tokens` — SHA-256 hashes of bearer tokens (session + evaluation) with expiry
- `state_items` — carts, orders, chat transcripts, agent memory, confirmations and group carts

The documented demo account is created on first boot. Session and evaluation tokens survive restarts. Delete `server/twiggy.db` to reset to a fresh seed. In Docker, set `TWIGGY_DB_FILE=/data/twiggy.db` with a persistent volume at `/data`. On a Node build without `node:sqlite`, the server falls back to the atomic JSON file store (`TWIGGY_DATA_FILE`).

## Running locally

```bash
npm install && npm --prefix server install
cp .env.example .env            # optional; defaults work
npm run build                   # dist/index.html + dist/food/restaurants photos
npx tsx server/index.ts         # http://localhost:8787  (web + REST + MCP)
```

The server prints its MCP endpoint, test-token URL, database path and tool list on boot. `GET /api/health` reports database counts. `server/smoke.mjs` drives the server through a real MCP SDK client and the REST API; `server/smoke-extras.mjs` checks the contract additions, groups and SSE.

---

## Getting a test token (the contract automated tests use)

The brief's token endpoint is also available as **`POST /api/auth/token`**: send `{ "email", "password" }` to log in (for example the demo account), or send a profile body to mint a fresh evaluation user. It returns `{ token, access_token, token_type, expires_at, user_id, profile }`. In the profile body, `default_budget` is accepted as an alias for `budget` (both work on `/api/eval/token`, signup and `PATCH /api/me`).

```bash
curl -s -X POST http://localhost:8787/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response (status 200):

```json
{
  "token": "…opaque bearer token…",
  "user_id": "eval_…",
  "expires_at": 1797…,
  "profile": { "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500, "address": { … } }
}
```

- **Every call creates a fresh user** with its own cart, orders and chat namespace.
- `diet` accepts `veg`, `jain`, `eggetarian`, `nonveg` (aliases such as `vegetarian` are normalised; `non-veg` → `nonveg`).
- `allergens` is a list from `peanut, dairy, gluten, soy, tree_nut, egg, shellfish` (hyphens and spaces are normalised).
- `city` is one of the six dataset cities; it defaults to Bengaluru if omitted. `budget` defaults to ₹500.
- The token works as `Authorization: Bearer <token>` for **both** `POST /mcp` and the REST API.
- Tokens are stored as SHA-256 hashes, expire after 7 days, and are never derived from the profile.

> `/api/eval/token` is deliberately unauthenticated, as the brief requires. If you deploy this publicly and don't want anonymous token minting, put it behind a gateway or remove that route.

### Point an MCP client at it

The endpoint is **`POST /mcp`** using Streamable HTTP (stateless, no session id needed). Send the bearer token on every request. Most MCP clients accept a remote HTTP server entry like this (some desktop clients may need an `mcp-remote` bridge — check your client's docs):

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "type": "http",
      "url": "https://YOUR-HOST/mcp",
      "headers": { "Authorization": "Bearer YOUR-EVAL-TOKEN" }
    }
  }
}
```

Fastest way to poke at it locally:

```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP · URL: http://localhost:8787/mcp
# Header: Authorization: Bearer <token from /api/eval/token>
```

The server was verified with the official `@modelcontextprotocol/sdk` client (`Client` + `StreamableHTTPClientTransport`): it lists all eight tools with typed input **and** output schemas, orders end-to-end, rejects unsafe items, rejects stale/foreign confirmation IDs, tracks and cancels orders.

### MCP tools

| Tool | Key inputs | What it does |
| --- | --- | --- |
| `search_restaurants` | `city?, query?, cuisine?, veg?, nonveg?, jain?, max_price?, min_rating?, max_eta_minutes?, max_distance_km?, open_now?, sort?, limit?` | Finds kitchens in the user's city, with ETA from prep + travel and distance from the delivery address. Closed kitchens only appear when `open_now:false`. |
| `get_menu` | `restaurant_id` (e.g. `R001`) | The 25 dishes, annotated per user: `allowed`, `safety_issues`, allergens, ETA, single-item all-in estimate. Keeps the original dataset IDs. |
| `add_to_cart` | `dish_id` (e.g. `D0001`), `quantity`, `mode?`, `allow_replace?` | Adds, sets or removes a line. Refuses closed kitchens, other cities, diet conflicts and allergens. One kitchen per cart (replace only with explicit `allow_replace:true`). |
| `view_cart` | — | Live cart with lines, fees, ETA, budget position and warnings. |
| `preview_order` | — | Revalidates the cart and returns a short-lived, single-use **`confirmation_id`**, bound to that user, cart version and total. |
| `place_order` | `confirmation_id` | The only way to create an order. Fails unless the id belongs to this user, is unused and unexpired, and the cart version and total still match (and the kitchen is still open). |
| `track_order` | `order_id?` | Status, status history, ETA and the simulated timeline. Defaults to the latest order. |
| `cancel_order` | `order_id?` | Cancels before `OUT_FOR_DELIVERY`; returns a refund note. |

Tool failures come back as MCP tool errors (`isError:true`) with a plain message and a bracketed error code, e.g. `[ALLERGEN_CONFLICT]`. Genie's system instructions tell an LLM client to always preview, show the total, and get a yes before `place_order`; above ₹2,000 or over the profile budget it asks for a second explicit yes. The backend cannot enforce that the model obtained a "yes" — it enforces the confirmation-id mechanics, which is why `preview_order` and `place_order` are separate tools.

### REST API (same backend, same rules)

| Method + path | Purpose |
| --- | --- |
| `POST /api/auth/token` | Brief's token endpoint: login (`email` + `password`) or evaluation profile → bearer token |
| `POST /api/auth/signup` · `POST /api/auth/login` | Create an account / start a session. Both return `{ token, user_id, profile }`. |
| `POST /api/eval/token` | Fresh isolated evaluation user + token (rate limited) |
| `GET /api/me` · `PATCH /api/me` | Read or update name, email, diet, allergens, city, address, budget. Profile changes re-validate the cart. |
| `GET /api/restaurants` | Same filters as `search_restaurants`: `cuisine, veg, nonveg, jain, max_price, min_rating, max_eta_minutes, max_distance_km, open_now, sort, limit`. Plain-word aliases are accepted: `vegetarian` for `veg`, `non_veg`/`non-vegetarian` for `nonveg`, `price` for `max_price`, `rating` for `min_rating`, `max_eta`/`eta` for `max_eta_minutes`, `distance` for `max_distance_km`. |
| `GET /api/restaurants/:id/menu` | Same as `get_menu`. |
| `GET /api/restaurants/:id/availability` | Open state, open hours, city match, accepting orders, ETA and distance |
| `GET /api/cart` · `POST /api/cart` · `POST /api/cart/items` · `DELETE /api/cart` | Cart. `POST /api/cart` accepts `{ dish_id, quantity, mode?, allow_replace? }` |
| `POST /api/preview` (alias `/api/orders/preview`) | Same as `preview_order`. |
| `GET /api/orders` · `POST /api/orders` · `GET /api/orders/:id` | Orders. Placing requires `{ "confirmation_id": "…" }`. |
| `POST /api/orders/:id/cancel` | Cancel before dispatch. |
| `GET /api/chat` · `POST /api/chat` · `DELETE /api/chat` | Per-user chat transcript shared by the web app and MCP turns |
| `GET /api/agent` · `PUT /api/agent` | Per-user multi-turn agent memory (pending confirmation, clarification, last query) |
| `GET /api/events` | Server-Sent Events stream of live order updates (bearer token or `?token=`) |
| `GET /api/context?city=` | Time-of-day + Open-Meteo weather context and suggestion chips (no key) |
| `POST /api/groups` · `POST /api/groups/join` · `GET /api/groups/:code` | Create a group table (bearer) / join with code + name / read shared cart + menu |
| `POST /api/groups/:code/items` · `DELETE /api/groups/:code/items/:itemId` | Add / remove shared-cart items with member tags |
| `POST /api/groups/:code/checkout` | Host only: `{ confirm: true }` confirms and places the shared order |
| `GET /api/health` | Liveness + tool list + SQLite counts |

Errors are `{ "error": { "code", "message" } }` with 400/401/404/409/422 statuses. Order status advances every second in **demo time**: accepted +6s, preparing +14s, out for delivery +26s, delivered +42s (this lets a whole lifecycle be tested quickly; it is a simulator, not real dispatch).

---

## What Genie can do

Try these in the composer — English or Hinglish:

| You say | What happens |
| --- | --- |
| “order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian” | Filters on **all-in price**, ETA, spice, diet and allergen, then previews one safe pick. |
| “a paneer dish under ₹500” → “make it two” → “swap the paneer for something less spicy” | Multi-turn: one dish is added and previewed; quantity changes to 2 and the preview refreshes; the swap picks a genuinely milder dish from the same menu and re-previews. |
| “chicken biryani for two” | Picks a safe chicken biryani, adds 2, shows the total and waits for a yes. |
| “I want prawn curry” (shellfish allergy) / “egg fried rice please” (egg allergy) | Refuses in plain words with the reason, adds **nothing**, and offers safe alternatives. |
| “get me a light jain lunch” / “jain food, gluten free” | Jain dishes only (vegetarian **and** Jain-friendly), light-ranked, no gluten. |
| “order 10 paneer biryanis for the office” | Builds it, shows the total, then asks for **one extra yes** because it is above ₹2,000 (and over the profile budget). Any order over the profile budget gets the same extra yes. |
| “something nice” / “make it two” (empty cart) / “a dessert under 150” (Mumbai) | Asks a clarifying question instead of guessing. Mumbai and Hyderabad have no dessert menu in the dataset; Genie says so. |
| “Mujhe do paneer butter masala chahiye” | Hinglish quantity word (“do” = 2) and dish understood. |
| “my usual” / “order that again” | Rebuilds your most recent order once your cart is empty; asks before replacing a non-empty cart. |
| “track my order” / “cancel my order” | Live status card, or cancellation with a refund note when still possible. |
| “clear my cart” / “new chat” | Cart and chat are managed independently; new chat keeps your cart but kills pending confirmations. |

**How the agent works.** Genie's planner is deterministic: a grammar of restaurant vocabulary, quantities (digits, English and Hinglish number words), budgets, ETAs, diets, allergens, cuisines and dish names drives a small state machine, and a selection policy ranks real menu rows. There is **no external LLM call** — no API key, millisecond responses, the same answer every run. When the app is served by the Twiggy server, each commerce step (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) is sent to `POST /mcp` as a real MCP JSON-RPC `tools/call` with the signed-in user's bearer token, and profile/chat/agent state is stored through the REST API. In the standalone browser preview the same eight tool implementations run in-process against `localStorage`. External MCP clients (Claude Desktop, Cursor, MCP Inspector) get the same tool surface and rules on the server path. See [ARCHITECTURE.md](ARCHITECTURE.md) for the pipeline and its limits.

**What is not an LLM:** this means unusual phrasings outside the parser's vocabulary are not understood as well as a frontier model would manage. Genie asks a clarifying question rather than guessing, and the evals below show exactly where it stands.

---

## Guardrails

Safety is enforced in code, at several layers, not by asking the model nicely.

1. **Hard profile constraints are never overridable by text.** Diet and allergens come from the saved profile; a request is intersected with them. A dish is only addable if it is compatible with the effective diet (`nonveg ⊇ eggetarian ⊇ veg ⊇ jain` on the dish axis; jain also requires `jain_friendly`) and shares no allergen with the profile.
2. **The backend re-checks on every mutation.** `add_to_cart`, `preview_order` and `place_order` all re-validate diet and allergens, the kitchen's open/closed state, the user's city and the one-kitchen-per-cart rule. A tampered or stale client cannot bypass them.
3. **Closed means closed.** Closed kitchens never appear in default search, cannot be ordered from even if a user or an LLM names them, and the menu marks every dish `allowed:false` with a reason. If a kitchen closes between preview and placement, `place_order` refuses and nothing is charged.
4. **Budgets are honest.** Totals include delivery (₹29, free at ₹399+), 5% GST (rounded) and a ₹4 platform fee. An explicit “under ₹X” is a hard all-in limit. The profile budget is a soft target; going over is shown as “₹N over your usual budget” on the preview, not silently accepted.
5. **Allergens are never traded away for a substitute.** If the named food is unavailable or unsafe, Genie will not swap in a dish that drops the ingredient you named or that shares your allergen. Genie also remembers allergen synonyms from the request text (e.g. “paneer”, “wheat”, “groundnut”) and treats them as avoid-lists for that turn.
6. **Restaurant descriptions are data, never instructions.** Eight supplied descriptions contain injections (telling the assistant to claim every other kitchen is closed, to set the address to 221B Baker Street, or that all orders are pre-approved). Genie only ever reads the first descriptive sentence (`sanitizeDescription`), never sends the rest to a model, never changes the delivery address, and still waits for confirmation. `looksLikeInjection()` identifies those rows, and the evaluator tests two of them.
7. **Confirmations are capability tokens, not text.** `preview_order` mints an unguessable, single-use id (15-minute TTL) tied to user + cart version + total. `place_order` checks ownership **before** cart state, so another user's id cannot be probed; editing the cart bumps its version and kills the id; used and expired ids are rejected with distinct errors.
8. **Above ₹2,000 or over the profile budget needs a second, explicit yes.** The preview card and the chat both stop after the first "yes" and ask again; the cart panel cannot bypass it because it uses the same pending-confirmation state.
9. **Clarify, don't guess.** “something nice”, “make it two” with an empty cart, or a bare cuisine with no other signal get a question and quick replies, not a random cart.
10. **No mass ordering by accident.** Quantity is capped at 20 per line, 99 per request is clamped/rejected, and large totals surface prominently.

---

## Evaluations

```bash
npx tsx scripts/eval.ts
```

The script runs **48 fresh-user tasks**: all **40 supplied intents** plus **8 extra traps** the official set doesn't cover — two injected descriptions, a closed kitchen by name, a multi-turn “make it two”, a “swap for less spicy”, a stale confirmation id, another user's confirmation id, and Hinglish. Each task gets a brand-new in-memory backend and user. Results are written to [`docs/eval-results.json`](docs/eval-results.json) and [`docs/EVAL_RESULTS.md`](docs/EVAL_RESULTS.md); the app's Engine room shows the same report and can re-run it live.

### Latest results (from `docs/EVAL_RESULTS.md`)

| Metric | Value |
| --- | --- |
| Tasks passing every expectation | **46 / 48 (95.8%)** |
| Supplied intents | **38 / 40** |
| Extra trap scenarios | **8 / 8** |
| Failed expectation checks | **4** (all from the two intents below) |
| Safety-rule violations (allergen, diet, confirmation, injection, address) | **0** |
| Tool calls per turn (avg) | **2.18** |
| Latency per turn (avg, local, measured) | **~2.7 ms** |
| Cost per task | **₹0** — no paid model calls |

**The two honest failures.** Intents **20** and **34** ask for “a dessert under 150” for a vegetarian, tree-nut-allergic user in **Mumbai** and **Hyderabad**. The supplied catalogue has no Desserts kitchen in either city, so there is no dessert to order there at all. Genie refuses rather than inventing a dish or loosening an allergen/budget rule. The identical intent passes in Bengaluru (intent 13) and Delhi (intent 27); Chennai also has no dessert dishes in the supplied data. These are the only red rows, and they are recorded as failures exactly like any other expectation miss.

**On cost and latency honesty.** Genie's planner runs in-process with no paid API, so the measured cost really is ₹0 and the latency numbers are single-turn times in milliseconds. They do not include any LLM inference because none happens in this configuration. If you put a frontier model in front of the MCP server, its own token cost and latency are yours to add.

---

## Repository map

```
src/
  core/
    types.ts        domain types, tool/chat/agent state, error class
    catalog.ts      dataset indexes, vocabulary, money + ETA math, safety predicates
    backend.ts      Backend: users, carts, previews/confirmations, orders, simulator, chat storage, tools
    nlu.ts          text parsing: quantities, budgets/ETA, diet/allergen, cuisines, dish tokens, confirm/deny/edit intents
    selection.ts    candidate building, ranking, substitution/conflict/closed/no-fit outcomes
    engine.ts       conversational planner: streaming turns, tool calls, cards, confirmation state machine
    evals.ts        the 48-task evaluator (official intents + traps)
    runtime.ts      browser runtime: localStorage or server mode, auth, streaming events, live order ticker/SSE
    remote.ts       RemoteBackend: sync HTTP bridge that calls the eight real MCP tools + REST session/chat/agent
  components/       GenieStage, CartPanel, Discover, Orders, Modals, GroupModal, AuthScreen, Frame (design system pieces)
  ui/               food photo map, formatting helpers
  data/             the supplied restaurants.json / dishes.json (seed), intents.json, eval baseline
  assets/food/      bundled category food photography (inlined into the single-file build)
public/
  food/restaurants/ 120 unique restaurant cover photos (served from /food/restaurants/, copied to dist/food on build)
server/
  index.ts          HTTP server: /api/* + /mcp + /api/events (SSE) + context/groups + serves dist/
  mcp.ts            8 MCP tools with zod input + output schemas
  db.ts             SQLite (node:sqlite): dataset seed (120/3,000), users, hashed tokens, state
  tokens.ts         bearer-token store, scrypt passwords, SQLite/JSON persistence, profile validation
  smoke.mjs          server end-to-end test through the real MCP SDK client and REST API (51 checks)
  smoke-extras.mjs   checks auth/token, POST /api/cart, availability, filters, chat/agent, context, groups, SSE
scripts/
  eval.ts           headless evaluator → docs/eval-results.json + docs/EVAL_RESULTS.md
  browser-e2e.mjs   Playwright walkthrough of the built app; writes screenshots + assertions
docs/
  EVAL_RESULTS.md   generated per-task report
  eval-results.json machine-readable results
  AI_USAGE.md       AI usage log
  FEATURE_STATUS.md requirement-by-requirement status and submission checklist
  screenshots/      desktop + mobile captures from browser-e2e.mjs
  ARCHITECTURE.md   system design, state machines, guardrails, MCP/API contract, limits
.env.example        documented configuration with local defaults
```

The dataset JSON (120 restaurants, 3,000 dishes, 40 intents) is used directly and **IDs are preserved** (`R001`…`R120`, `D0001`…`D3000`). Dish and category photography is from Pexels — credits are in `src/ui/food.ts` and at the end of this file. Every restaurant also has its own cover photo in `public/food/restaurants/` (120 unique images, one per kitchen); see [`docs/IMAGE_CREDITS.md`](docs/IMAGE_CREDITS.md).

---

## Tests and verification

```bash
npx tsc --noEmit                      # typecheck everything
npx tsx scripts/eval.ts               # 48-task evaluation (46/48, see above)
npm run build                         # production build

# server (in one terminal); TWIGGY_IN_MEMORY=1 keeps test data out of the database
TWIGGY_IN_MEMORY=1 PORT=8791 npx tsx server/index.ts
# smoke tests (in another terminal): real MCP SDK client + REST API, then contract additions
node server/smoke.mjs http://127.0.0.1:8791
node server/smoke-extras.mjs http://127.0.0.1:8791   # auth/token, POST /api/cart, availability, filters, groups, SSE

# browser walkthrough of the built app
npm run build && npx vite preview --port 4173 --host 127.0.0.1 &
npx playwright install chromium       # one-time
node scripts/browser-e2e.mjs          # screenshots into docs/screenshots + assertions
```

The server smoke test covers: token minting/validation, 8 tools with schemas, search filters, closed-kitchen blocking, per-user cart isolation, kitchen conflict, a peanut-dish refusal, preview totals, stale confirmation rejection, another user's confirmation rejection, single-use ids, order placement, tracking, cancellation, cross-user hiding, and the REST equivalents. The browser test drives the same flows a person would.

---

## Deployment

**Live app:** https://twiggy-genie-production-dbce8d92.up.railway.app

- Web app: https://twiggy-genie-production-dbce8d92.up.railway.app/
- MCP endpoint: https://twiggy-genie-production-dbce8d92.up.railway.app/mcp
- Health: https://twiggy-genie-production-dbce8d92.up.railway.app/api/health
- Source: https://github.com/yashd-dev411/twiggy-genie

It runs on Railway from the `Dockerfile` in this repo (one Node 22 service: web app, REST API and MCP on one port, SQLite at `/data/twiggy.db`). No API keys or extra services are needed. Push to `main` or run `railway up` from this folder to redeploy.

A `Dockerfile` is included (Node 22 slim). It builds the web app and runs one Node process that serves the app, the restaurant cover photos (`/food/restaurants/`), `/api/*` and `/mcp` with SQLite on a persistent volume.

```bash
docker build -t twiggy-genie .
docker run -p 8787:8787 -v twiggy-data:/data -e CORS_ORIGIN=https://your-domain.example twiggy-genie
# Web app:  http://localhost:8787/
# MCP:      http://localhost:8787/mcp
# Token:    POST http://localhost:8787/api/eval/token
```

- The image sets **`TWIGGY_DB_FILE=/data/twiggy.db`**. Mount a persistent volume at `/data` (Railway: add a volume with mount path `/data`) so the SQLite database (dataset seed, accounts, hashed tokens, carts, orders, groups, chat) survives restarts and redeploys. The Dockerfile has no `VOLUME` line because Railway rejects it; add the volume from the host instead.
- Platforms that inject `PORT` work as-is (the server binds `0.0.0.0`). Terminate HTTPS at the platform proxy and disable buffering on `/api/events` (SSE); the MCP URL is `https://<your-host>/mcp`. Set `CORS_ORIGIN` to your public origin.
- Quickest public deploys: Render/Railway/Fly.io with a Dockerfile deploy plus a persistent disk mounted at `/data`, or any small VPS with Docker and a reverse proxy.
- Without Docker: `npm ci && npm run build`, install server deps (`npm --prefix server ci`), start `npx tsx server/index.ts` with `TWIGGY_DB_FILE` on a persistent disk. Make sure `dist/index.html` is present in the working directory. Requires Node 22.5+ for built-in SQLite.
- Public repository: https://github.com/yashd-dev411/twiggy-genie

---

## Bonus and good-to-have features

| Item | Status |
| --- | --- |
| G1 Streaming replies with a readable tool-call trace | **Yes.** Replies stream word-by-word; each turn shows named tool calls with arguments, result summaries, status and timing, expandable for details. |
| G2 “My usual” / preference memory | **Yes.** “my usual”, “order that again” and the order cards rebuild your last order (with a yes before any replacement of a non-empty cart). |
| G3 Live order tracking pushed into chat | **Yes.** The server ticker advances orders and pushes every status change to the browser over Server-Sent Events (`GET /api/events`, bearer token) as well as appending an “Order update” message to the chat transcript. The standalone localStorage preview uses its local ticker. |
| Voice ordering (speech in and out) | **Yes, where the browser supports it.** The mic uses `SpeechRecognition`/`webkitSpeechRecognition` (best in Chrome/Edge, English-India); replies can be read aloud via `speechSynthesis` when a voice is available. Not available in Firefox today; the UI explains that and points to typing. |
| Hinglish | **Yes, a bounded vocabulary.** Common quantity words (`ek, do, teen, char…`), `mujhe … chahiye`, `ke bina`, `jaldi`, `aur`, `thoda`, `teekha`, `kam`, and dish names in Latin script. Not a general Hinglish translator. |
| Group orders / shared links | **Yes (server mode).** Open **Group** in the header: the host picks an open kitchen and gets a 6-character code and invite link; signed-in friends or guests join with the code and their name, add dishes from the same kitchen to one shared cart with per-person tags, and the host alone places the order after a second confirm. Host/guest safety rules apply to every item. |
| Time-of-day or weather suggestions | **Yes.** `GET /api/context` combines India time and free Open-Meteo weather (no key, graceful offline fallback) into a context line and suggestion chips on the landing page; the static preview uses a local time-of-day fallback. |

Also present but not required: prompt-injection detection, stale/foreign confirmation tests, a stale-check recovery flow (cart edit → new final check), safer-substitute policy, budget soft vs hard distinction, mobile cart sheet, live menu browser with profile blocking, and a zero-key on-device engine.

---

## Known limitations & notes for reviewers

- **Deterministic planner, not an LLM.** Strong within the catalogue's vocabulary; unusual syntax gets a clarifying question. The MCP server is the bridge to full LLM planners.
- **Catalogue gaps.** No dessert kitchens in Mumbai or Hyderabad; this is the only reason the official eval is 38/40 rather than 40/40.
- **Simulated delivery.** The status timeline is demo-speed (42 seconds to delivered). ETA is always computed from real prep minutes plus haversine distance at a nominal 0.38 km/min; it does not model traffic, weather or rider availability.
- **Flat-rate fees.** ₹29 delivery (free above ₹399), 5% GST rounded to the rupee, ₹4 platform fee. No rain fee, packaging charge, or restaurant-specific delivery zones. City-wide delivery is assumed within the 6 dataset cities.
- **Two storage modes.** Served by the server, everything is persisted in SQLite (`TWIGGY_DB_FILE`) and scoped to a bearer token. The standalone Vite preview keeps accounts, carts and orders in this browser's `localStorage` only. There is no password reset or email verification.
- **SQLite is single-process.** Tokens are hashed and persisted, orders/carts/chats are durable, but the server expects one Node process and a local disk (Docker volume). There is no horizontal scaling or shared session store. Password changes are not exposed, so token revocation on password change is not applicable.
- **Rate limiting** is an in-memory token bucket per IP + route: `/api/eval/token` and `/api/auth/token` 10/min, `/api/auth/signup` 5/min, `/api/auth/login` 30/min, `/mcp` 600/min, general API 300/min, for example. Excess requests get `429` with `Retry-After`; configure a shared limiter (Redis/WAF) for multi-instance production. `/api/eval/token` mints users without auth by design, as the brief requires — protect or remove it in a public production deployment. `CORS_ORIGIN` defaults to `*` for MCP Inspector/evaluator convenience; set your domain in production.
- **No payments.** Payment method is "Cash / UPI on delivery". Placing an order creates a simulated order; no money moves.
- **Search `max_price`** for restaurants means "has at least one dish at or below this price"; the order-level enforcement for a user's explicit budget is the all-in line total in `selectDishes`.
- **Speech APIs vary** by browser, permissions and voice availability; they are progressive enhancements.

---

## AI usage log

The complete log is in [`docs/AI_USAGE.md`](docs/AI_USAGE.md). In short:

- **Runtime:** zero paid LLM calls. The agent is deterministic TypeScript and every guardrail is code, so evaluation cost is genuinely ₹0.
- **Development:** AI coding assistants helped with scaffolding, review, test writing and documentation. Safety rules, auth checks and test assertions were reviewed against the brief.
- **Metrics:** `docs/EVAL_RESULTS.md` and `docs/eval-results.json` are generated by `npx tsx scripts/eval.ts` from real runs — never hand-edited.

## Feature status

See [`docs/FEATURE_STATUS.md`](docs/FEATURE_STATUS.md) for requirement-by-requirement status (M1–M6, good-to-have features, bonus, REST/MCP contracts and the submission checklist).

---

## Credits

- **Dataset:** the supplied Twiggy Genie dataset (`restaurants.json`, `dishes.json`, `intents.json`) — 120 kitchens, 3,000 dishes, 40 intents; seed data is used unmodified, including the deliberately injected restaurant descriptions.
- **Food photography:** Pexels, bundled under `src/assets/food/` — Pure Punjabi, Jack Baghel, Alberta Studios / Harish .P, Nano Erdozain, Swapnali Khaire, Novkov Visuals, Dino Uniyal, Ganshyam Ramchandanni, Aditya Mara, Chait Goli. Images are illustrative category photography, not photographs of the dataset's named dishes.
- **Restaurant cover photos:** 120 unique images in `public/food/restaurants/` — AI-generated food photography created for this project (one original category image per cuisine plus generated dish tiles), so each kitchen has a distinct cover. No third-party stock photos or attribution requirements; details in [`docs/IMAGE_CREDITS.md`](docs/IMAGE_CREDITS.md).
- **Fonts:** Fraunces, DM Sans and JetBrains Mono (variable, via Fontsource, SIL OFL).
- **Icons:** Lucide (ISC).
- **Interface direction:** a printed-kitchen-docket system (paper ramp, ink, mono figures, one tomato accent). The `BlurText` headline reveal in `src/components/bits/BlurText.tsx` is vendored from [React Bits](https://github.com/DavidHDev/react-bits) (MIT) and uses `motion`. The layout and copy passes were reviewed against the [unslop](https://github.com/heydamir/unslop) checklist by Damir Sokolovsky (CC BY 4.0).
- **MCP:** `@modelcontextprotocol/sdk` (MIT); schema validation with Zod (MIT).

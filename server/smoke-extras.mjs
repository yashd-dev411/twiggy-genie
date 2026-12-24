/**
 * Extended end-to-end checks for the Twiggy server:
 * REST contract additions, MCP filters, chat/agent memory, context suggestions,
 * group ordering, and live SSE order updates.
 *
 * Usage: node server/smoke-extras.mjs [baseUrl]
 */
const BASE = (process.argv[2] || "http://127.0.0.1:8787").replace(/\/$/, "");

let passed = 0;
let failed = 0;
function ok(name, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function call(method, path, body, token, extraHeaders = {}) {
  const headers = { Accept: "application/json, text/event-stream", ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Streamable HTTP MCP responses arrive as a small SSE stream.
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      try {
        data = JSON.parse(trimmed.slice(5).trim());
      } catch {
        // ignore keep-alives
      }
    }
  }
  return { status: res.status, data, text };
}

async function mcp(token, name, args) {
  return call(
    "POST",
    "/mcp",
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    token,
  );
}

// ---------------------------------------------------------------------------
// 1. Token endpoint: eval profile + email/password login
// ---------------------------------------------------------------------------
const tok = await call("POST", "/api/auth/token", { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
ok("POST /api/auth/token (profile) returns token", tok.status === 200 && typeof tok.data?.token === "string" && tok.data.token === tok.data.access_token);
const TOKEN = tok.data.token;
const me = await call("GET", "/api/me", undefined, TOKEN);
ok("GET /api/me works with the new token", me.status === 200 && me.data?.profile?.diet === "veg");

const demo = await call("POST", "/api/auth/token", { email: "demo@twiggy.in", password: "genie123" });
ok("POST /api/auth/token (demo login)", demo.status === 200 && demo.data?.profile?.email === "demo@twiggy.in");

// ---------------------------------------------------------------------------
// 2. POST /api/cart alias + cart lifecycle
// ---------------------------------------------------------------------------
const added = await call("POST", "/api/cart", { dish_id: "D0001", quantity: 1 }, TOKEN);
ok("POST /api/cart adds a dish", added.status === 200 && added.data?.ok === true && added.data?.cart?.itemCount === 1);
const cartNow = await call("GET", "/api/cart", undefined, TOKEN);
ok("GET /api/cart shows the dish", cartNow.status === 200 && cartNow.data?.itemCount === 1);
await call("DELETE", "/api/cart", undefined, TOKEN);

// ---------------------------------------------------------------------------
// 3. Availability endpoint + filters (jain, nonveg, distance)
// ---------------------------------------------------------------------------
const avail = await call("GET", "/api/restaurants/R001/availability", undefined, TOKEN);
ok("GET /api/restaurants/:id/availability", avail.status === 200 && typeof avail.data?.accepting_orders === "boolean" && typeof avail.data?.eta_minutes === "number");

const closedList = await call("GET", "/api/restaurants?open_now=false&limit=20", undefined, TOKEN);
const closed = (closedList.data?.restaurants || []).find((r) => r.is_open === false);
if (closed) {
  const closedAvail = await call("GET", `/api/restaurants/${closed.id}/availability`, undefined, TOKEN);
  ok("Closed kitchen reports accepting_orders=false", closedAvail.status === 200 && closedAvail.data?.accepting_orders === false && closedAvail.data?.is_open === false, closed.id);
} else {
  ok("Closed kitchen found in dataset", false);
}

const filtered = await call("GET", "/api/restaurants?jain=true&nonveg=true&max_distance_km=30&min_rating=4&max_eta_minutes=90", undefined, TOKEN);
const rows = filtered.data?.restaurants || [];
ok("REST filters jain/nonveg/distance return matching rows", filtered.status === 200 && rows.every((r) => r.has_jain_options && r.has_nonveg_options && r.distance_km <= 30 && r.rating >= 4 && r.eta_minutes <= 90), `${rows.length} rows`);

const mcpFilter = await mcp(TOKEN, "search_restaurants", { jain: true, max_distance_km: 30, limit: 10 });
const mcpRows = mcpFilter.data?.result?.structuredContent?.restaurants || [];
ok("MCP search_restaurants supports jain + max_distance_km", mcpFilter.status === 200 && !mcpFilter.data?.result?.isError && mcpRows.length > 0 && mcpRows.every((r) => r.has_jain_options && r.distance_km <= 30), `${mcpRows.length} rows`);

// ---------------------------------------------------------------------------
// 4. Chat + agent memory endpoints
// ---------------------------------------------------------------------------
const chatPost = await call("POST", "/api/chat", { message: { id: "usr_test1", role: "user", text: "hello", created_at: Date.now(), kind: "text" } }, TOKEN);
const chatGet = await call("GET", "/api/chat", undefined, TOKEN);
ok("POST/GET /api/chat persists messages", chatPost.status === 200 && chatGet.data?.messages?.some((m) => m.id === "usr_test1"));
const agentPut = await call("PUT", "/api/agent", { agent: { last_query: "paneer" } }, TOKEN);
const agentGet = await call("GET", "/api/agent", undefined, TOKEN);
ok("PUT/GET /api/agent persists agent state", agentPut.status === 200 && agentGet.data?.agent?.last_query === "paneer");

// ---------------------------------------------------------------------------
// 5. Context suggestions (time of day + weather fallback)
// ---------------------------------------------------------------------------
const ctx = await call("GET", "/api/context?city=Mumbai");
const ctxOk =
  ctx.status === 200 &&
  ctx.data?.city === "Mumbai" &&
  typeof ctx.data?.context_line === "string" &&
  Array.isArray(ctx.data?.suggestions) &&
  ctx.data.suggestions.length >= 3 &&
  ctx.data.suggestions.every((s) => typeof s.prompt === "string" && typeof s.reason === "string");
ok("GET /api/context returns time/weather suggestions", ctxOk, `${ctx.data?.time_of_day} · ${ctx.data?.suggestions?.length} chips`);

// ---------------------------------------------------------------------------
// 6. Group ordering: create, join, add items, safety, checkout
// ---------------------------------------------------------------------------
const host = await call("POST", "/api/auth/token", { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 2000 });
const hostToken = host.data.token;
const restaurants = await call("GET", "/api/restaurants?city=Bengaluru&limit=10", undefined, hostToken);
let groupRestaurant = null;
let vegDish = null;
for (const r of restaurants.data?.restaurants || []) {
  const menu = await call("GET", `/api/restaurants/${r.id}/menu`, undefined, hostToken);
  const pick = (menu.data?.dishes || []).find((d) => d.allowed && d.veg_type === "veg" && !d.allergens.includes("peanut"));
  if (pick) {
    groupRestaurant = r;
    vegDish = pick;
    break;
  }
}
if (groupRestaurant && vegDish) {
  const created = await call("POST", "/api/groups", { action: "create", restaurant_id: groupRestaurant.id }, hostToken);
  const code = created.data?.group?.code;
  const hostMember = created.data?.memberId;
  ok("Group created by host", created.status === 201 && typeof code === "string" && code.length === 6, code);

  const joined = await call("POST", "/api/groups/join", { code, name: "Priya" });
  const guestMember = joined.data?.memberId;
  ok("Guest joins group (no account required)", joined.status === 200 && typeof guestMember === "string" && joined.data?.group?.members?.length === 2);

  const addItem = await call("POST", `/api/groups/${code}/items`, { memberId: guestMember, dish_id: vegDish.id, quantity: 2 });
  ok("Guest adds a dish to the shared cart", addItem.status === 200 && addItem.data?.group?.item_count === 2 && addItem.data?.group?.items?.[0]?.member_name === "Priya");

  // Host's own add is safety-checked against the host profile (veg, no peanut)
  const unsafe = (addItem.data?.group?.menu || []).find((d) => d.veg_type !== "veg" || d.allergens.includes("peanut"));
  if (unsafe) {
    const blocked = await call("POST", `/api/groups/${code}/items`, { memberId: hostMember, dish_id: unsafe.id, quantity: 1 });
    ok("Host cannot add a dish unsafe for their profile", blocked.status === 409 && blocked.data?.error?.code === "DIET_CONFLICT" || blocked.data?.error?.code === "ALLERGEN_CONFLICT", blocked.data?.error?.code);
  }

  const noConfirm = await call("POST", `/api/groups/${code}/checkout`, { confirm: false }, hostToken);
  ok("Checkout without confirmation is refused", noConfirm.status === 409 && noConfirm.data?.error?.code === "CONFIRMATION_REQUIRED");

  const guestCheckout = await call("POST", `/api/groups/${code}/checkout`, { confirm: true }, TOKEN);
  ok("Non-host cannot place the group order", guestCheckout.status === 403 || guestCheckout.status === 400, `${guestCheckout.status}`);

  const checkout = await call("POST", `/api/groups/${code}/checkout`, { confirm: true }, hostToken);
  ok("Host confirms and places the shared order", checkout.status === 201 && checkout.data?.order?.id && checkout.data?.group?.status === "ordered", checkout.data?.order?.id);
  const orders = await call("GET", "/api/orders", undefined, hostToken);
  ok("Group order appears in host's orders", orders.data?.orders?.some((o) => o.id === checkout.data?.order?.id));
  const again = await call("POST", `/api/groups/${code}/checkout`, { confirm: true }, hostToken);
  ok("Group cannot be checked out twice", again.status === 409);
} else {
  ok("Found an open Bengaluru kitchen with a safe veg dish for group tests", false);
}

// ---------------------------------------------------------------------------
// 7. SSE live order tracking
// ---------------------------------------------------------------------------
const sseController = new AbortController();
let sseText = "";
let sseStatus = 0;
const ssePromise = fetch(`${BASE}/api/events?token=${encodeURIComponent(hostToken)}`, {
  headers: { Accept: "text/event-stream" },
  signal: sseController.signal,
})
  .then(async (res) => {
    sseStatus = res.status;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseText += decoder.decode(value, { stream: true });
    }
  })
  .catch(() => undefined);

// place a fresh order for the host user via MCP while SSE is connected
await new Promise((resolve) => setTimeout(resolve, 600));
const cartAdd = await mcp(hostToken, "add_to_cart", { dish_id: vegDish?.id || "D0001", quantity: 1 });
const preview = await mcp(hostToken, "preview_order", {});
const confirmation = preview.data?.result?.structuredContent?.confirmation_id;
const placed = confirmation ? await mcp(hostToken, "place_order", { confirmation_id: confirmation }) : { data: null };
const targetOrderId = placed.data?.result?.structuredContent?.order_id;
const placedOk = Boolean(targetOrderId);
const waitStarted = Date.now();
while (targetOrderId && !sseText.includes(targetOrderId) && Date.now() - waitStarted < 12_000) {
  await new Promise((resolve) => setTimeout(resolve, 150));
}
sseController.abort();
await ssePromise;
ok("SSE stream connects and pushes order_update", sseStatus === 200 && sseText.includes("event: connected") && Boolean(targetOrderId && sseText.includes(targetOrderId)), `status ${sseStatus}`);
ok("Order placed over MCP for the SSE test", added.status === 200 && cartAdd.status === 200 && placedOk);
const chatAfter = await call("GET", "/api/chat", undefined, hostToken);
ok("Order status update is appended to the server chat", (chatAfter.data?.messages || []).some((m) => m.kind === "order_update" && m.order_id === targetOrderId));

console.log("");
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

/**
 * End-to-end smoke test for the Twiggy Genie server.
 * Uses the real MCP SDK client over Streamable HTTP plus the REST API.
 *
 *   TWIGGY_IN_MEMORY=1 PORT=8791 npx tsx server/index.ts &
 *   node server/smoke.mjs http://127.0.0.1:8791
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = process.argv[2] ?? "http://127.0.0.1:8791";
let passed = 0;
let failed = 0;
const check = (name, cond, detail = "") => {
  if (cond) { passed += 1; console.log(`PASS  ${name}${detail ? " — " + detail : ""}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
};
const post = async (path, body, token) => {
  const res = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body ?? {}) });
  let json = null; try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
};
const get = async (path, token) => {
  const res = await fetch(base + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  let json = null; try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
};
async function connect(token) {
  const client = new Client({ name: "twiggy-smoke", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(base + "/mcp"), { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
  await client.connect(transport);
  return { client, transport };
}
const textOf = (res) => res.content?.filter((c) => c.type === "text").map((c) => c.text).join("\n") ?? "";

const health = await get("/api/health");
check("healthz", health.status === 200 && health.json.ok === true, `users=${health.json?.users}`);

// Unauthenticated MCP must be rejected
const anon = await fetch(base + "/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
check("MCP rejects missing bearer", anon.status === 401, `status ${anon.status}`);

// Test-token contract: fresh user per call
const profileA = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 };
const a1 = await post("/api/eval/token", profileA);
const a2 = await post("/api/eval/token", profileA);
check("eval token contract", a1.status === 200 && typeof a1.json?.token === "string" && a1.json.token.length > 20, `status ${a1.status}`);
check("fresh user per eval token", a1.json.user_id !== a2.json.user_id);
check("token profile honoured", a1.json.profile.diet === "veg" && a1.json.profile.allergens.includes("peanut") && a1.json.profile.city === "Bengaluru" && a1.json.profile.budget === 500);
const badToken = await post("/api/eval/token", { diet: "carnivore", city: "Bengaluru" });
check("eval token validates diet", badToken.status === 400, `status ${badToken.status}`);
const badCity = await post("/api/eval/token", { diet: "veg", city: "Atlantis" });
check("eval token validates city", badCity.status === 400, `status ${badCity.status}`);
const tokenA = a1.json.token;
const profileB = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 };
const tokenB = (await post("/api/eval/token", profileB)).json.token;

// Session auth
const email = `smoke_${Date.now()}@twiggy.test`;
const signup = await post("/api/auth/signup", { name: "Smoke Test", email, password: "secret123", diet: "jain", city: "Pune", allergens: ["gluten"] });
check("signup creates session", signup.status === 201 && typeof signup.json?.token === "string");
const dupe = await post("/api/auth/signup", { name: "Smoke Test", email, password: "secret123" });
check("signup rejects duplicate email", dupe.status === 409);
const login = await post("/api/auth/login", { email, password: "secret123" });
check("login works", login.status === 200 && typeof login.json?.token === "string");
const wrong = await post("/api/auth/login", { email, password: "wrongpass" });
check("login rejects wrong password", wrong.status === 401, `status ${wrong.status}`);
const me = await get("/api/me", login.json.token);
check("profile /api/me", me.status === 200 && me.json.profile.city === "Pune" && me.json.profile.diet === "jain");
const noAuth = await get("/api/orders");
check("REST rejects missing bearer", noAuth.status === 401);

// MCP: tools + schemas
const { client, transport } = await connect(tokenA);
const list = await client.listTools();
const names = list.tools.map((t) => t.name).sort();
const expected = ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"];
check("MCP lists the 8 tools", JSON.stringify(names) === JSON.stringify(expected), names.join(", "));
check("every tool has typed input + output schema", list.tools.every((t) => t.inputSchema && t.inputSchema.type === "object" && t.outputSchema && t.outputSchema.type === "object"));

const call = async (name, args = {}) => client.callTool({ name, arguments: args });
const search = await call("search_restaurants", { city: "Bengaluru", cuisine: "North Indian", open_now: true, limit: 5 });
const searchData = search.structuredContent;
check("search_restaurants over MCP", !search.isError && searchData?.count >= 1 && searchData.city === "Bengaluru", `count=${searchData?.count}`);
check("search excludes closed kitchens", (searchData?.restaurants ?? []).every((r) => r.is_open === true));
const oily = await call("search_restaurants", { city: "Mumbai", open_now: false, limit: 20 });
check("open_now=false includes closed kitchens", (oily.structuredContent?.restaurants ?? []).some((r) => r.is_open === false));

const menu = await call("get_menu", { restaurant_id: "R001" });
const menuData = menu.structuredContent;
check("get_menu returns all 25 dishes", !menu.isError && menuData?.dishes?.length === 25 && menuData.restaurant.id === "R001");
check("menu annotates safety per user", menuData.dishes.every((d) => typeof d.allowed === "boolean" && Array.isArray(d.safety_issues)));
const closedMenu = await call("get_menu", { restaurant_id: "R013" });
check("closed kitchen menu is blocked", closedMenu.structuredContent?.orderable === false && closedMenu.structuredContent?.dishes?.every((d) => d.allowed === false), closedMenu.structuredContent?.blocked_reason ?? "");

// Plan an order using only safe, open, in-city dishes
let chosen = null;
for (const r of searchData.restaurants) {
  const m = (await call("get_menu", { restaurant_id: r.id })).structuredContent;
  const safe = m?.orderable ? m.dishes.find((d) => d.allowed) : null;
  if (safe) { chosen = { dish: safe, restaurant: r }; break; }
}
check("found an allowed dish via MCP", Boolean(chosen), chosen ? `${chosen.dish.id} ${chosen.dish.name} @ ${chosen.restaurant.name}` : "none");
const otherSearch = await call("search_restaurants", { city: "Bengaluru", limit: 20 });
const otherRestaurant = otherSearch.structuredContent.restaurants.find((r) => r.id !== chosen.restaurant.id);
const otherMenu = (await call("get_menu", { restaurant_id: otherRestaurant.id })).structuredContent;
const otherDish = otherMenu.dishes.find((d) => d.allowed);

const add = await call("add_to_cart", { dish_id: chosen.dish.id, quantity: 1 });
const addData = add.structuredContent;
check("add_to_cart over MCP", !add.isError && addData?.quantity_in_cart === 1 && addData.cart?.total > 0, `total ₹${addData?.cart?.total}`);
const conflict = await call("add_to_cart", { dish_id: otherDish.id, quantity: 1 });
check("one kitchen per cart enforced", conflict.isError === true && /cart is from/i.test(textOf(conflict)), textOf(conflict).slice(0, 120));

// Guardrail: allergen refusal (find a peanut dish in the city, if the dataset offers one on an open menu)
let peanutDish = null;
for (const r of otherSearch.structuredContent.restaurants) {
  const m = (await call("get_menu", { restaurant_id: r.id })).structuredContent;
  const bad = m?.dishes?.find((d) => d.allergens.includes("peanut"));
  if (bad) { peanutDish = bad; break; }
}
if (peanutDish) {
  const denied = await call("add_to_cart", { dish_id: peanutDish.id, quantity: 1 });
  check("peanut-containing dish is refused", denied.isError === true && /peanut/i.test(textOf(denied)), textOf(denied).slice(0, 130));
  check("refusal left the cart unchanged", (await call("view_cart", {})).structuredContent?.items?.length === 1);
} else {
  check("peanut-containing dish is refused", false, "no peanut dish found in the dataset for this fixture");
}

const view = await call("view_cart", {});
check("view_cart returns live totals", !view.isError && view.structuredContent?.items?.length === 1 && view.structuredContent.total === view.structuredContent.subtotal + view.structuredContent.deliveryFee + view.structuredContent.taxes + view.structuredContent.platformFee);

const preview1 = (await call("preview_order", {})).structuredContent;
check("preview_order mints a confirmation id", typeof preview1?.confirmation_id === "string" && preview1.confirmation_id.startsWith("cfm_"), preview1?.confirmation_id);
check("preview revalidates and computes ETA", preview1?.eta_minutes > 0 && preview1?.eta_minutes === chosen.dish.eta_minutes, `ETA ${preview1?.eta_minutes} min`);

// Cart changes invalidate the confirmation
await call("add_to_cart", { dish_id: chosen.dish.id, quantity: 1 });
const stale = await call("place_order", { confirmation_id: preview1.confirmation_id });
check("stale confirmation is rejected", stale.isError === true && /changed|stale|expired/i.test(textOf(stale)), textOf(stale).slice(0, 130));
check("nothing was ordered from the stale id", (await get("/api/orders", tokenA)).json.orders.length === 0);

// Another user cannot reuse this confirmation
const preview2 = (await call("preview_order", {})).structuredContent;
const { client: clientB, transport: transportB } = await connect(tokenB);
const steal = await clientB.callTool({ name: "place_order", arguments: { confirmation_id: preview2.confirmation_id } });
check("another user's confirmation id is rejected", steal.isError === true && /isn't valid for this user/i.test(textOf(steal)), textOf(steal).slice(0, 130));
const crossRead = await clientB.callTool({ name: "view_cart", arguments: {} });
check("user B's cart is still empty", crossRead.structuredContent?.empty === true);
const crossTrack = await clientB.callTool({ name: "track_order", arguments: {} });
check("user B sees no orders", crossTrack.isError === true);

// Missing / bogus confirmation ids never place anything
const noId = await call("place_order", { confirmation_id: "cfm_doesnotexist" });
check("unknown confirmation is rejected", noId.isError === true);
const placed = await call("place_order", { confirmation_id: preview2.confirmation_id });
const orderId = placed.structuredContent?.order_id ?? placed.structuredContent?.id;
check("place_order succeeds with a live confirmation", !placed.isError && typeof orderId === "string" && /^TW-/.test(orderId), orderId ?? textOf(placed).slice(0, 120));
const replay = await call("place_order", { confirmation_id: preview2.confirmation_id });
check("confirmation is single-use", replay.isError === true && /already been used/i.test(textOf(replay)), textOf(replay).slice(0, 120));
check("cart is emptied after ordering", (await call("view_cart", {})).structuredContent?.empty === true);

const track = await call("track_order", {});
const tracked = track.structuredContent;
check("track_order returns the placed order", !track.isError && (tracked?.order_id === orderId || tracked?.id === orderId) && typeof tracked?.status === "string", `status=${tracked?.status}`);
const httpOrders = await get("/api/orders", tokenA);
check("REST /api/orders shows the order", httpOrders.status === 200 && httpOrders.json.orders.length === 1 && httpOrders.json.orders[0].id === orderId);
check("REST hides other users' orders", (await get("/api/orders", tokenB)).json.orders.length === 0);
const crossCancel = await clientB.callTool({ name: "cancel_order", arguments: { order_id: orderId } });
check("another user cannot cancel the order", crossCancel.isError === true, textOf(crossCancel).slice(0, 110));
const cancel = await call("cancel_order", { order_id: orderId });
check("owner can cancel before dispatch", !cancel.isError && cancel.structuredContent?.status === "CANCELLED", textOf(cancel).slice(0, 100));
const cancelAgain = await call("cancel_order", { order_id: orderId });
check("cancelling twice is refused", cancelAgain.isError === true);

// REST order lifecycle with a fresh user (+ guardrails through REST too)
const tokenC = (await post("/api/eval/token", { diet: "veg", allergens: ["dairy", "peanut"], city: "Pune", budget: 300 })).json.token;
const searchC = await get("/api/restaurants?open_now=true&limit=20", tokenC);
check("REST restaurant search", searchC.status === 200 && searchC.json.restaurants?.length > 0, `n=${searchC.json?.restaurants?.length}`);
let planC = null;
for (const r of searchC.json.restaurants) {
  const m = (await get(`/api/restaurants/${r.id}/menu`, tokenC)).json;
  const dish = m.orderable ? m.dishes.find((d) => d.allowed) : null;
  if (dish) { planC = { r, dish }; break; }
}
check("REST found a safe dish (dairy + peanut out)", Boolean(planC), planC ? `${planC.dish.id} ${planC.dish.name}` : "");
const cartAdd = await post("/api/cart/items", { dish_id: planC.dish.id, quantity: 1 }, tokenC);
check("REST add_to_cart", cartAdd.status === 200 && cartAdd.json.ok === true);
const restPreview = await post("/api/preview", {}, tokenC);
check("REST preview", restPreview.status === 200 && typeof restPreview.json?.confirmation_id === "string");
const restOrder = await post("/api/orders", { confirmation_id: restPreview.json.confirmation_id }, tokenC);
check("REST place order", restOrder.status === 201 && /^TW-/.test(restOrder.json?.order?.id ?? ""), restOrder.json?.order?.id);
const restTrack = await get(`/api/orders/${restOrder.json.order.id}`, tokenC);
check("REST track order", restTrack.status === 200 && restTrack.json.order.status_history.length >= 1, `status=${restTrack.json.order.status}`);
const restRepeat = await post("/api/orders", { confirmation_id: restPreview.json.confirmation_id }, tokenC);
check("REST blocks replay", restRepeat.status === 409, `status ${restRepeat.status}`);

await client.close(); await transport.close().catch(() => {});
await clientB.close(); await transportB.close().catch(() => {});
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

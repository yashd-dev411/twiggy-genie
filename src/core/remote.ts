/**
 * RemoteBackend: the browser's bridge to the Twiggy server.
 *
 * When the web app is served by the Twiggy Node server, the runtime swaps its
 * in-process Backend for this class. Every commerce action then travels over HTTP:
 *  - the eight agent tool calls go to POST /mcp as real MCP JSON-RPC `tools/call`
 *    requests (the same tools Claude Desktop, Cursor or MCP Inspector call)
 *  - session, profile, chat and agent memory use the REST API
 *  - live order updates arrive over Server-Sent Events (handled in runtime.ts)
 *
 * The engine calls the backend synchronously, so this bridge uses synchronous
 * XMLHttpRequest against the same-origin server. Requests are local and take a few
 * milliseconds; errors are re-thrown as CommerceError with the tool error code.
 */
import { Backend, createEmptyData } from "./backend";
import type {
  AddToCartArgs,
  AddToCartOutput,
  CancelOrderOutput,
  MenuOutput,
  SearchRestaurantsArgs,
  SearchRestaurantsOutput,
  UpdateProfilePatch,
} from "./backend";
import type {
  AgentState,
  Cart,
  CartView,
  ChatMessage,
  Order,
  Preview,
  Profile,
  UserRecord,
} from "./types";
import { CommerceError } from "./types";

const TOKEN_KEY = "twiggy.server.token";

function readToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage can be blocked; the in-memory token still works for this tab.
  }
}

function parseSsePayload(text: string): unknown {
  let last: unknown = null;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    try {
      last = JSON.parse(trimmed.slice(5).trim());
    } catch {
      // ignore keep-alives and partial frames
    }
  }
  return last;
}

interface RawResponse {
  status: number;
  data: Record<string, unknown> | null;
}

function errorFrom(raw: RawResponse): CommerceError {
  const err = raw.data?.error as { code?: string; message?: string } | undefined;
  return new CommerceError(err?.code ?? `HTTP_${raw.status}`, err?.message ?? `The server refused the request (${raw.status}).`);
}

export class RemoteBackend extends Backend {
  private token: string | null;
  private cachedProfile: Profile | null = null;
  private seq = 0;

  constructor() {
    super(createEmptyData());
    this.token = readToken();
  }

  // ----------------------------- transport --------------------------------

  private raw(method: string, path: string, body?: unknown, auth = true): RawResponse {
    const xhr = new XMLHttpRequest();
    xhr.open(method, path, false);
    xhr.setRequestHeader("Accept", "application/json, text/event-stream");
    if (body !== undefined) xhr.setRequestHeader("Content-Type", "application/json");
    if (auth && this.token) xhr.setRequestHeader("Authorization", `Bearer ${this.token}`);
    try {
      xhr.send(body !== undefined ? JSON.stringify(body) : null);
    } catch {
      throw new CommerceError("NETWORK", "Can't reach the Twiggy server. Check that it is running.");
    }
    if (xhr.status === 0) {
      throw new CommerceError("NETWORK", "Can't reach the Twiggy server. Check that it is running.");
    }
    const text = xhr.responseText ?? "";
    let data: Record<string, unknown> | null = null;
    if (text) {
      try {
        data = JSON.parse(text) as Record<string, unknown>;
      } catch {
        data = (parseSsePayload(text) as Record<string, unknown> | null) ?? null;
      }
    }
    return { status: xhr.status, data };
  }

  private api<T>(method: string, path: string, body?: unknown, auth = true): T {
    const raw = this.raw(method, path, body, auth);
    if (raw.status < 200 || raw.status >= 300) throw errorFrom(raw);
    return raw.data as T;
  }

  /** Call one of the eight real MCP tools over JSON-RPC at POST /mcp. */
  private mcp<T>(name: string, args: Record<string, unknown>): T {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(args)) {
      if (value !== undefined) clean[key] = value;
    }
    this.seq += 1;
    const raw = this.raw("POST", "/mcp", {
      jsonrpc: "2.0",
      id: this.seq,
      method: "tools/call",
      params: { name, arguments: clean },
    });
    if (raw.data?.error) {
      const err = raw.data.error as { code?: number | string; message?: string };
      const code = err.code === -32001 || raw.status === 401 ? "UNAUTHENTICATED" : "MCP_ERROR";
      throw new CommerceError(code, err.message ?? "The MCP server refused the call.");
    }
    const result = raw.data?.result as
      | { isError?: boolean; content?: Array<{ type: string; text?: string }>; structuredContent?: unknown }
      | undefined;
    if (!result) throw errorFrom(raw);
    if (result.isError) {
      const text = String(result.content?.[0]?.text ?? "The tool failed.");
      const match = /\[([A-Z0-9_]+)\]\s*$/.exec(text);
      throw new CommerceError(match?.[1] ?? "TOOL_ERROR", match ? text.replace(/\s*\[[A-Z0-9_]+\]\s*$/, "") : text);
    }
    return result.structuredContent as T;
  }

  // ------------------------------ session ---------------------------------

  hasToken(): boolean {
    return Boolean(this.token);
  }

  sessionToken(): string | null {
    return this.token;
  }

  async login(email: string, password: string): Promise<Profile> {
    const data = this.api<{ token: string; profile: Profile }>(
      "POST",
      "/api/auth/login",
      { email, password },
      false,
    );
    this.setSession(data.token, data.profile);
    return data.profile;
  }

  async signup(input: {
    name: string;
    email: string;
    password: string;
    city: string;
    diet?: string;
    budget?: number;
  }): Promise<Profile> {
    const data = this.api<{ token: string; profile: Profile }>("POST", "/api/auth/signup", input, false);
    this.setSession(data.token, data.profile);
    return data.profile;
  }

  async demoLogin(): Promise<Profile> {
    return this.login("demo@twiggy.in", "genie123");
  }

  async restore(): Promise<Profile> {
    const data = this.api<{ profile: Profile }>("GET", "/api/me");
    this.cachedProfile = data.profile;
    return data.profile;
  }

  setSession(token: string, profile: Profile): void {
    this.token = token;
    this.cachedProfile = profile;
    writeToken(token);
  }

  clearSession(): void {
    this.token = null;
    this.cachedProfile = null;
    writeToken(null);
  }

  patchProfile(patch: UpdateProfilePatch): { profile: Profile; removed: string[]; cityChanged: boolean } {
    const data = this.api<{ profile: Profile; removed_from_cart?: string[]; city_changed?: boolean }>(
      "PATCH",
      "/api/me",
      patch,
    );
    this.cachedProfile = data.profile;
    return { profile: data.profile, removed: data.removed_from_cart ?? [], cityChanged: Boolean(data.city_changed) };
  }

  currentUserId(): string | null {
    return this.cachedProfile?.id ?? null;
  }

  // --------------------------- Backend overrides --------------------------

  override getActiveUser(): UserRecord | null {
    if (!this.cachedProfile) return null;
    return {
      ...this.cachedProfile,
      passwordHash: "",
      passwordSalt: "",
      createdAt: 0,
      updatedAt: 0,
    };
  }

  override setActiveUser(userId: string | null): void {
    if (userId === null) this.cachedProfile = null;
  }

  override advanceOrders(): [] {
    return [];
  }

  override profile(_userId: string): Profile {
    const data = this.api<{ profile: Profile }>("GET", "/api/me");
    this.cachedProfile = data.profile;
    return data.profile;
  }

  override getChat(_userId: string): ChatMessage[] {
    return this.api<{ messages: ChatMessage[] }>("GET", "/api/chat").messages;
  }

  override appendMessage(_userId: string, message: ChatMessage): void {
    this.api("POST", "/api/chat", { message });
  }

  override clearChat(_userId: string): void {
    this.api("DELETE", "/api/chat");
  }

  override getAgent(_userId: string): AgentState {
    return this.api<{ agent: AgentState }>("GET", "/api/agent").agent;
  }

  override saveAgent(_userId: string, state: AgentState): void {
    this.api("PUT", "/api/agent", { agent: state });
  }

  override getCart(_userId: string): Cart {
    return this.getCartView(_userId).cart;
  }

  override getCartView(_userId: string): CartView {
    return this.mcp<CartView>("view_cart", {});
  }

  override addToCart(_userId: string, dishId: string, qty: number, opts: AddToCartArgs = {}): AddToCartOutput {
    return this.mcp<AddToCartOutput>("add_to_cart", {
      dish_id: dishId,
      quantity: qty,
      mode: opts.mode ?? "add",
      allow_replace: opts.allow_replace,
    });
  }

  override clearCart(_userId: string): CartView {
    return this.api<CartView>("DELETE", "/api/cart");
  }

  override searchRestaurants(_userId: string, args: SearchRestaurantsArgs = {}): SearchRestaurantsOutput {
    return this.mcp<SearchRestaurantsOutput>("search_restaurants", args as Record<string, unknown>);
  }

  override getMenu(_userId: string, restaurantId: string): MenuOutput {
    return this.mcp<MenuOutput>("get_menu", { restaurant_id: restaurantId });
  }

  override previewOrder(_userId: string): Preview {
    return this.mcp<Preview>("preview_order", {});
  }

  override placeOrder(_userId: string, confirmationId: string): Order {
    const data = this.mcp<Order & { order_id?: string }>("place_order", { confirmation_id: confirmationId });
    const { order_id: _orderId, ...order } = data;
    void _orderId;
    return order as Order;
  }

  override getOrders(_userId: string): Order[] {
    return this.api<{ orders: Order[] }>("GET", "/api/orders").orders;
  }

  override getOrder(_userId: string, orderId: string): Order | null {
    const raw = this.raw("GET", `/api/orders/${encodeURIComponent(orderId)}`);
    if (raw.status === 404) return null;
    if (raw.status < 200 || raw.status >= 300) throw errorFrom(raw);
    return (raw.data as { order: Order }).order;
  }

  override cancelOrder(_userId: string, orderId?: string): CancelOrderOutput {
    const data = this.mcp<{ order: Order; message?: string }>("cancel_order", orderId ? { order_id: orderId } : {});
    return { ok: true, order: data.order, refund_note: data.message ?? "" };
  }
}

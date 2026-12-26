/**
 * Browser runtime: persistence, auth/session wiring, streaming event → React state,
 * the live order-status ticker, and the small amount of ephemeral UI state.
 */
import { Backend, createEmptyData, type UpdateProfilePatch } from "./backend";
import { RemoteBackend } from "./remote";
import { CITIES, CITY_ADDRESS, DEFAULT_BUDGET, baseDishName, getDish } from "./catalog";
import { runTurn } from "./engine";
import type { EngineEvent } from "./engine";
import type {
  AgentAction,
  AgentState,
  CartView,
  ChatMessage,
  City,
  Diet,
  Order,
  OrderStatus,
  PersistedData,
  QuickReply,
  TurnInput,
  UserRecord,
} from "./types";

export type View = "genie" | "discover" | "orders";
export type ToastTone = "info" | "success" | "error";

export interface RuntimeUi {
  profileOpen: boolean;
  engineOpen: boolean;
  trackerOrderId: string | null;
  menuRestaurantId: string | null;
  cartOpen: boolean;
  groupOpen: boolean;
}

export interface RuntimeToast {
  id: string;
  message: string;
  tone: ToastTone;
}

export interface RuntimeState {
  ready: boolean;
  user: UserRecord | null;
  view: View;
  messages: ChatMessage[];
  agent: AgentState;
  cart: CartView;
  orders: Order[];
  busy: boolean;
  ui: RuntimeUi;
  toast: RuntimeToast | null;
}

const STORAGE_KEY = "twiggy.genie.v1";
const DEMO_EMAIL = "demo@twiggy.in";
const DEMO_PASSWORD = "genie123";

function emptyCartView(city: City = "Bengaluru"): CartView {
  return {
    cart: { restaurantId: null, items: [], version: 0, updatedAt: 0 },
    items: [],
    itemCount: 0,
    restaurant: null,
    address: CITY_ADDRESS[city],
    etaMinutes: null,
    subtotal: 0,
    deliveryFee: 0,
    taxes: 0,
    platformFee: 0,
    total: 0,
    bill: [],
    budget: DEFAULT_BUDGET,
    budgetDelta: -DEFAULT_BUDGET,
    overBudget: false,
    warnings: [],
    empty: true,
  };
}

function initialUi(): RuntimeUi {
  return {
    profileOpen: false,
    engineOpen: false,
    trackerOrderId: null,
    menuRestaurantId: null,
    cartOpen: false,
    groupOpen: false,
  };
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function bytesToHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hashPassword(password: string, salt: string): Promise<string> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (subtle) {
      const enc = new TextEncoder();
      const key = await subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
      const bits = await subtle.deriveBits(
        { name: "PBKDF2", salt: enc.encode(salt), iterations: 120_000, hash: "SHA-256" },
        key,
        256,
      );
      return bytesToHex(bits);
    }
  } catch {
    // fall through to the deterministic fallback below
  }
  let h1 = 0x811c9dc5;
  let h2 = 0xc2b2ae35;
  const input = `${salt}:${password}`;
  for (let round = 0; round < 2000; round += 1) {
    for (let i = 0; i < input.length; i += 1) {
      h1 ^= input.charCodeAt(i) + round;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= input.charCodeAt(input.length - 1 - i) + round * 31;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function updateMessage(order: Order, status: OrderStatus, at: number): ChatMessage {
  const items = order.items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.name}`).join(", ");
  let text: string;
  let cards: ChatMessage["cards"];
  switch (status) {
    case "ACCEPTED":
      text = `${order.restaurant_name} has accepted ${order.id} and is getting started on your ${items}.`;
      break;
    case "PREPARING":
      text = `Your ${items} is on the stove now. I'll keep watch and ping you the moment it leaves the kitchen.`;
      break;
    case "OUT_FOR_DELIVERY":
      text = `On the way — your order from ${order.restaurant_name} has been picked up. Expected around ${clock(order.deliver_by)}.`;
      break;
    case "DELIVERED":
      text = `Delivered — order ${order.id} from ${order.restaurant_name} is at your door. Hope every bite hit the spot. Want the usual again?`;
      cards = [{ type: "quick_replies", replies: [{ label: "Order that again", action: { kind: "reorder", order_id: order.id } }] }];
      break;
    default:
      text = `${order.id}: ${status}`;
  }
  return {
    id: newId("upd"),
    role: "assistant",
    text,
    created_at: at,
    kind: "order_update",
    order_id: order.id,
    cards,
  };
}

function clock(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  } catch {
    return new Date(ts).toISOString();
  }
}

export class GenieRuntime {
  state: RuntimeState;
  private backend: Backend | null = null;
  private remote: RemoteBackend | null = null;
  private events: EventSource | null = null;
  private listeners = new Set<() => void>();
  private currentEphemeral: ChatMessage | null = null;
  private initPromise: Promise<void> | null = null;
  private tickId: number | null = null;
  private toastTimer: number | null = null;

  constructor() {
    this.state = {
      ready: false,
      user: null,
      view: "genie",
      messages: [],
      agent: {},
      cart: emptyCartView(),
      orders: [],
      busy: false,
      ui: initialUi(),
      toast: null,
    };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): RuntimeState => this.state;

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private setState(patch: Partial<RuntimeState>): void {
    this.state = { ...this.state, ...patch };
    this.notify();
  }

  private persist(data: PersistedData): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Storage can be full or blocked (private mode). The in-memory session still works.
    }
  }

  // ------------------------------ boot -----------------------------------

  init(): Promise<void> {
    if (!this.initPromise) this.initPromise = this.boot();
    return this.initPromise;
  }

  private async detectServer(): Promise<boolean> {
    try {
      const response = await fetch("/api/health", { headers: { Accept: "application/json" }, cache: "no-store" });
      if (!response.ok) return false;
      const data = (await response.json()) as { service?: string };
      return data?.service === "twiggy-genie";
    } catch {
      return false;
    }
  }

  private connectEvents(remote: RemoteBackend): void {
    this.disconnectEvents();
    const token = remote.sessionToken();
    if (!token || typeof EventSource === "undefined") return;
    try {
      const source = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
      source.addEventListener("order_update", () => {
        this.refreshFromBackend();
      });
      this.events = source;
    } catch {
      this.events = null;
    }
  }

  private disconnectEvents(): void {
    if (this.events) {
      this.events.close();
      this.events = null;
    }
  }

  private async bootRemote(remote: RemoteBackend): Promise<void> {
    if (remote.hasToken()) {
      try {
        await remote.restore();
      } catch {
        remote.clearSession();
      }
    }
    if (!remote.getActiveUser()) {
      try {
        await remote.demoLogin();
      } catch {
        // Leave signed out; the auth screen appears.
      }
    }
    this.connectEvents(remote);
    this.refreshFromBackend();
  }

  private async boot(): Promise<void> {
    if (await this.detectServer()) {
      const remote = new RemoteBackend();
      this.backend = remote;
      this.remote = remote;
      await this.bootRemote(remote);
      this.setState({ ready: true });
      return;
    }
    let parsed: Partial<PersistedData> | null = null;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) parsed = JSON.parse(raw) as Partial<PersistedData>;
    } catch {
      parsed = null;
    }
    const existingUsers = parsed?.users ? Object.keys(parsed.users).length : 0;
    const backend = new Backend(parsed ?? createEmptyData(), (data) => this.persist(data));
    this.backend = backend;

    let demo = backend.findUserByEmail(DEMO_EMAIL);
    if (!demo) {
      const salt = newId("salt");
      const now = Date.now();
      demo = {
        id: "usr_demo",
        name: "Aarav Mehta",
        email: DEMO_EMAIL,
        phone: "",
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        address: { ...CITY_ADDRESS.Bengaluru },
        budget: 500,
        passwordHash: await hashPassword(DEMO_PASSWORD, salt),
        passwordSalt: salt,
        createdAt: now,
        updatedAt: now,
      };
      backend.insertUser(demo);
      if (existingUsers === 0) backend.setActiveUser(demo.id);
    }
    if (backend.data.activeUserId && !backend.getActiveUser()) backend.setActiveUser(null);

    this.startTicker();
    this.refreshFromBackend();
    this.setState({ ready: true });
  }

  private startTicker(): void {
    if (this.tickId !== null || typeof window === "undefined") return;
    this.tickId = window.setInterval(() => this.tick(), 1000);
  }

  private tick(): void {
    const backend = this.backend;
    if (!backend || this.remote) return;
    const changes = backend.advanceOrders(Date.now());
    if (!changes.length) return;
    for (const change of changes) {
      const order = backend.getOrder(change.userId, change.orderId);
      if (!order) continue;
      backend.appendMessage(change.userId, updateMessage(order, change.status, change.at));
    }
    this.refreshFromBackend();
  }

  // ------------------------------ state ----------------------------------

  private refreshFromBackend(): void {
    const backend = this.backend;
    if (!backend) return;
    const user = backend.getActiveUser();
    if (!user) {
      this.state = {
        ...this.state,
        user: null,
        messages: [],
        agent: {},
        cart: emptyCartView(),
        orders: [],
      };
      this.notify();
      return;
    }
    const chat = backend.getChat(user.id);
    const messages = this.currentEphemeral ? [...chat, this.currentEphemeral] : chat;
    this.state = {
      ...this.state,
      user,
      messages,
      agent: backend.getAgent(user.id),
      cart: backend.getCartView(user.id),
      orders: backend.getOrders(user.id),
    };
    this.notify();
  }

  /** Update only the streaming bubble, without re-fetching chat/cart/agent state. */
  private publishEphemeral(): void {
    const ephemeral = this.currentEphemeral;
    const base = this.state.messages.filter((m) => m.id !== ephemeral?.id);
    this.setState({ messages: ephemeral ? [...base, ephemeral] : base });
  }

  private handleEngineEvent(event: EngineEvent): void {
    switch (event.type) {
      case "user_appended":
        this.refreshFromBackend();
        break;
      case "assistant_start":
        this.currentEphemeral = {
          ...event.message,
          tool_runs: [],
          cards: [],
          text: "",
          streaming: true,
        };
        if (this.remote) this.publishEphemeral();
        else this.refreshFromBackend();
        break;
      case "tool_start":
        if (this.currentEphemeral) {
          this.currentEphemeral = {
            ...this.currentEphemeral,
            tool_runs: [...(this.currentEphemeral.tool_runs ?? []), event.run],
          };
        }
        if (this.remote) this.publishEphemeral();
        else this.refreshFromBackend();
        break;
      case "tool_result":
        if (this.currentEphemeral) {
          const existing = this.currentEphemeral.tool_runs ?? [];
          const found = existing.some((r) => r.id === event.run.id);
          this.currentEphemeral = {
            ...this.currentEphemeral,
            tool_runs: found
              ? existing.map((r) => (r.id === event.run.id ? event.run : r))
              : [...existing, event.run],
          };
        }
        this.refreshFromBackend();
        break;
      case "text_delta":
        if (this.currentEphemeral) {
          this.currentEphemeral = {
            ...this.currentEphemeral,
            text: this.currentEphemeral.text + event.delta,
          };
        }
        if (this.remote) this.publishEphemeral();
        else this.refreshFromBackend();
        break;
      case "assistant_done":
        this.currentEphemeral = null;
        this.refreshFromBackend();
        break;
    }
  }

  // ------------------------------ turns ----------------------------------

  private async executeTurn(input: TurnInput): Promise<boolean> {
    const backend = this.backend;
    const user = this.state.user;
    if (!backend || !user || this.state.busy) return false;
    this.setState({ busy: true });
    try {
      await runTurn(backend, user.id, input, {
        emit: (event) => this.handleEngineEvent(event),
        pacing: true,
      });
      return true;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown error";
      const message: ChatMessage = {
        id: newId("err"),
        role: "assistant",
        text: `I hit a snag while putting that together: ${detail} Nothing has been placed. Want to try that again?`,
        created_at: Date.now(),
        kind: "text",
      };
      backend.appendMessage(user.id, message);
      return false;
    } finally {
      this.currentEphemeral = null;
      this.setState({ busy: false });
      this.refreshFromBackend();
    }
  }

  sendMessage(text: string): Promise<boolean> {
    const trimmed = text.trim();
    if (!trimmed) return Promise.resolve(false);
    return this.executeTurn({ type: "text", text: trimmed.slice(0, 600) });
  }

  runAction(action: AgentAction, label: string): Promise<boolean> {
    return this.executeTurn({ type: "action", action, label });
  }

  quickReply(reply: QuickReply): Promise<boolean> {
    if (reply.action) return this.runAction(reply.action, reply.label);
    return this.sendMessage(reply.value ?? reply.label);
  }

  async newChat(): Promise<void> {
    if (this.state.busy || !this.backend || !this.state.user) return;
    this.backend.clearChat(this.state.user.id);
    this.refreshFromBackend();
  }

  clearCart(): void {
    if (this.state.busy || !this.backend || !this.state.user) return;
    this.backend.clearCart(this.state.user.id);
    const agent = this.backend.getAgent(this.state.user.id);
    delete agent.pending;
    delete agent.replace;
    this.backend.saveAgent(this.state.user.id, agent);
    this.refreshFromBackend();
  }

  /** Copy a human label for an action so the transcript reads naturally. */
  labelForAction(action: AgentAction): string {
    switch (action.kind) {
      case "add_dish": {
        const dish = getDish(action.dish_id);
        return dish ? `Add ${baseDishName(dish.name)} to cart` : "Add a dish";
      }
      case "remove_dish":
        return "Remove it from cart";
      case "set_qty":
        return action.qty === 0 ? "Remove it from cart" : `Make it ${action.qty}`;
      case "new_cart":
        return "Start a fresh cart";
      case "preview_cart":
        return "Review my cart";
      case "confirm_preview":
        return action.stage === "second" ? "Yes, place it" : "Yes, place the order";
      case "decline_preview":
        return "No — keep my cart as it is";
      case "clear_cart":
        return "Clear my cart";
      case "cancel_order":
        return "Cancel my order";
      case "track_order":
        return "Track my order";
      case "reorder":
        return "Order that again";
    }
  }

  // ------------------------------ auth -----------------------------------

  private resetSessionUi(): void {
    this.currentEphemeral = null;
    this.state = { ...this.state, ui: initialUi(), view: "genie" };
  }

  async signIn(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
    if (this.state.busy) return { ok: false, error: "Let me finish this reply first." };
    if (this.remote) {
      try {
        await this.remote.login(email.trim().toLowerCase(), password);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "Sign in failed." };
      }
      this.connectEvents(this.remote);
      this.resetSessionUi();
      this.refreshFromBackend();
      return { ok: true };
    }
    const backend = this.backend;
    if (!backend) return { ok: false, error: "Still waking up — try again in a moment." };
    const user = backend.findUserByEmail(email);
    if (!user) return { ok: false, error: "That email and password combination doesn't match an account." };
    const hash = await hashPassword(password, user.passwordSalt || "twiggy");
    if (hash !== user.passwordHash) {
      return { ok: false, error: "That email and password combination doesn't match an account." };
    }
    backend.setActiveUser(user.id);
    this.resetSessionUi();
    this.refreshFromBackend();
    return { ok: true };
  }

  async signInDemo(): Promise<{ ok: boolean; error?: string }> {
    if (this.state.busy) return { ok: false, error: "Let me finish this reply first." };
    if (this.remote) {
      try {
        await this.remote.demoLogin();
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "The demo account isn't available." };
      }
      this.connectEvents(this.remote);
      this.resetSessionUi();
      this.refreshFromBackend();
      return { ok: true };
    }
    const backend = this.backend;
    const demo = backend?.findUserByEmail(DEMO_EMAIL);
    if (!backend || !demo) return { ok: false, error: "The demo account isn't available in this browser." };
    backend.setActiveUser(demo.id);
    this.resetSessionUi();
    this.refreshFromBackend();
    return { ok: true };
  }

  async signUp(input: {
    name: string;
    email: string;
    password: string;
    city: City;
    diet?: Diet;
    budget?: number;
  }): Promise<{ ok: boolean; error?: string }> {
    if (this.state.busy) return { ok: false, error: "Let me finish this reply first." };
    const backend = this.backend;
    if (!backend) return { ok: false, error: "Still waking up — try again in a moment." };
    const name = input.name.trim();
    const email = input.email.trim().toLowerCase();
    if (name.length < 2) return { ok: false, error: "Please tell me your name." };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "That email address doesn't look right." };
    if (input.password.length < 6) return { ok: false, error: "Use at least 6 characters for your password." };
    if (!CITIES.includes(input.city)) return { ok: false, error: "Choose one of our six cities." };
    if (this.remote) {
      try {
        await this.remote.signup({
          name: name.slice(0, 80),
          email,
          password: input.password,
          city: input.city,
          diet: input.diet ?? "nonveg",
          budget: Math.max(100, Math.min(20_000, Math.round(input.budget ?? DEFAULT_BUDGET))),
        });
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "Sign up failed." };
      }
      this.connectEvents(this.remote);
      this.resetSessionUi();
      this.refreshFromBackend();
      return { ok: true };
    }
    if (backend.findUserByEmail(email)) return { ok: false, error: "An account with that email already exists — try signing in." };
    const salt = newId("salt");
    const now = Date.now();
    const user: UserRecord = {
      id: `usr_${newId("u")}`,
      name: name.slice(0, 80),
      email,
      phone: "",
      diet: input.diet ?? "nonveg",
      allergens: [],
      city: input.city,
      address: { ...CITY_ADDRESS[input.city] },
      budget: Math.max(100, Math.min(20_000, Math.round(input.budget ?? DEFAULT_BUDGET))),
      passwordHash: await hashPassword(input.password, salt),
      passwordSalt: salt,
      createdAt: now,
      updatedAt: now,
    };
    backend.insertUser(user);
    backend.setActiveUser(user.id);
    this.resetSessionUi();
    this.refreshFromBackend();
    return { ok: true };
  }

  signOut(): void {
    if (this.state.busy || !this.backend) return;
    if (this.remote) {
      this.disconnectEvents();
      this.remote.clearSession();
      this.resetSessionUi();
      this.refreshFromBackend();
      this.setState({ ui: initialUi(), view: "genie", toast: null });
      return;
    }
    this.backend.setActiveUser(null);
    this.resetSessionUi();
    this.refreshFromBackend();
    this.setState({ ui: initialUi(), view: "genie", toast: null });
  }

  updateProfile(patch: UpdateProfilePatch): { ok: boolean; error?: string; removedDishNames?: string[] } {
    const backend = this.backend;
    const user = this.state.user;
    if (!backend || !user) return { ok: false, error: "You're signed out." };
    if (this.state.busy) return { ok: false, error: "Let me finish this reply first." };
    if (this.remote) {
      if (patch.name !== undefined && patch.name.trim().length < 2) return { ok: false, error: "Please use at least 2 characters for your name." };
      if (patch.email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.email.trim())) {
        return { ok: false, error: "That email address doesn't look right." };
      }
      try {
        const result = this.remote.patchProfile(patch);
        if (result.cityChanged) {
          this.remote.clearChat(user.id);
          this.currentEphemeral = null;
          this.setState({ view: "genie", messages: [] });
        }
        this.refreshFromBackend();
        this.showToast(
          result.removed.length
            ? `Profile saved. I removed ${result.removed.join(", ")} from your cart because it no longer fits.`
            : "Profile saved.",
          "success",
        );
        return { ok: true, removedDishNames: result.removed };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "Could not save your profile." };
      }
    }
    if (patch.email && patch.email.trim().toLowerCase() !== user.email) {
      const clash = backend.findUserByEmail(patch.email);
      if (clash && clash.id !== user.id) return { ok: false, error: "Another account already uses that email." };
    }
    if (patch.name !== undefined && patch.name.trim().length < 2) return { ok: false, error: "Please use at least 2 characters for your name." };
    if (patch.email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.email.trim())) {
      return { ok: false, error: "That email address doesn't look right." };
    }
    const result = backend.updateProfile(user.id, patch);
    if (result.cityChanged) {
      backend.clearChat(user.id);
      this.currentEphemeral = null;
      this.setState({ view: "genie", messages: [] });
    } else {
      const agent = backend.getAgent(user.id);
      if (agent.pending || agent.replace) {
        delete agent.pending;
        delete agent.replace;
        backend.saveAgent(user.id, agent);
      }
    }
    this.refreshFromBackend();
    this.showToast(
      result.removedDishNames.length
        ? `Profile saved. I removed ${result.removedDishNames.join(", ")} from your cart because it no longer fits.`
        : "Profile saved.",
      "success",
    );
    return { ok: true, removedDishNames: result.removedDishNames };
  }

  /** Manual cart edits from the live panel. They invalidate any pending confirmation. */
  setCartQty(dishId: string, qty: number): boolean {
    const backend = this.backend;
    const user = this.state.user;
    if (!backend || !user || this.state.busy) return false;
    try {
      backend.addToCart(user.id, dishId, Math.max(0, Math.min(20, Math.round(qty))), {
        mode: qty <= 0 ? "remove" : "set",
      });
    } catch (error) {
      this.showToast(error instanceof Error ? error.message : "I couldn't update that cart line.", "error");
      return false;
    }
    const agent = backend.getAgent(user.id);
    if (agent.pending || agent.replace) {
      delete agent.pending;
      delete agent.replace;
      backend.saveAgent(user.id, agent);
    }
    this.refreshFromBackend();
    const view = this.backend?.getCartView(user.id);
    if (view && !view.empty) {
      this.showToast("Cart updated. Ask Genie to review it before ordering — totals and rules need a fresh check.", "info");
    }
    return true;
  }

  removeCartItem(dishId: string): boolean {
    return this.setCartQty(dishId, 0);
  }

  orderAgain(orderId: string): void {
    if (this.state.busy || !this.state.user) return;
    if (!this.state.cart.empty) {
      this.setView("genie");
      this.showToast("Your cart already has something in it. Clear it first, then I can rebuild that order.", "info");
      return;
    }
    this.setView("genie");
    void this.runAction({ kind: "reorder", order_id: orderId }, "Order that again");
  }

  // ----------------------------- UI state --------------------------------

  setView(view: View): void {
    this.setState({ view, ui: { ...this.state.ui, menuRestaurantId: null, cartOpen: false } });
  }

  openProfile(): void {
    this.setState({ ui: { ...this.state.ui, profileOpen: true, cartOpen: false } });
  }

  closeProfile(): void {
    this.setState({ ui: { ...this.state.ui, profileOpen: false } });
  }

  openEngine(): void {
    this.setState({ ui: { ...this.state.ui, engineOpen: true, cartOpen: false } });
  }

  closeEngine(): void {
    this.setState({ ui: { ...this.state.ui, engineOpen: false } });
  }

  /** Re-read the signed-in user's orders (for example after a group checkout). */
  refreshOrders(): void {
    const backend = this.backend;
    const user = this.state.user;
    if (!backend || !user) return;
    this.setState({ orders: backend.getOrders(user.id) });
  }

  openTracker(orderId: string): void {
    this.refreshOrders();
    this.setState({ ui: { ...this.state.ui, trackerOrderId: orderId, menuRestaurantId: null } });
  }

  closeTracker(): void {
    this.setState({ ui: { ...this.state.ui, trackerOrderId: null } });
  }

  openMenu(restaurantId: string): void {
    this.setState({ ui: { ...this.state.ui, menuRestaurantId: restaurantId } });
  }

  closeMenu(): void {
    this.setState({ ui: { ...this.state.ui, menuRestaurantId: null } });
  }

  openCart(): void {
    this.setState({ ui: { ...this.state.ui, cartOpen: true } });
  }

  closeCart(): void {
    this.setState({ ui: { ...this.state.ui, cartOpen: false } });
  }

  showToast(message: string, tone: ToastTone = "info"): void {
    const id = newId("toast");
    this.setState({ toast: { id, message, tone } });
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      if (this.state.toast?.id === id) this.setState({ toast: null });
    }, 4200);
  }

  dismissToast(): void {
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.setState({ toast: null });
  }

  /** Convenience for panels: live preview status for the latest assistant preview. */
  isLiveConfirmation(confirmationId: string, stage: "confirm" | "second"): boolean {
    const pending = this.state.agent.pending;
    return Boolean(pending && pending.confirmation_id === confirmationId && pending.stage === stage);
  }

  /** True when the app is served by the Twiggy server (MCP + REST + SQLite mode). */
  isRemote(): boolean {
    return this.remote !== null;
  }

  sessionToken(): string | null {
    return this.remote?.sessionToken() ?? null;
  }

  openGroup(): void {
    this.setState({ ui: { ...this.state.ui, groupOpen: true, cartOpen: false, profileOpen: false } });
  }

  closeGroup(): void {
    this.setState({ ui: { ...this.state.ui, groupOpen: false } });
  }

  toolCatalogue(): Array<{ name: string; description: string }> {
    return this.backend?.toolCatalogue() ?? [];
  }
}

export const runtime = new GenieRuntime();

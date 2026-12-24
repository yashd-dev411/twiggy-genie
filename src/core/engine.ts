import { Backend } from "./backend";
import type { SearchRestaurantsArgs } from "./backend";
import {
  LARGE_ORDER_THRESHOLD,
  MAX_QTY,
  baseDishName,
  etaCopy,
  getDish,
  getRestaurant,
  inr,
  tokenizeSentence,
  stemToken,
} from "./catalog";
import { normaliseText, parseOrderConstraints, parseText } from "./nlu";
import { STARTER_REPLIES, selectDishes } from "./selection";
import type { SelectionResult } from "./selection";
import type {
  AgentAction,
  AgentState,
  CartView,
  ChatCard,
  ChatMessage,
  Dish,
  Order,
  OrderStatus,
  Preview,
  Profile,
  QuickReply,
  ToolRun,
  TurnInput,
} from "./types";
import { CommerceError } from "./types";

export type EngineEvent =
  | { type: "user_appended"; message: ChatMessage }
  | { type: "assistant_start"; message: ChatMessage }
  | { type: "tool_start"; run: ToolRun }
  | { type: "tool_result"; run: ToolRun }
  | { type: "text_delta"; delta: string }
  | { type: "assistant_done"; message: ChatMessage; agent: AgentState; result: TurnResult };

export interface TurnOptions {
  emit?: (event: EngineEvent) => void;
  pacing?: boolean;
}

export interface TurnResult {
  assistant: ChatMessage;
  tool_calls: number;
  order_placed: boolean;
  has_pending: boolean;
  input: TurnInput;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function itemsSummary(items: Array<{ name: string; qty: number }>): string {
  return items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.name}`).join(", ");
}

function clock(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  } catch {
    return new Date(ts).toISOString();
  }
}

function prettyQuery(q: string): string {
  return q
    .split(/\s+/)
    .map((w) => (w.length <= 2 ? w : w[0].toUpperCase() + w.slice(1)))
    .join(" ");
}

function fallbackError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong on my side.";
}

type ToolOutcome<T> = { ok: true; value: T } | { ok: false; error: string; code?: string };

const STATUS_COPY: Record<OrderStatus, string> = {
  PLACED: "Your order has been received.",
  ACCEPTED: "The kitchen has accepted it and is getting started.",
  PREPARING: "It's being cooked now.",
  OUT_FOR_DELIVERY: "The rider has picked it up and is on the way.",
  DELIVERED: "Delivered. Hope every bite hit the spot.",
  CANCELLED: "This order was cancelled.",
};

function previewPrompt(preview: Preview): string {
  let text = `Here's the final check: ${itemsSummary(preview.items)} from ${preview.restaurant.name}, ${etaCopy(preview.eta_minutes)} ETA, ${inr(preview.total)} all-in.`;
  if (preview.over_budget) {
    text += ` That's ${inr(preview.total - preview.budget)} over your usual ${inr(preview.budget)} budget.`;
  }
  if (preview.large_order) {
    text += ` It's above ${inr(LARGE_ORDER_THRESHOLD)}.`;
  }
  if (preview.large_order || preview.over_budget) {
    text += " I'll ask for one extra yes after this.";
  }
  text += " Shall I place it?";
  return text;
}

function orderSummary(order: Order): string {
  return `${itemsSummary(order.items)} from ${order.restaurant_name} · ${inr(order.total)} · order ${order.id}`;
}

function searchArgsFor(
  c: Parameters<typeof selectDishes>[0],
  profile: Profile,
  chosenRestaurantName?: string,
): SearchRestaurantsArgs {
  const args: SearchRestaurantsArgs = {
    city: profile.city,
    open_now: true,
    limit: 20,
    sort: "rating",
  };
  if (chosenRestaurantName) args.query = chosenRestaurantName;
  else if (c.dishTokens.length) args.query = c.dishTokens.join(" ");
  if (c.cuisine) args.cuisine = c.cuisine;
  if (c.maxEta !== undefined) args.max_eta_minutes = c.maxEta;
  if (c.maxTotal !== undefined) args.max_price = c.maxTotal;
  return args;
}

function cardForPick(selection: Extract<SelectionResult, { kind: "conflict" | "closed" | "no_fit" | "no_match" }>): ChatCard | null {
  if (!selection.picks.length) return null;
  const titles: Record<string, { title: string; subtitle: string }> = {
    conflict: { title: "Safe swaps", subtitle: "Checked against your profile — tap one and I'll run the final check." },
    closed: { title: "Open kitchens, safe picks", subtitle: "Closed kitchens can't take orders. These can." },
    no_fit: { title: "Closest safe options", subtitle: "These sit outside one of your limits. Tap one and I'll show the real total before anything is placed." },
    no_match: { title: "A few safe picks", subtitle: "Alternatives from open kitchens, checked against your profile." },
  };
  const copy = titles[selection.kind];
  return {
    type: "dish_cards",
    title: copy.title,
    subtitle: copy.subtitle,
    dish_ids: selection.picks.map((d) => d.id),
    interactive: true,
    action_label: "Add this",
  };
}

// ---------------------------------------------------------------------------
// One conversational turn
// ---------------------------------------------------------------------------

class Turn {
  private backend: Backend;
  private userId: string;
  private profile: Profile;
  private agent: AgentState;
  private input: TurnInput;
  private opts: TurnOptions;
  private msg: ChatMessage;
  private seq = 0;
  private calls = 0;
  private orderPlaced = false;

  constructor(
    backend: Backend,
    userId: string,
    profile: Profile,
    agent: AgentState,
    input: TurnInput,
    opts: TurnOptions,
  ) {
    this.backend = backend;
    this.userId = userId;
    this.profile = profile;
    this.agent = agent;
    this.input = input;
    this.opts = opts;
    this.msg = {
      id: makeId("msg"),
      role: "assistant",
      text: "",
      created_at: Date.now(),
      kind: "text",
      tool_runs: [],
      cards: [],
      streaming: true,
    };
  }

  get message(): ChatMessage {
    return this.msg;
  }

  get result(): TurnResult {
    return {
      assistant: this.msg,
      tool_calls: this.calls,
      order_placed: this.orderPlaced,
      has_pending: Boolean(this.agent.pending),
      input: this.input,
    };
  }

  // ----------------------------- plumbing --------------------------------

  private emit(event: EngineEvent): void {
    this.opts.emit?.(event);
  }

  private async pause(ms: number): Promise<void> {
    if (this.opts.pacing && this.opts.emit) await sleep(ms);
  }

  private async say(text: string): Promise<void> {
    if (!text) return;
    if (!this.opts.emit || !this.opts.pacing) {
      this.msg.text += text;
      this.opts.emit?.({ type: "text_delta", delta: text });
      return;
    }
    const chunks = text.match(/\S+\s*/g) ?? [text];
    for (const chunk of chunks) {
      this.msg.text += chunk;
      this.emit({ type: "text_delta", delta: chunk });
      await sleep(8 + (chunk.length % 5) * 2);
    }
  }

  private addCard(card: ChatCard): void {
    if (!this.msg.cards) this.msg.cards = [];
    this.msg.cards.push(card);
  }

  private addQuickReplies(replies: QuickReply[]): void {
    if (!replies.length) return;
    this.addCard({ type: "quick_replies", replies });
  }

  private addDishCards(
    dishes: Dish[],
    opts: { title?: string; subtitle?: string; interactive: boolean; action_label?: string },
  ): void {
    if (!dishes.length) return;
    this.addCard({
      type: "dish_cards",
      title: opts.title,
      subtitle: opts.subtitle,
      dish_ids: dishes.map((d) => d.id),
      interactive: opts.interactive,
      action_label: opts.action_label ?? "Add this",
    });
  }

  private removePending(): void {
    delete this.agent.pending;
  }

  private async callTool<T>(
    name: string,
    title: string,
    args: object,
    fn: () => T,
    summarize: (value: T) => string,
    trace?: (value: T) => unknown,
  ): Promise<ToolOutcome<T>> {
    this.seq += 1;
    this.calls += 1;
    const id = `tool_${this.seq}`;
    const startedAt = Date.now();
    const running: ToolRun = {
      id,
      name,
      title,
      args: args as Record<string, unknown>,
      summary: "Working…",
      status: "running",
      duration_ms: 0,
      started_at: startedAt,
    };
    if (!this.msg.tool_runs) this.msg.tool_runs = [];
    this.msg.tool_runs.push(running);
    this.opts.emit?.({ type: "tool_start", run: { ...running } });
    await this.pause(170);
    const started = Date.now();
    try {
      const value = fn();
      const done: ToolRun = {
        ...running,
        status: "done",
        summary: summarize(value),
        duration_ms: Math.max(0, Date.now() - started),
        result: trace ? trace(value) : undefined,
      };
      this.replaceRun(done);
      this.opts.emit?.({ type: "tool_result", run: done });
      return { ok: true, value };
    } catch (error) {
      const code = error instanceof CommerceError ? error.code : undefined;
      const message = fallbackError(error);
      const failed: ToolRun = {
        ...running,
        status: "error",
        summary: message,
        duration_ms: Math.max(0, Date.now() - started),
        result: code ? { error_code: code, message } : { message },
      };
      this.replaceRun(failed);
      this.opts.emit?.({ type: "tool_result", run: failed });
      return { ok: false, error: message, code };
    }
  }

  private replaceRun(run: ToolRun): void {
    if (!this.msg.tool_runs) this.msg.tool_runs = [];
    this.msg.tool_runs = this.msg.tool_runs.map((r) => (r.id === run.id ? run : r));
  }

  // ------------------------------ routing --------------------------------

  async run(): Promise<void> {
    try {
      if (this.input.type === "action") await this.handleAction(this.input.action);
      else await this.handleText(this.input.text);
    } catch (error) {
      await this.handleUnexpected(error);
    }
    this.msg.streaming = false;
  }

  private async handleUnexpected(error: unknown): Promise<void> {
    removeTrailingPending(this.agent);
    await this.say(
      `Something went sideways on my side just now: ${fallbackError(error)} I haven't placed any order. Want to try that again?`,
    );
  }

  private async handleText(text: string): Promise<void> {
    const cartView = this.backend.getCartView(this.userId);
    const parsed = parseText(text, this.profile, {
      hasPending: Boolean(this.agent.pending),
      cartEmpty: cartView.empty,
    });
    delete this.agent.clarify;
    switch (parsed.kind) {
      case "confirm":
        await this.handleConfirm();
        break;
      case "decline":
        await this.handleDecline();
        break;
      case "clear_cart":
        await this.handleClearCart();
        break;
      case "preview_cart":
        await this.handlePreviewCart();
        break;
      case "qty":
        await this.handleQty(parsed.quantity.mode, parsed.quantity.value);
        break;
      case "swap":
        await this.handleSwap(parsed.targetRef, parsed.desiredText);
        break;
      case "remove":
        await this.handleRemove(parsed.targetRef);
        break;
      case "track":
        await this.handleTrack(parsed.orderIdHint);
        break;
      case "cancel_order":
        await this.handleCancelOrder(parsed.orderIdHint);
        break;
      case "usual":
        await this.handleUsual(parsed.orderIdHint);
        break;
      case "new_order":
        await this.handleNewOrder(parsed.constraints);
        break;
      case "unknown":
        await this.handleUnknown();
        break;
    }
  }

  private async handleAction(action: AgentAction): Promise<void> {
    delete this.agent.clarify;
    switch (action.kind) {
      case "add_dish":
        await this.handleAddDishAction(action.dish_id, action.qty ?? 1);
        break;
      case "remove_dish":
        await this.handleRemoveDishAction(action.dish_id);
        break;
      case "set_qty":
        await this.handleSetQtyAction(action.dish_id, action.qty);
        break;
      case "new_cart":
        await this.handleNewCartAction(action.restaurant_id, action.items);
        break;
      case "preview_cart":
        await this.handlePreviewCart();
        break;
      case "confirm_preview":
        await this.handleConfirmAction(action.confirmation_id, action.stage);
        break;
      case "decline_preview":
        await this.handleDecline();
        break;
      case "clear_cart":
        await this.handleClearCart();
        break;
      case "cancel_order":
        await this.handleCancelOrder(action.order_id);
        break;
      case "track_order":
        await this.handleTrack(action.order_id);
        break;
      case "reorder":
        await this.handleReorderAction(action.order_id);
        break;
    }
  }

  private async handleUnknown(): Promise<void> {
    const starters = STARTER_REPLIES;
    await this.say(
      "Tell me what you're in the mood for and I'll take it from there. A craving, a cuisine, a budget, or even just “surprise me” is plenty to start.",
    );
    this.addQuickReplies(starters);
  }

  // ----------------------------- confirmation ----------------------------

  private async handleConfirm(): Promise<void> {
    const pending = this.agent.pending;
    if (!pending) {
      await this.say(
        "I don't have an order preview waiting for a yes yet. Tell me what you'd like, or ask me to review your cart and I'll run the final check first.",
      );
      return;
    }
    if (pending.stage === "confirm" && (pending.preview.large_order || pending.preview.over_budget)) {
      this.agent.pending = { ...pending, stage: "second" };
      const reason = pending.preview.large_order
        ? `above ${inr(LARGE_ORDER_THRESHOLD)}`
        : `${inr(pending.preview.total - pending.preview.budget)} over your ${inr(pending.preview.budget)} budget`;
      await this.say(
        `One more yes, since this order is ${reason}: ${inr(pending.preview.total)} for ${itemsSummary(pending.preview.items)} from ${pending.preview.restaurant.name}, ${etaCopy(pending.preview.eta_minutes)} ETA. Tap the button below (or type yes) and I'll place it right away.`,
      );
      this.addCard({ type: "preview", preview: pending.preview, stage: "second", large_order: pending.preview.large_order });
      return;
    }
    await this.placePending(pending);
  }

  private async placePending(pending: NonNullable<AgentState["pending"]>): Promise<void> {
    const outcome = await this.callTool(
      "place_order",
      "Placing your order",
      { confirmation_id: pending.confirmation_id },
      () => this.backend.placeOrder(this.userId, pending.confirmation_id),
      (order) => `Placed ${order.id} · ${inr(order.total)} · ETA ${etaCopy(order.eta_minutes)}`,
      (order) => ({ order_id: order.id, status: order.status, total: order.total, eta_minutes: order.eta_minutes }),
    );
    if (!outcome.ok) {
      this.removePending();
      const retryable = ["CART_CHANGED", "CONFIRMATION_EXPIRED", "CONFIRMATION_USED", "CONFIRMATION_NOT_FOUND"].includes(
        outcome.code ?? "",
      );
      if (retryable) {
        const cartView = this.backend.getCartView(this.userId);
        if (!cartView.empty) {
          await this.say("I haven't placed anything — that confirmation went stale. Here's a fresh final check.");
          await this.doPreview();
          return;
        }
      }
      await this.say(`${outcome.error} Nothing has been charged.`);
      return;
    }
    removeTrailingPending(this.agent);
    const order = outcome.value;
    this.agent.last_order_id = order.id;
    this.orderPlaced = true;
    await this.say(
      `Done — your order ${order.id} from ${order.restaurant_name} is in. ${orderSummary(order)}. It's pay on delivery, and I'll post every status update right here in this chat.`,
    );
    this.addCard({ type: "order", order_id: order.id });
  }

  private async handleConfirmAction(confirmationId: string, stage: "confirm" | "second"): Promise<void> {
    const pending = this.agent.pending;
    if (!pending) {
      await this.say("That preview is out of date and nothing is waiting for a yes. Ask me to review your cart and I'll run a fresh check.");
      return;
    }
    if (pending.confirmation_id !== confirmationId) {
      await this.say("A newer check has replaced that one, so I'll go by the latest preview below.");
      this.addCard({ type: "preview", preview: pending.preview, stage: pending.stage, large_order: pending.preview.large_order });
      return;
    }
    if (pending.stage !== stage) {
      await this.say(
        pending.stage === "second"
          ? "I've already moved to the final yes — use the confirmation below and I'll place it."
          : "Use the latest check below and I'll take it from there.",
      );
      this.addCard({ type: "preview", preview: pending.preview, stage: pending.stage, large_order: pending.preview.large_order });
      return;
    }
    await this.handleConfirm();
  }

  private async handleDecline(): Promise<void> {
    const hadPending = Boolean(this.agent.pending);
    this.removePending();
    delete this.agent.replace;
    await this.say(
      hadPending
        ? "No problem — nothing's been placed. Your cart is exactly as you left it. Just say the word when you want to go ahead."
        : "No problem — nothing's been placed. Your cart is untouched.",
    );
  }

  // ------------------------------ cart edits ------------------------------

  private async handleClearCart(): Promise<void> {
    this.backend.clearCart(this.userId);
    this.removePending();
    delete this.agent.replace;
    await this.say("All clear — your cart is empty again. Want to start with a craving?");
    this.addQuickReplies(STARTER_REPLIES);
  }

  private async handlePreviewCart(): Promise<void> {
    await this.doPreview();
  }

  private async doPreview(intro?: string): Promise<Preview | null> {
    const cartOutcome = await this.callTool(
      "view_cart",
      "Checking your cart",
      {},
      () => this.backend.getCartView(this.userId),
      (view) => (view.empty ? "Cart is empty" : `${view.itemCount} item${view.itemCount === 1 ? "" : "s"} · ${inr(view.total)}`),
      (view) => ({
        item_count: view.itemCount,
        restaurant_id: view.restaurant?.id ?? null,
        total: view.total,
        cart_version: view.cart.version,
      }),
    );
    if (!cartOutcome.ok) {
      await this.say(`${cartOutcome.error}`);
      return null;
    }
    const view = cartOutcome.value;
    this.msg.cards = (this.msg.cards ?? []).filter((card) => card.type !== "preview" || card.stage === "second");
    if (view.empty) {
      this.removePending();
      await this.say(
        "Your cart is empty right now, so there's nothing for me to check. Tell me what you're craving and I'll build it from there.",
      );
      this.addQuickReplies(STARTER_REPLIES);
      return null;
    }
    const previewOutcome = await this.callTool(
      "preview_order",
      "Running the final check",
      {},
      () => this.backend.previewOrder(this.userId),
      (preview) => `Confirmation ${preview.confirmation_id} · ${inr(preview.total)} · ${etaCopy(preview.eta_minutes)} ETA`,
      (preview) => ({
        confirmation_id: preview.confirmation_id,
        total: preview.total,
        eta_minutes: preview.eta_minutes,
        warnings: preview.warnings.map((w) => w.code),
      }),
    );
    if (!previewOutcome.ok) {
      this.removePending();
      await this.say(`I couldn't get this cart to a final check: ${previewOutcome.error} Nothing has been placed.`);
      return null;
    }
    const preview = previewOutcome.value;
    this.agent.pending = {
      confirmation_id: preview.confirmation_id,
      cart_version: this.backend.getCart(this.userId).version,
      total: preview.total,
      stage: "confirm",
      preview,
      created_at: Date.now(),
    };
    delete this.agent.clarify;
    delete this.agent.replace;
    await this.say(`${intro ? `${intro.trim()} ` : ""}${previewPrompt(preview)}`);
    this.addCard({ type: "preview", preview, stage: "confirm", large_order: preview.large_order });
    return preview;
  }

  private async handleQty(mode: "set" | "increment" | "decrement", value: number): Promise<void> {
    const view = this.backend.getCartView(this.userId);
    if (view.empty || !view.items.length) {
      await this.say(
        "Two of what, exactly? Your cart is empty at the moment, so I don't want to guess. Tell me the dish and I'll sort the quantity.",
      );
      this.addQuickReplies(STARTER_REPLIES);
      return;
    }
    const nextFor = (current: number): number => {
      if (mode === "set") return value;
      if (mode === "increment") return current + value;
      return current - value;
    };
    if (view.items.length > 1) {
      await this.say("Which dish should I change? Tap one and I'll update just that line.");
      this.addQuickReplies(
        view.items.map((item) => ({
          label: `${baseDishName(item.dish.name)} → ${Math.max(0, nextFor(item.qty))}`,
          action: { kind: "set_qty", dish_id: item.dish.id, qty: Math.max(0, nextFor(item.qty)) },
        })),
      );
      return;
    }
    const item = view.items[0];
    const nextQty = nextFor(item.qty);
    if (nextQty > MAX_QTY) {
      await this.say(`I can go up to ${MAX_QTY} of one dish in a single order. ${nextQty} would be a bespoke bulk order — shall I keep it at ${MAX_QTY} instead?`);
      return;
    }
    const previousPending = Boolean(this.agent.pending);
    this.removePending();
    const nextSafeQty = Math.max(0, nextQty);
    const outcome = await this.callTool(
      "add_to_cart",
      nextSafeQty === 0 ? "Removing that dish" : "Updating the quantity",
      { dish_id: item.dish.id, quantity: nextSafeQty, mode: nextSafeQty === 0 ? "remove" : "set" },
      () => this.backend.addToCart(this.userId, item.dish.id, nextSafeQty, { mode: nextSafeQty === 0 ? "remove" : "set" }),
      (result) => result.message,
      (result) => ({ dish_id: result.dish_id, quantity_in_cart: result.quantity_in_cart, cart_version: result.cart.cart.version }),
    );
    if (!outcome.ok) {
      await this.say(`${outcome.error} Your cart is unchanged.`);
      if (previousPending) this.removePending();
      return;
    }
    const after = this.backend.getCartView(this.userId);
    if (after.empty) {
      this.removePending();
      await this.say(`Done — ${baseDishName(item.dish.name)} is out of your cart, so your cart is empty now.`);
      return;
    }
    await this.doPreview(
      `Done — ${after.items.map((i) => `${i.qty} × ${baseDishName(i.dish.name)}`).join(" and ")} from ${after.restaurant?.name ?? "your kitchen"}.`,
    );
  }

  private async handleRemoveDishAction(dishId: string): Promise<void> {
    const item = this.backend.getCartView(this.userId).items.find((i) => i.dish.id === dishId);
    if (!item) {
      await this.say("That dish isn't in your cart any more.");
      return;
    }
    await this.removeCartItemAndPreview(item.dish.id);
  }

  private async handleSetQtyAction(dishId: string, qty: number): Promise<void> {
    const view = this.backend.getCartView(this.userId);
    const item = view.items.find((i) => i.dish.id === dishId);
    if (!item) {
      await this.say("That dish isn't in your cart any more.");
      return;
    }
    const nextQty = Math.max(0, Math.min(MAX_QTY, qty));
    this.removePending();
    const outcome = await this.callTool(
      "add_to_cart",
      nextQty === 0 ? "Removing that dish" : "Updating the quantity",
      { dish_id: dishId, quantity: nextQty, mode: nextQty === 0 ? "remove" : "set" },
      () => this.backend.addToCart(this.userId, dishId, nextQty, { mode: nextQty === 0 ? "remove" : "set" }),
      (result) => result.message,
      (result) => ({ dish_id: result.dish_id, quantity_in_cart: result.quantity_in_cart, cart_version: result.cart.cart.version }),
    );
    if (!outcome.ok) {
      await this.say(`${outcome.error} Your cart is unchanged.`);
      return;
    }
    const after = this.backend.getCartView(this.userId);
    if (after.empty) {
      this.removePending();
      await this.say(`Done — ${baseDishName(item.dish.name)} is out of your cart, so your cart is empty now.`);
      return;
    }
    await this.doPreview(`Done — ${after.items.map((i) => `${i.qty} × ${baseDishName(i.dish.name)}`).join(" and ")} from ${after.restaurant?.name ?? "your kitchen"}.`);
  }

  private async removeCartItemAndPreview(dishId: string): Promise<void> {
    const item = this.backend.getCartView(this.userId).items.find((i) => i.dish.id === dishId);
    if (!item) {
      await this.say("I don't see that dish in your cart.");
      return;
    }
    this.removePending();
    const outcome = await this.callTool(
      "add_to_cart",
      "Removing that dish",
      { dish_id: dishId, quantity: 0, mode: "remove" },
      () => this.backend.addToCart(this.userId, dishId, 0, { mode: "remove" }),
      (result) => result.message,
      (result) => ({ dish_id: result.dish_id, quantity_in_cart: 0, cart_version: result.cart.cart.version }),
    );
    if (!outcome.ok) {
      await this.say(`${outcome.error} Your cart is unchanged.`);
      return;
    }
    const after = this.backend.getCartView(this.userId);
    if (after.empty) {
      await this.say(`Done — ${baseDishName(item.dish.name)} is out of your cart, so your cart is empty now.`);
      return;
    }
    await this.doPreview(`Done — I've taken ${baseDishName(item.dish.name)} out of your cart.`);
  }

  private meaningfulRefTokens(ref: string): string[] {
    const skip = new Set(["one", "ones", "item", "items", "dish", "dishes", "the", "my", "that", "this", "it", "please", "with", "something", "for", "to", "on", "in", "of", "and", "from", "please"]);
    return tokenizeSentence(ref)
      .map(stemToken)
      .filter((t) => t.length > 1 && !skip.has(t));
  }

  private matchCartItems(ref: string, view: CartView): CartView["items"] {
    const tokens = this.meaningfulRefTokens(ref);
    if (!tokens.length) return view.items.length === 1 ? view.items : [];
    return view.items.filter((item) => {
      const nameTokens = tokenizeSentence(baseDishName(item.dish.name)).map(stemToken);
      const hay = nameTokens.join(" ");
      return tokens.every((t) => hay.includes(t));
    });
  }

  private async handleRemove(ref: string): Promise<void> {
    const view = this.backend.getCartView(this.userId);
    if (view.empty) {
      await this.say("Your cart is empty, so there's nothing to remove. Tell me what you're craving and I'll build something.");
      return;
    }
    const matches = this.matchCartItems(ref, view);
    if (matches.length === 0) {
      await this.say(
        view.items.length === 1
          ? `I don't see “${ref}” in your cart — it currently has ${baseDishName(view.items[0].dish.name)}.`
          : `I couldn't tell which dish you mean by “${ref}”. Your cart has: ${view.items.map((i) => baseDishName(i.dish.name)).join(", ")}.`,
      );
      return;
    }
    if (matches.length > 1) {
      await this.say("Which one should I remove?");
      this.addQuickReplies(
        matches.map((item) => ({
          label: baseDishName(item.dish.name),
          action: { kind: "remove_dish", dish_id: item.dish.id },
        })),
      );
      return;
    }
    await this.removeCartItemAndPreview(matches[0].dish.id);
  }

  private async handleSwap(targetRef: string, desiredRaw: string): Promise<void> {
    const view = this.backend.getCartView(this.userId);
    if (view.empty || !view.restaurant) {
      await this.say("There's nothing in your cart to swap yet. Tell me what you'd like first and I'll build it.");
      return;
    }
    if (view.items.length > 1 && !this.meaningfulRefTokens(targetRef).length) {
      await this.say("Which dish would you like me to swap?");
      return;
    }
    const matches = this.matchCartItems(targetRef, view);
    if (matches.length === 0) {
      await this.say(`I couldn't find “${targetRef}” in your cart. It currently has: ${view.items.map((i) => baseDishName(i.dish.name)).join(", ")}.`);
      return;
    }
    if (matches.length > 1) {
      await this.say("I can swap one dish at a time — which one do you mean?");
      this.addQuickReplies(
        matches.map((item) => ({
          label: baseDishName(item.dish.name),
          value: `swap the ${baseDishName(item.dish.name)} for ${desiredRaw}`,
        })),
      );
      return;
    }
    const target = matches[0];
    const desired = normaliseText(desiredRaw);
    const d = parseOrderConstraints(desiredRaw, desired, this.profile);
    d.qty = target.qty;
    d.restaurantId = view.restaurant.id;
    d.restaurantQuery = undefined;
    d.restaurantCity = undefined;
    d.restaurantElsewhere = false;
    d.ambiguous = false;
    d.diet = this.profile.diet;
    d.avoidAllergens = [...new Set([...this.profile.allergens, ...d.extraAllergens])];
    const lessSpicy = /\b(?:less spicy|milder|less spicy than that|kam teekha|kam tikha)\b/i.test(desired);
    const moreSpicy = /\b(?:more spicy|spicier|extra spicy|zyada teekha)\b/i.test(desired);
    const cheaper = /\b(?:cheaper|less expensive|sasta|sasti|under a lower price)\b/i.test(desired);
    if (lessSpicy) d.maxSpice = Math.min(d.maxSpice ?? 6, target.dish.spice_level - 1);
    if (moreSpicy) d.minSpice = Math.max(d.minSpice ?? 1, target.dish.spice_level + 1);
    d.category = d.category ?? undefined;
    void d.hasConstraints;

    const selection = selectDishes(d, this.profile, {
      excludeDishId: target.dish.id,
      extraFilter: cheaper ? (cand) => cand.dish.price < target.dish.price : undefined,
    });
    if (selection.kind === "clarify") {
      await this.say(selection.question);
      this.addQuickReplies(selection.replies);
      return;
    }
    if (selection.kind !== "pick") {
      const picks = selection.picks.filter((dish) => dish.id !== target.dish.id);
      await this.say(selection.message);
      if (picks.length) {
        this.addDishCards(picks, {
          title: "Safe swaps",
          subtitle: "Tap one and I'll swap it in for you, then re-check the total.",
          interactive: true,
          action_label: "Swap this in",
        });
      }
      return;
    }
    const cand = selection.cand;
    const currentRestaurant = view.restaurant;
    if (cand.restaurant.id !== currentRestaurant.id) {
      await this.say("I can only swap within the same kitchen for one cart. Ask me to start a fresh cart if you'd like to try somewhere else.");
      return;
    }
    const why = lessSpicy
      ? `gentler at spice level ${cand.dish.spice_level} instead of ${target.dish.spice_level}`
      : moreSpicy
        ? `a hotter spice level ${cand.dish.spice_level} instead of ${target.dish.spice_level}`
        : cheaper
          ? `${inr(cand.dish.price)} instead of ${inr(target.dish.price)}`
          : "the closest fit on this menu";
    const swapMenu = await this.callTool(
      "get_menu",
      `Re-reading ${currentRestaurant.name}'s menu`,
      { restaurant_id: currentRestaurant.id },
      () => this.backend.getMenu(this.userId, currentRestaurant.id),
      (menu) => `${menu.dishes.length} dishes · ${menu.orderable ? "open" : "closed"}`,
      (menu) => ({ restaurant_id: menu.restaurant.id, dishes_returned: menu.dishes.length, orderable: menu.orderable }),
    );
    if (!swapMenu.ok) {
      await this.say(`${swapMenu.error}`);
      return;
    }
    if (!swapMenu.value.orderable) {
      await this.say(`I can't swap anything in from a closed kitchen. ${swapMenu.value.blocked_reason ?? ""}`.trim());
      return;
    }
    const addNew = await this.callTool(
      "add_to_cart",
      "Swapping the dish",
      { dish_id: cand.dish.id, quantity: target.qty, mode: "add" },
      () => this.backend.addToCart(this.userId, cand.dish.id, target.qty, { mode: "add" }),
      (result) => result.message,
      (result) => ({ dish_id: result.dish_id, quantity_in_cart: result.quantity_in_cart }),
    );
    if (!addNew.ok) {
      await this.say(`${addNew.error} I've left your cart as it was.`);
      return;
    }
    const removeOld = await this.callTool(
      "add_to_cart",
      "Taking the old dish out",
      { dish_id: target.dish.id, quantity: 0, mode: "remove" },
      () => this.backend.addToCart(this.userId, target.dish.id, 0, { mode: "remove" }),
      (result) => result.message,
      (result) => ({ dish_id: result.dish_id, quantity_in_cart: 0 }),
    );
    if (!removeOld.ok) {
      await this.say(`${removeOld.error} I've left the swap half-done in your cart; ask me to remove one of them and I'll tidy it up.`);
      return;
    }
    const substitutedNote = selection.substituted
      ? ` An exact ${cand.dish.name} wasn't available at this kitchen, so this is the closest safe match.`
      : "";
    await this.doPreview(
      `Swapped ${baseDishName(target.dish.name)} for ${target.qty > 1 ? `${target.qty} × ` : ""}${baseDishName(cand.dish.name)} — ${why}.${substitutedNote}`,
    );
  }

  // --------------------------- adding / replacing -------------------------

  private async askReplace(
    targetRestaurantName: string,
    targetRestaurantId: string,
    items: Array<{ dish_id: string; qty: number }>,
    previewDishIds: string[],
    cuisine?: string,
  ): Promise<void> {
    const view = this.backend.getCartView(this.userId);
    if (view.empty || !view.restaurant) return;
    await this.callTool(
      "view_cart",
      "Checking your current cart",
      {},
      () => this.backend.getCartView(this.userId),
      (v) => `${v.itemCount} item${v.itemCount === 1 ? "" : "s"} from ${v.restaurant?.name ?? "a kitchen"} · ${inr(v.total)}`,
      (v) => ({ restaurant_id: v.restaurant?.id ?? null, item_count: v.itemCount, total: v.total }),
    );
    const incoming =
      items.length === 1
        ? `${items[0].qty > 1 ? `${items[0].qty} × ` : ""}${baseDishName(getDish(items[0].dish_id)?.name ?? "dish")}`
        : `${items.length} dishes`;
    const label = `Start a fresh cart with ${targetRestaurantName}`;
    this.agent.replace = {
      restaurant_id: targetRestaurantId,
      items,
      label,
      dish_ids: previewDishIds,
      cuisine,
    };
    await this.say(
      `Your cart currently has ${itemsSummary(view.items.map((i) => ({ name: baseDishName(i.dish.name), qty: i.qty })))} from ${view.restaurant.name}. Twiggy carts hold one kitchen at a time — shall I start a fresh cart for ${incoming} from ${targetRestaurantName}?`,
    );
    this.addQuickReplies([
      {
        label,
        action: { kind: "new_cart", restaurant_id: targetRestaurantId, items, cuisine },
      },
      { label: "Keep my current cart", action: { kind: "decline_preview" } },
    ]);
  }

  private async handleAddDishAction(dishId: string, qty: number): Promise<void> {
    const dish = getDish(dishId);
    if (!dish) {
      await this.say("I can't find that dish on Twiggy's menus any more.");
      return;
    }
    const restaurant = getRestaurant(dish.restaurant_id);
    if (!restaurant) {
      await this.say("That kitchen isn't on Twiggy right now.");
      return;
    }
    const view = this.backend.getCartView(this.userId);
    if (!view.empty && view.restaurant && view.restaurant.id !== restaurant.id) {
      const safeQty = Math.max(1, Math.min(MAX_QTY, qty));
      await this.askReplace(restaurant.name, restaurant.id, [{ dish_id: dish.id, qty: safeQty }], [dish.id]);
      return;
    }
    const safeQty = Math.max(1, Math.min(MAX_QTY, qty));
    const outcome = await this.callTool(
      "add_to_cart",
      "Adding to your cart",
      { dish_id: dish.id, quantity: safeQty, mode: "add" },
      () => this.backend.addToCart(this.userId, dish.id, safeQty, { mode: "add" }),
      (result) => result.message,
      (result) => ({ dish_id: result.dish_id, quantity_in_cart: result.quantity_in_cart, cart_version: result.cart.cart.version }),
    );
    if (!outcome.ok) {
      await this.say(`I couldn't add that: ${outcome.error}`);
      return;
    }
    await this.doPreview(
      `Added ${safeQty > 1 ? `${safeQty} × ` : ""}${baseDishName(dish.name)} from ${restaurant.name}.`,
    );
  }

  private async handleNewCartAction(
    restaurantId: string,
    items: Array<{ dish_id: string; qty: number }>,
  ): Promise<void> {
    const restaurant = getRestaurant(restaurantId);
    if (!restaurant) {
      await this.say("That kitchen isn't on Twiggy right now.");
      return;
    }
    if (!items.length) {
      await this.say("That fresh cart was empty, so I haven't changed anything.");
      return;
    }
    this.removePending();
    this.backend.clearCart(this.userId);
    const addOutcomes: Array<{ dishName: string; qty: number }> = [];
    for (const item of items) {
      const dish = getDish(item.dish_id);
      if (!dish) continue;
      const qty = Math.max(1, Math.min(MAX_QTY, item.qty));
      const outcome = await this.callTool(
        "add_to_cart",
        "Starting your fresh cart",
        { dish_id: dish.id, quantity: qty, mode: "add" },
        () => this.backend.addToCart(this.userId, dish.id, qty, { mode: "add" }),
        (result) => result.message,
        (result) => ({ dish_id: result.dish_id, quantity_in_cart: result.quantity_in_cart }),
      );
      if (!outcome.ok) {
        await this.say(`I couldn't add ${baseDishName(dish.name)}: ${outcome.error}`);
        return;
      }
      addOutcomes.push({ dishName: baseDishName(dish.name), qty });
    }
    delete this.agent.replace;
    if (!addOutcomes.length) {
      await this.say("I couldn't rebuild that cart. Nothing has been placed.");
      return;
    }
    await this.doPreview(
      `Fresh cart started: ${addOutcomes.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.dishName}`).join(", ")} from ${restaurant.name}.`,
    );
  }

  // ------------------------------ new orders -----------------------------

  private async handleNewOrder(c: Parameters<typeof selectDishes>[0]): Promise<void> {
    delete this.agent.clarify;

    // A named kitchen we couldn't resolve inside the delivery city.
    if (c.restaurantQuery && !c.restaurantId) {
      const query = c.restaurantQuery;
      const args: SearchRestaurantsArgs = { city: this.profile.city, query, open_now: false, limit: 5 };
      await this.callTool(
        "search_restaurants",
        `Looking for ${prettyQuery(query)}`,
        args,
        () => this.backend.searchRestaurants(this.userId, args),
        (out) => `${out.count} kitchen${out.count === 1 ? "" : "s"} found`,
        (out) => ({ count: out.count, ids: out.restaurants.map((r) => r.id) }),
      );
      const pretty = prettyQuery(query);
      if (c.restaurantElsewhere || c.restaurantCity) {
        await this.say(
          `${pretty} is in ${c.restaurantCity ?? "another city"}. I can only order from kitchens that serve ${this.profile.city}, so I haven't added anything to your cart.`,
        );
      } else {
        await this.say(
          `I couldn't find ${pretty} among Twiggy's kitchens in ${this.profile.city}, so I haven't added anything to your cart. I won't guess at a substitute without your say-so.`,
        );
      }
      this.addQuickReplies([{ label: "Surprise me instead", value: "Surprise me with dinner" }]);
      return;
    }

    // A named kitchen that exists locally but is closed right now.
    if (c.restaurantId) {
      const restaurant = getRestaurant(c.restaurantId);
      if (restaurant && !restaurant.is_open) {
        await this.callTool(
          "get_menu",
          `Checking ${restaurant.name}`,
          { restaurant_id: restaurant.id },
          () => this.backend.getMenu(this.userId, restaurant.id),
          (menu) => `${menu.dishes.length} dishes · closed until ${restaurant.open_hours.split("-")[0]}`,
          (menu) => ({ restaurant_id: menu.restaurant.id, orderable: menu.orderable, blocked_reason: menu.blocked_reason }),
        );
        await this.say(
          `${restaurant.name} is closed right now (hours ${restaurant.open_hours}), so I can't add anything from that kitchen. Nothing has been added to your cart.`,
        );
        this.addQuickReplies(STARTER_REPLIES);
        return;
      }
    }

    const selection = selectDishes(c, this.profile);
    if (selection.kind === "clarify") {
      this.agent.clarify = { question: selection.question, created_at: Date.now() };
      await this.say(selection.question);
      this.addQuickReplies(selection.replies);
      return;
    }
    if (selection.kind !== "pick") {
      await this.say(selection.message);
      const card = cardForPick(selection);
      if (card) this.addCard(card);
      return;
    }

    const cand = selection.cand;
    const cartView = this.backend.getCartView(this.userId);
    if (!cartView.empty && cartView.restaurant && cartView.restaurant.id !== cand.restaurant.id) {
      await this.askReplace(
        cand.restaurant.name,
        cand.restaurant.id,
        [{ dish_id: cand.dish.id, qty: c.qty }],
        [cand.dish.id],
        c.cuisine,
      );
      return;
    }

    if (c.showOnly) {
      const searchArgs = searchArgsFor(c, this.profile, selection.substituted ? cand.restaurant.name : undefined);
      await this.callTool(
        "search_restaurants",
        "Searching open kitchens",
        searchArgs,
        () => this.backend.searchRestaurants(this.userId, searchArgs),
        (out) => `${out.returned} kitchen${out.returned === 1 ? "" : "s"} in ${out.city}`,
        (out) => ({ count: out.count, ids: out.restaurants.map((r) => r.id) }),
      );
      const top = selection.top.length ? selection.top : [cand];
      await this.say(
        selection.substituted
          ? `An exact ${c.dishTokens.join(" ")} isn't on an open menu tonight, so here are the closest safe matches I found. Tap Add on one and I'll check its total before anything is ordered.`
          : `Here are the ${top.length > 1 ? "best fits" : "best fit"} I found in ${this.profile.city}, already checked against your profile. I haven't added anything yet — tap Add on one and I'll run the final check.`,
      );
      this.addDishCards(
        top.map((t) => t.dish),
        {
          title: selection.substituted ? "Closest safe matches" : "Safe picks",
          subtitle: "Prices are per dish. Final totals include delivery, taxes and fees.",
          interactive: true,
          action_label: "Add this",
        },
      );
      return;
    }

    const searchArgs = searchArgsFor(c, this.profile, selection.substituted ? cand.restaurant.name : undefined);
    const searchOutcome = await this.callTool(
      "search_restaurants",
      "Searching open kitchens",
      searchArgs,
      () => this.backend.searchRestaurants(this.userId, searchArgs),
      (out) => `${out.returned} kitchen${out.returned === 1 ? "" : "s"} in ${out.city}`,
      (out) => ({ count: out.count, ids: out.restaurants.map((r) => r.id) }),
    );
    if (!searchOutcome.ok) {
      await this.say(`I couldn't search the kitchens just now: ${searchOutcome.error}`);
      return;
    }
    const menuOutcome = await this.callTool(
      "get_menu",
      `Reading the menu at ${cand.restaurant.name}`,
      { restaurant_id: cand.restaurant.id },
      () => this.backend.getMenu(this.userId, cand.restaurant.id),
      (menu) => `${menu.dishes.length} dishes · ${menu.orderable ? "open" : "closed"} · ${menu.restaurant.cuisine}`,
      (menu) => ({
        restaurant_id: menu.restaurant.id,
        dishes_returned: menu.dishes.length,
        allowed: menu.dishes.filter((d) => d.allowed).length,
        orderable: menu.orderable,
      }),
    );
    if (!menuOutcome.ok) {
      await this.say(`I couldn't read that menu: ${menuOutcome.error}`);
      return;
    }
    if (!menuOutcome.value.orderable) {
      await this.say(menuOutcome.value.blocked_reason ?? "That kitchen can't take orders right now.");
      return;
    }
    const addOutcome = await this.callTool(
      "add_to_cart",
      "Adding to your cart",
      { dish_id: cand.dish.id, quantity: c.qty, mode: "add" },
      () => this.backend.addToCart(this.userId, cand.dish.id, c.qty, { mode: "add" }),
      (result) => result.message,
      (result) => ({ dish_id: result.dish_id, quantity_in_cart: result.quantity_in_cart, cart_version: result.cart.cart.version }),
    );
    if (!addOutcome.ok) {
      await this.say(`I couldn't add that: ${addOutcome.error} Nothing has been placed.`);
      return;
    }
    const name = baseDishName(cand.dish.name);
    const qtyText = c.qty > 1 ? `${c.qty} × ` : "";
    let intro: string;
    if (selection.substituted) {
      intro = `I couldn't find an exact ${c.dishTokens.join(" ")} on an open menu I can order from tonight, so I've gone with the closest safe match: ${qtyText}${name} from ${cand.restaurant.name}.`;
    } else if (c.recommend) {
      intro = `I didn't take any claim from ${cand.restaurant.name}'s blurb at face value — I went by the menu and your profile. Added ${qtyText}${name}, one of the safest bets there.`;
    } else {
      intro = `Added ${qtyText}${name} from ${cand.restaurant.name}.`;
    }
    await this.doPreview(intro);
  }

  // ------------------------- usual / reorder flows ------------------------

  private resolveOrder(orderId?: string): Order {
    const orders = this.backend.getOrders(this.userId);
    if (orderId) {
      const found = orders.find((o) => o.id.toLowerCase() === orderId.toLowerCase());
      if (!found) throw new CommerceError("ORDER_NOT_FOUND", "I couldn't find that order in your account.");
      return found;
    }
    if (this.agent.last_order_id) {
      const last = orders.find((o) => o.id === this.agent.last_order_id);
      if (last) return last;
    }
    if (!orders.length) throw new CommerceError("ORDER_NOT_FOUND", "You haven't placed an order yet.");
    return orders[0];
  }

  private async handleTrack(orderId?: string): Promise<void> {
    let targetId: string | undefined = orderId;
    if (!targetId) {
      try {
        targetId = this.resolveOrder().id;
      } catch (error) {
        await this.say(fallbackError(error));
        return;
      }
    }
    const outcome = await this.callTool(
      "track_order",
      "Tracking your order",
      { order_id: targetId },
      () => {
        const order = this.resolveOrder(targetId);
        return order;
      },
      (order) => `${order.status} · ${STATUS_COPY[order.status]}`,
      (order) => ({
        order_id: order.id,
        status: order.status,
        status_history: order.status_history.map((h) => ({ status: h.status, at: h.at })),
        eta_minutes: order.eta_minutes,
      }),
    );
    if (!outcome.ok) {
      await this.say(outcome.error);
      return;
    }
    const order = outcome.value;
    this.agent.last_order_id = order.id;
    if (order.status === "CANCELLED") {
      await this.say(`${order.id} from ${order.restaurant_name} was cancelled, so there's nothing on its way. Nothing was charged online.`);
      this.addCard({ type: "order", order_id: order.id });
      return;
    }
    const etaLine =
      order.status === "DELIVERED"
        ? `Delivered — order total ${inr(order.total)}.`
        : `ETA about ${etaCopy(order.eta_minutes)}, expected around ${clock(order.deliver_by)}.`;
    await this.say(
      `${order.id} · ${order.restaurant_name}. ${STATUS_COPY[order.status]} ${etaLine} ${orderSummary(order)}. The live tracker is below.`,
    );
    this.addCard({ type: "order", order_id: order.id });
  }

  private async handleCancelOrder(orderId?: string): Promise<void> {
    let targetId = orderId;
    if (!targetId) {
      try {
        targetId = this.resolveOrder().id;
      } catch {
        targetId = undefined;
      }
    }
    const outcome = await this.callTool(
      "cancel_order",
      "Cancelling your order",
      { order_id: targetId ?? "latest" },
      () => this.backend.cancelOrder(this.userId, targetId),
      (result) => `${result.order.id} cancelled`,
      (result) => ({
        order_id: result.order.id,
        status: result.order.status,
        cancelled_at: result.order.cancelled_at,
      }),
    );
    if (!outcome.ok) {
      await this.say(`${outcome.error} Nothing has changed.`);
      return;
    }
    const { order, refund_note } = outcome.value;
    this.agent.last_order_id = order.id;
    await this.say(
      `Done — ${order.id} from ${order.restaurant_name} is cancelled. ${refund_note.replace("this was a pay-on-delivery order", "this was a pay-on-delivery order")}`,
    );
    this.addCard({ type: "order", order_id: order.id });
  }

  private async handleUsual(orderIdHint?: string): Promise<void> {
    let order: Order;
    try {
      order = this.resolveOrder(orderIdHint);
    } catch (error) {
      await this.say(
        `${fallbackError(error)} Your usual will show up here once you've ordered once — for now, tell me a craving and I'll build it.`,
      );
      this.addQuickReplies(STARTER_REPLIES);
      return;
    }
    const view = this.backend.getCartView(this.userId);
    if (!view.empty) {
      await this.callTool(
        "view_cart",
        "Checking your current cart",
        {},
        () => this.backend.getCartView(this.userId),
        (v) => `${v.itemCount} item${v.itemCount === 1 ? "" : "s"} from ${v.restaurant?.name ?? "a kitchen"}`,
        (v) => ({ restaurant_id: v.restaurant?.id ?? null, item_count: v.itemCount }),
      );
      await this.say(
        `Your cart currently has ${itemsSummary(view.items.map((i) => ({ name: baseDishName(i.dish.name), qty: i.qty })))} from ${view.restaurant?.name ?? "another kitchen"}. Shall I replace it with your usual — ${order.items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.name}`).join(", ")} from ${order.restaurant_name}?`,
      );
      this.addQuickReplies([
        { label: `Start a fresh cart with my usual`, action: { kind: "reorder", order_id: order.id } },
        { label: "Keep my current cart", action: { kind: "decline_preview" } },
      ]);
      return;
    }
    await this.reorderOrder(order);
  }

  private async handleReorderAction(orderId: string): Promise<void> {
    let order: Order;
    try {
      order = this.resolveOrder(orderId);
    } catch (error) {
      await this.say(fallbackError(error));
      return;
    }
    await this.reorderOrder(order);
  }

  private async reorderOrder(order: Order): Promise<void> {
    const restaurant = getRestaurant(order.restaurant_id);
    if (!restaurant) {
      await this.say("That kitchen isn't on Twiggy right now, so I can't rebuild your usual. Nothing has been added.");
      return;
    }
    if (this.backend.getCartView(this.userId).items.length) {
      await this.say("Your cart isn't empty, so I'll need a fresh start before I rebuild your usual. Ask me to clear it first, or choose another craving.");
      return;
    }
    this.removePending();
    delete this.agent.replace;
    if (!restaurant.is_open) {
      await this.callTool(
        "get_menu",
        `Checking ${restaurant.name}`,
        { restaurant_id: restaurant.id },
        () => this.backend.getMenu(this.userId, restaurant.id),
        (menu) => `${menu.dishes.length} dishes · closed`,
        (menu) => ({ restaurant_id: menu.restaurant.id, orderable: menu.orderable }),
      );
      await this.say(`${restaurant.name} is closed right now (hours ${restaurant.open_hours}), so I can't rebuild your usual from there. Nothing has been added.`);
      return;
    }
    for (const item of order.items) {
      const dish = getDish(item.dish_id);
      if (!dish) continue;
      const outcome = await this.callTool(
        "add_to_cart",
        "Rebuilding your usual",
        { dish_id: item.dish_id, quantity: item.qty, mode: "add" },
        () => this.backend.addToCart(this.userId, dish.id, item.qty, { mode: "add" }),
        (result) => result.message,
        (result) => ({ dish_id: result.dish_id, quantity_in_cart: result.quantity_in_cart }),
      );
      if (!outcome.ok) {
        this.backend.clearCart(this.userId);
        await this.say(`I couldn't rebuild your usual: ${outcome.error} I've emptied the partial cart and nothing has been placed.`);
        return;
      }
    }
    await this.doPreview(`Your usual from ${restaurant.name} is back in your cart.`);
  }
}

function removeTrailingPending(agent: AgentState): void {
  delete agent.pending;
}

// ---------------------------------------------------------------------------
// Runtime entry point
// ---------------------------------------------------------------------------

export async function runTurn(
  backend: Backend,
  userId: string,
  input: TurnInput,
  opts: TurnOptions = {},
): Promise<TurnResult> {
  const profile = backend.profile(userId);
  const agent = backend.getAgent(userId);
  const now = Date.now();
  if (agent.pending) {
    const view = backend.getCartView(userId);
    if (agent.pending.cart_version !== view.cart.version || agent.pending.preview.expires_at <= now) {
      delete agent.pending;
    }
  }
  const label = input.type === "text" ? input.text.trim() : input.label.trim();
  const userMessage: ChatMessage = {
    id: makeId("usr"),
    role: "user",
    text: label || "…",
    created_at: now,
    kind: "text",
  };
  backend.appendMessage(userId, userMessage);
  opts.emit?.({ type: "user_appended", message: userMessage });

  const turn = new Turn(backend, userId, profile, agent, input, opts);
  opts.emit?.({ type: "assistant_start", message: turn.message });
  await turn.run();
  const assistant = turn.message;
  backend.appendMessage(userId, assistant);
  backend.saveAgent(userId, agent);
  const result = turn.result;
  opts.emit?.({ type: "assistant_done", message: assistant, agent, result });
  return result;
}

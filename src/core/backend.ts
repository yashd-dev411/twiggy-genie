import {
  ALLERGENS,
  ALLERGEN_LABEL,
  CITIES,
  CITY_ADDRESS,
  CONFIRMATION_TTL_MS,
  DEFAULT_BUDGET,
  LARGE_ORDER_THRESHOLD,
  MAX_QTY,
  RESTAURANTS,
  baseDishName,
  categoryForDish,
  dishEtaMinutes,
  dishIssues,
  getDish,
  getRestaurant,
  haversineKm,
  inr,
  menuFor,
  priceLines,
  restaurantEtaMinutes,
  sanitizeDescription,
  totalForLine,
  travelMinutes,
} from "./catalog";
import type {
  Address,
  AgentState,
  Allergen,
  Cart,
  CartView,
  ChatMessage,
  City,
  Confirmation,
  Diet,
  Dish,
  GroupCart,
  GroupItem,
  Order,
  OrderStatus,
  PersistedData,
  Preview,
  PreviewWarning,
  Profile,
  UserRecord,
} from "./types";
import { CommerceError } from "./types";

// ---------------------------------------------------------------------------
// Small local helpers
// ---------------------------------------------------------------------------

function nowMs(): number {
  return Date.now();
}

function randomToken(length = 8): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < length; i += 1) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}

function emptyCart(): Cart {
  return { restaurantId: null, items: [], version: 0, updatedAt: 0 };
}

export function createEmptyData(): PersistedData {
  return {
    version: 1,
    users: {},
    activeUserId: null,
    carts: {},
    orders: {},
    chats: {},
    agents: {},
    confirmations: {},
    groups: {},
  };
}

export function normaliseLoadedData(input: Partial<PersistedData> | null | undefined): PersistedData {
  const base = createEmptyData();
  if (!input || typeof input !== "object") return base;
  return {
    version: typeof input.version === "number" ? input.version : 1,
    users: input.users && typeof input.users === "object" ? input.users : {},
    activeUserId: typeof input.activeUserId === "string" ? input.activeUserId : null,
    carts: input.carts && typeof input.carts === "object" ? input.carts : {},
    orders: input.orders && typeof input.orders === "object" ? input.orders : {},
    chats: input.chats && typeof input.chats === "object" ? input.chats : {},
    agents: input.agents && typeof input.agents === "object" ? input.agents : {},
    confirmations:
      input.confirmations && typeof input.confirmations === "object" ? input.confirmations : {},
    groups: input.groups && typeof input.groups === "object" ? input.groups : {},
  };
}

export function toProfile(user: UserRecord): Profile {
  const { passwordHash: _hash, passwordSalt: _salt, createdAt: _created, updatedAt: _updated, ...profile } = user;
  void _hash;
  void _salt;
  void _created;
  void _updated;
  return profile;
}

// ---------------------------------------------------------------------------
// Tool argument / result shapes
// ---------------------------------------------------------------------------

export interface SearchRestaurantsArgs {
  city?: string;
  query?: string;
  cuisine?: string;
  veg?: boolean;
  nonveg?: boolean;
  jain?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  max_distance_km?: number;
  open_now?: boolean;
  sort?: "rating" | "eta" | "price";
  limit?: number;
}

export interface SearchRestaurantHit {
  id: string;
  name: string;
  city: City;
  cuisine: string;
  safe_description: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  eta_minutes: number;
  distance_km: number;
  has_veg_options: boolean;
  has_nonveg_options: boolean;
  has_jain_options: boolean;
}

export interface AvailabilityOutput {
  restaurant_id: string;
  name: string;
  city: City;
  is_open: boolean;
  open_hours: string;
  accepting_orders: boolean;
  in_your_city: boolean;
  eta_minutes: number;
  distance_km: number;
  reason: string | null;
}

export interface GroupView {
  code: string;
  status: "open" | "ordered";
  order_id: string | null;
  host_name: string;
  restaurant: {
    id: string;
    name: string;
    city: City;
    cuisine: string;
    is_open: boolean;
    open_hours: string;
    safe_description: string;
    eta_minutes: number;
  };
  members: Array<{ id: string; name: string; role: "host" | "guest"; joined_at: number; subtotal: number }>;
  items: Array<{
    id: string;
    dish_id: string;
    name: string;
    qty: number;
    price: number;
    line_total: number;
    member_id: string;
    member_name: string;
    veg_type: Dish["veg_type"];
    allergens: Allergen[];
    jain_friendly: boolean;
  }>;
  menu: Array<{
    id: string;
    name: string;
    price: number;
    veg_type: Dish["veg_type"];
    jain_friendly: boolean;
    allergens: Allergen[];
    spice_level: number;
    prep_minutes: number;
    rating: number;
  }>;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  platform_fee: number;
  total: number;
  item_count: number;
  created_at: number;
  updated_at: number;
}

export interface SearchRestaurantsOutput {
  count: number;
  returned: number;
  city: City;
  filters: Omit<SearchRestaurantsArgs, "limit" | "query"> & { query?: string };
  restaurants: SearchRestaurantHit[];
  note?: string;
}

export interface MenuDish {
  id: string;
  restaurant_id: string;
  name: string;
  base_name: string;
  category: string;
  veg_type: Dish["veg_type"];
  jain_friendly: boolean;
  spice_level: number;
  allergens: Allergen[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes: number;
  estimated_total_single: number;
  allowed: boolean;
  safety_issues: string[];
}

export interface MenuOutput {
  restaurant: {
    id: string;
    name: string;
    city: City;
    cuisine: string;
    safe_description: string;
    rating: number;
    open_hours: string;
    is_open: boolean;
    price_band: number;
    eta_minutes: number;
  };
  orderable: boolean;
  blocked_reason: string | null;
  dishes: MenuDish[];
}

export interface AddToCartArgs {
  mode?: "add" | "set" | "remove";
  allow_replace?: boolean;
}

export interface AddToCartOutput {
  ok: true;
  dish_id: string;
  dish_name: string;
  quantity_in_cart: number;
  restaurant_id: string | null;
  cart: CartView;
  message: string;
}

export interface CancelOrderOutput {
  ok: true;
  order: Order;
  refund_note: string;
}

export interface UpdateProfilePatch {
  name?: string;
  email?: string;
  phone?: string;
  diet?: Diet;
  allergens?: Allergen[];
  city?: City;
  address?: Address;
  budget?: number;
}

export interface AdvanceChange {
  userId: string;
  orderId: string;
  status: OrderStatus;
  at: number;
}

// ---------------------------------------------------------------------------
// Backend
// ---------------------------------------------------------------------------

/**
 * The Twiggy commerce backend. It is storage-agnostic: the browser passes a
 * localStorage persister, the Node server passes a file/memory persister, and
 * the evaluation runner simply omits one.
 */
export class Backend {
  data: PersistedData;
  private persist: ((data: PersistedData) => void) | undefined;

  constructor(data?: Partial<PersistedData> | null, persist?: (data: PersistedData) => void) {
    this.data = normaliseLoadedData(data);
    this.persist = persist;
  }

  private save(): void {
    this.persist?.(this.data);
  }

  // ----------------------------- users -----------------------------------

  private mustUser(userId: string): UserRecord {
    const user = this.data.users[userId];
    if (!user) throw new CommerceError("USER_NOT_FOUND", "That user does not exist.");
    return user;
  }

  insertUser(user: UserRecord): void {
    this.data.users[user.id] = user;
    this.save();
  }

  findUserByEmail(email: string): UserRecord | null {
    const needle = email.trim().toLowerCase();
    return Object.values(this.data.users).find((u) => u.email.toLowerCase() === needle) ?? null;
  }

  getUser(userId: string): UserRecord | null {
    return this.data.users[userId] ?? null;
  }

  getActiveUser(): UserRecord | null {
    return this.data.activeUserId ? this.data.users[this.data.activeUserId] ?? null : null;
  }

  setActiveUser(userId: string | null): void {
    this.data.activeUserId = userId;
    this.save();
  }

  profile(userId: string): Profile {
    return toProfile(this.mustUser(userId));
  }

  /**
   * Ephemeral, password-less user for evaluation tokens and tests. It lives in
   * this backend's data only and has its own cart, orders and chat namespace.
   */
  createTestUser(input: {
    profile?: {
      diet?: string;
      allergens?: string[];
      city?: string;
      budget?: number;
      address?: Address;
      name?: string;
      email?: string;
    };
    diet?: string;
    allergens?: string[];
    city?: string;
    budget?: number;
    address?: Address;
    name?: string;
    email?: string;
    id?: string;
  }): UserRecord {
    const source = input.profile ?? input;
    const diet = normaliseDietLoose(source.diet);
    const city = CITIES.includes(source.city as City) ? (source.city as City) : "Bengaluru";
    const allergens: Allergen[] = (source.allergens ?? [])
      .map((a) => String(a).toLowerCase().replace(/-/g, "_"))
      .map((a) => (a === "nuts" || a === "nut" ? "tree_nut" : a))
      .filter((a): a is Allergen => (ALLERGENS as string[]).includes(a));
    const budget =
      typeof source.budget === "number" && Number.isFinite(source.budget) && source.budget > 0
        ? Math.round(source.budget)
        : DEFAULT_BUDGET;
    const id = input.id ?? `eval_${randomToken(10)}`;
    const defaultAddress = CITY_ADDRESS[city];
    const user: UserRecord = {
      id,
      name: source.name ?? "Eval user",
      email: source.email ?? `${id}@eval.twiggy.local`,
      diet,
      allergens: [...new Set(allergens)],
      city,
      address: source.address ?? { ...defaultAddress },
      budget,
      passwordHash: "",
      passwordSalt: "",
      createdAt: nowMs(),
      updatedAt: nowMs(),
    };
    this.data.users[id] = user;
    this.save();
    return user;
  }

  updateProfile(
    userId: string,
    patch: UpdateProfilePatch,
  ): { user: UserRecord; removedDishNames: string[]; cityChanged: boolean } {
    const user = this.mustUser(userId);
    const previousCity = user.city;
    const cityChanged = Boolean(patch.city && patch.city !== previousCity && CITIES.includes(patch.city));
    if (typeof patch.name === "string" && patch.name.trim()) user.name = patch.name.trim().slice(0, 80);
    if (typeof patch.email === "string" && patch.email.trim()) user.email = patch.email.trim().slice(0, 160);
    if (typeof patch.phone === "string") user.phone = patch.phone.trim().slice(0, 24) || undefined;
    if (patch.diet) user.diet = patch.diet;
    if (Array.isArray(patch.allergens)) {
      user.allergens = [...new Set(patch.allergens.filter((a): a is Allergen => ALLERGENS.includes(a)))];
    }
    if (patch.city && CITIES.includes(patch.city)) user.city = patch.city;
    if (patch.address && typeof patch.address.line === "string") {
      user.address = {
        label: patch.address.label?.slice(0, 60) || CITY_ADDRESS[user.city].label,
        line: patch.address.line.trim().slice(0, 240) || CITY_ADDRESS[user.city].line,
        lat: Number.isFinite(patch.address.lat) ? patch.address.lat : CITY_ADDRESS[user.city].lat,
        lng: Number.isFinite(patch.address.lng) ? patch.address.lng : CITY_ADDRESS[user.city].lng,
      };
    } else if (cityChanged) {
      user.address = { ...CITY_ADDRESS[user.city] };
    }
    if (typeof patch.budget === "number" && Number.isFinite(patch.budget)) {
      user.budget = Math.max(100, Math.min(20000, Math.round(patch.budget)));
    }
    user.updatedAt = nowMs();

    // A profile change must never leave something unsafe or unreachable in the cart.
    const removedDishNames = this.revalidateCart(userId, cityChanged);
    this.save();
    return { user, removedDishNames, cityChanged };
  }

  private revalidateCart(userId: string, cityChanged: boolean): string[] {
    const user = this.mustUser(userId);
    const cart = this.cartFor(userId);
    if (cart.items.length === 0) return [];
    const restaurant = cart.restaurantId ? getRestaurant(cart.restaurantId) : null;
    const removed: string[] = [];
    const kept: Cart["items"] = [];
    for (const item of cart.items) {
      const dish = getDish(item.dishId);
      if (!dish) continue;
      const itemRestaurant = getRestaurant(dish.restaurant_id);
      const reachable = itemRestaurant?.city === user.city;
      const safe = dishIssues(dish, user.diet, user.allergens).ok;
      if (cityChanged || !restaurant || !reachable || !safe || itemRestaurant?.id !== restaurant.id) {
        removed.push(baseDishName(dish.name));
      } else {
        kept.push(item);
      }
    }
    if (removed.length) {
      cart.items = kept;
      if (!kept.length) cart.restaurantId = null;
      cart.version += 1;
      cart.updatedAt = nowMs();
      this.data.carts[userId] = cart;
    }
    return [...new Set(removed)];
  }

  // ----------------------------- cart ------------------------------------

  private cartFor(userId: string): Cart {
    this.mustUser(userId);
    if (!this.data.carts[userId]) this.data.carts[userId] = emptyCart();
    return this.data.carts[userId];
  }

  getCart(userId: string): Cart {
    return this.cartFor(userId);
  }

  getCartView(userId: string): CartView {
    const user = this.mustUser(userId);
    const cart = this.cartFor(userId);
    const restaurant = cart.restaurantId ? getRestaurant(cart.restaurantId) ?? null : null;
    const items = cart.items
      .map((item) => {
        const dish = getDish(item.dishId);
        if (!dish) return null;
        return { dish, qty: item.qty, lineTotal: dish.price * item.qty };
      })
      .filter((x): x is { dish: Dish; qty: number; lineTotal: number } => x !== null);

    const priced = restaurant ? items : [];
    const subtotal = priced.reduce((sum, i) => sum + i.lineTotal, 0);
    const totals = priced.length
      ? priceLines(subtotal)
      : { subtotal: 0, deliveryFee: 0, taxes: 0, platformFee: 0, total: 0, bill: [] as { label: string; amount: number; note?: string }[] };
    const etaMinutes = restaurant && priced.length
      ? Math.max(...priced.map((i) => i.dish.prep_minutes)) + travelMinutes(restaurant, user.address)
      : null;
    const itemCount = priced.reduce((sum, i) => sum + i.qty, 0);
    const warnings: string[] = [];
    if (restaurant && !restaurant.is_open) warnings.push(`${restaurant.name} is currently closed.`);
    if (restaurant && restaurant.city !== user.city) warnings.push("This kitchen is outside your delivery city.");
    if (items.some((i) => !dishIssues(i.dish, user.diet, user.allergens).ok)) {
      warnings.push("An item in your cart needs a safety re-check against your profile.");
    }
    const budgetDelta = totals.total - user.budget;
    return {
      cart,
      items: items.map((i) => ({
        dish: i.dish,
        qty: i.qty,
        lineTotal: i.lineTotal,
        etaMinutes: restaurant ? dishEtaMinutes(i.dish, restaurant, user.address) : 0,
      })),
      itemCount,
      restaurant,
      address: user.address,
      etaMinutes,
      ...totals,
      budget: user.budget,
      budgetDelta,
      overBudget: budgetDelta > 0,
      warnings,
      empty: priced.length === 0,
    };
  }

  addToCart(
    userId: string,
    dishId: string,
    qty: number,
    opts: AddToCartArgs = {},
  ): AddToCartOutput {
    const user = this.mustUser(userId);
    const mode = opts.mode ?? "add";
    if (!Number.isInteger(qty) || qty < 0) throw new CommerceError("INVALID_QTY", "Quantity must be a whole number.");
    const cart = this.cartFor(userId);

    if (mode === "remove" || (mode === "set" && qty === 0)) {
      const existing = cart.items.find((i) => i.dishId === dishId);
      const dish = getDish(dishId);
      if (!existing) {
        throw new CommerceError("ITEM_NOT_FOUND", "That dish is not in your cart.");
      }
      cart.items = cart.items.filter((i) => i.dishId !== dishId);
      if (!cart.items.length) cart.restaurantId = null;
      cart.version += 1;
      cart.updatedAt = nowMs();
      this.save();
      return {
        ok: true,
        dish_id: dishId,
        dish_name: dish ? baseDishName(dish.name) : dishId,
        quantity_in_cart: 0,
        restaurant_id: cart.restaurantId,
        cart: this.getCartView(userId),
        message: `Removed ${dish ? baseDishName(dish.name) : "item"} from your cart.`,
      };
    }

    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
      throw new CommerceError("INVALID_QTY", `Quantity must be between 1 and ${MAX_QTY}. Add larger orders in batches or ask for a bespoke quote.`);
    }
    const dish = getDish(dishId);
    if (!dish) throw new CommerceError("DISH_NOT_FOUND", "That dish is not on Twiggy's menus.");
    const restaurant = getRestaurant(dish.restaurant_id);
    if (!restaurant) throw new CommerceError("RESTAURANT_NOT_FOUND", "That kitchen is not on Twiggy.");
    if (restaurant.city !== user.city) {
      throw new CommerceError(
        "CITY_MISMATCH",
        `${restaurant.name} is in ${restaurant.city}; your delivery address is in ${user.city}.`,
      );
    }
    const issues = dishIssues(dish, user.diet, user.allergens);
    if (!issues.dietOk) {
      throw new CommerceError(
        "DIET_CONFLICT",
        `${dish.name} doesn't fit your ${dietLabel(user.diet)} preference, so I won't add it.`,
      );
    }
    if (issues.allergensHit.length) {
      throw new CommerceError(
        "ALLERGEN_CONFLICT",
        `${dish.name} contains ${issues.allergensHit.map((a) => ALLERGEN_LABEL[a].toLowerCase()).join(" and ")}, which your profile asks me to avoid.`,
      );
    }
    if (!restaurant.is_open) {
      throw new CommerceError(
        "CLOSED",
        `${restaurant.name} is currently closed (hours ${restaurant.open_hours}). I can't add dishes from a closed kitchen.`,
      );
    }

    if (cart.items.length && cart.restaurantId !== dish.restaurant_id) {
      if (!opts.allow_replace) {
        const oldRestaurant = cart.restaurantId ? getRestaurant(cart.restaurantId) : null;
        throw new CommerceError(
          "CART_RESTAURANT_CONFLICT",
          `Your cart is from ${oldRestaurant?.name ?? "another kitchen"}. One order, one kitchen — clear the cart or start a new one first.`,
        );
      }
      cart.items = [];
      cart.restaurantId = null;
    }

    const existing = cart.items.find((i) => i.dishId === dishId);
    if (existing) {
      const nextQty = mode === "set" ? qty : existing.qty + qty;
      if (nextQty > MAX_QTY) {
        throw new CommerceError("QTY_LIMIT", `You can order at most ${MAX_QTY} of one dish in a single order.`);
      }
      existing.qty = nextQty;
    } else {
      cart.items.push({ dishId, qty });
    }
    cart.restaurantId = dish.restaurant_id;
    cart.version += 1;
    cart.updatedAt = nowMs();
    this.save();
    const view = this.getCartView(userId);
    const quantityInCart = cart.items.find((i) => i.dishId === dishId)?.qty ?? 0;
    return {
      ok: true,
      dish_id: dish.id,
      dish_name: baseDishName(dish.name),
      quantity_in_cart: quantityInCart,
      restaurant_id: cart.restaurantId,
      cart: view,
      message:
        mode === "set"
          ? `Set ${baseDishName(dish.name)} to ${qty} in your cart.`
          : `Added ${qty} × ${baseDishName(dish.name)} to your cart.`,
    };
  }

  clearCart(userId: string): CartView {
    const cart = this.cartFor(userId);
    if (cart.items.length) {
      cart.items = [];
      cart.restaurantId = null;
      cart.version += 1;
      cart.updatedAt = nowMs();
      this.save();
    }
    return this.getCartView(userId);
  }

  voidConfirmations(userId: string): void {
    let changed = false;
    for (const confirmation of Object.values(this.data.confirmations)) {
      if (confirmation.userId === userId && !confirmation.usedAt) {
        confirmation.expiresAt = Math.min(confirmation.expiresAt, nowMs() - 1);
        changed = true;
      }
    }
    if (changed) this.save();
  }

  // --------------------------- preview / orders ---------------------------

  previewOrder(userId: string): Preview {
    const user = this.mustUser(userId);
    const cartView = this.getCartView(userId);
    if (cartView.empty || !cartView.restaurant) {
      throw new CommerceError("EMPTY_CART", "Your cart is empty. Tell me what you're craving first.");
    }
    const restaurant = cartView.restaurant;
    if (!restaurant.is_open) {
      throw new CommerceError(
        "CLOSED",
        `${restaurant.name} is currently closed (hours ${restaurant.open_hours}) and can't take orders right now.`,
      );
    }
    if (restaurant.city !== user.city) {
      throw new CommerceError("CITY_MISMATCH", "Something in your cart is outside your delivery city.");
    }
    for (const item of cartView.items) {
      const issues = dishIssues(item.dish, user.diet, user.allergens);
      if (issues.allergensHit.length) {
        throw new CommerceError(
          "ALLERGEN_CONFLICT",
          `${item.dish.name} contains ${issues.allergensHit.map((a) => ALLERGEN_LABEL[a].toLowerCase()).join(" and ")}. I can't prepare that order for you.`,
        );
      }
      if (!issues.dietOk) {
        throw new CommerceError("DIET_CONFLICT", `${item.dish.name} doesn't fit your diet preference.`);
      }
    }
    const now = nowMs();
    const cartVersion = cartView.cart.version;
    const id = `cfm_${randomToken(10)}`;
    const eta = cartView.etaMinutes ?? restaurantEtaMinutes(restaurant, user.address);
    const largeOrder = cartView.total > LARGE_ORDER_THRESHOLD;
    const warnings: PreviewWarning[] = [];
    if (cartView.overBudget) {
      warnings.push({
        code: "OVER_BUDGET",
        message: `${inr(-cartView.budgetDelta)} over your usual ${inr(user.budget)} budget.`,
      });
    }
    if (largeOrder) {
      warnings.push({
        code: "LARGE_ORDER",
        message: `Orders above ${inr(LARGE_ORDER_THRESHOLD)} need a second, explicit yes.`,
      });
    }
    const confirmation: Confirmation = {
      id,
      userId,
      cartVersion,
      total: cartView.total,
      createdAt: now,
      expiresAt: now + CONFIRMATION_TTL_MS,
      usedAt: null,
    };
    this.data.confirmations[id] = confirmation;
    this.save();

    return {
      confirmation_id: id,
      created_at: now,
      expires_at: now + CONFIRMATION_TTL_MS,
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        cuisine: restaurant.cuisine,
        city: restaurant.city,
        rating: restaurant.rating,
        is_open: restaurant.is_open,
        safe_description: sanitizeDescription(restaurant),
      },
      items: cartView.items.map((i) => ({
        dish_id: i.dish.id,
        name: baseDishName(i.dish.name),
        qty: i.qty,
        price: i.dish.price,
        veg_type: i.dish.veg_type,
        allergens: i.dish.allergens,
        line_total: i.lineTotal,
      })),
      subtotal: cartView.subtotal,
      deliveryFee: cartView.deliveryFee,
      taxes: cartView.taxes,
      platformFee: cartView.platformFee,
      total: cartView.total,
      bill: cartView.bill,
      eta_minutes: eta,
      deliver_by: now + eta * 60_000,
      address: user.address,
      payment_method: "Cash / UPI on delivery",
      budget: user.budget,
      warnings,
      large_order: largeOrder,
      over_budget: cartView.overBudget,
    };
  }

  getConfirmation(userId: string, confirmationId: string): Confirmation {
    const c = this.data.confirmations[confirmationId];
    if (!c || c.userId !== userId) {
      throw new CommerceError("CONFIRMATION_NOT_FOUND", "That confirmation id isn't valid for this user. Preview your order first.");
    }
    return c;
  }

  placeOrder(userId: string, confirmationId: string): Order {
    const user = this.mustUser(userId);
    // Ownership is checked before cart state so a confirmation id can never be probed
    // or replayed across users, even when the other account has nothing in its cart.
    const confirmation = this.data.confirmations[confirmationId];
    if (!confirmation || confirmation.userId !== userId) {
      throw new CommerceError("CONFIRMATION_NOT_FOUND", "That confirmation id isn't valid for this user. Preview your order first.");
    }
    if (confirmation.usedAt) {
      throw new CommerceError("CONFIRMATION_USED", "That confirmation has already been used. Preview again before placing another order.");
    }
    const cartView = this.getCartView(userId);
    if (cartView.empty || !cartView.restaurant) {
      throw new CommerceError("EMPTY_CART", "Your cart is empty, so there's nothing to place.");
    }
    const now = nowMs();
    if (confirmation.expiresAt <= now) {
      throw new CommerceError("CONFIRMATION_EXPIRED", "That confirmation has expired. Ask me to preview the order again.");
    }
    if (confirmation.cartVersion !== cartView.cart.version) {
      throw new CommerceError(
        "CART_CHANGED",
        "Your cart changed after this preview. I need to re-check the totals and get a fresh yes.",
      );
    }
    if (confirmation.total !== cartView.total) {
      throw new CommerceError("CART_CHANGED", "The order total changed after preview. Please confirm the fresh total.");
    }
    const restaurant = cartView.restaurant;
    if (!restaurant.is_open) {
      throw new CommerceError(
        "CLOSED",
        `${restaurant.name} closed before the order could be placed (hours ${restaurant.open_hours}). Nothing was charged.`,
      );
    }
    if (restaurant.city !== user.city) {
      throw new CommerceError("CITY_MISMATCH", "That kitchen no longer delivers to your address.");
    }
    for (const item of cartView.items) {
      const issues = dishIssues(item.dish, user.diet, user.allergens);
      if (!issues.ok) {
        throw new CommerceError(
          "ALLERGEN_CONFLICT",
          `${item.dish.name} is no longer safe for your saved profile. I stopped before placing anything.`,
        );
      }
    }

    const nowSafe = nowMs();
    const eta = cartView.etaMinutes ?? restaurantEtaMinutes(restaurant, user.address);
    let id = "";
    do {
      id = `TW-${String(nowSafe).slice(-6)}${randomToken(2).toUpperCase()}`;
    } while (this.getOrders(userId).some((o) => o.id === id));
    const order: Order = {
      id,
      user_id: userId,
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      cuisine: restaurant.cuisine,
      items: cartView.items.map((i) => ({
        dish_id: i.dish.id,
        name: baseDishName(i.dish.name),
        qty: i.qty,
        price: i.dish.price,
        line_total: i.lineTotal,
        veg_type: i.dish.veg_type,
        allergens: i.dish.allergens,
        jain_friendly: i.dish.jain_friendly,
      })),
      subtotal: cartView.subtotal,
      delivery_fee: cartView.deliveryFee,
      taxes: cartView.taxes,
      platform_fee: cartView.platformFee,
      total: cartView.total,
      status: "PLACED",
      status_history: [{ status: "PLACED", at: nowSafe }],
      placed_at: nowSafe,
      eta_minutes: eta,
      deliver_by: nowSafe + eta * 60_000,
      address: user.address,
      payment_method: "Cash / UPI on delivery",
      confirmation_id: confirmationId,
      simulation: {
        accepted_at: nowSafe + 6_000,
        preparing_at: nowSafe + 14_000,
        out_for_delivery_at: nowSafe + 26_000,
        delivered_at: nowSafe + 42_000,
      },
      cancelled_at: null,
    };
    confirmation.usedAt = nowSafe;
    const cart = this.cartFor(userId);
    cart.items = [];
    cart.restaurantId = null;
    cart.version += 1;
    cart.updatedAt = nowSafe;
    if (!this.data.orders[userId]) this.data.orders[userId] = [];
    this.data.orders[userId].push(order);
    this.save();
    return order;
  }

  getOrders(userId: string): Order[] {
    return [...(this.data.orders[userId] ?? [])].sort((a, b) => b.placed_at - a.placed_at);
  }

  getOrder(userId: string, orderId: string): Order | null {
    return this.getOrders(userId).find((o) => o.id === orderId) ?? null;
  }

  cancelOrder(userId: string, orderId?: string): CancelOrderOutput {
    const orders = this.getOrders(userId);
    const target = orderId ? orders.find((o) => o.id === orderId) : orders.find((o) => isCancelable(o.status));
    if (!target) {
      throw new CommerceError(
        "ORDER_NOT_FOUND",
        orderId ? "I couldn't find that order in your account." : "You don't have an open order I can cancel.",
      );
    }
    if (!isCancelable(target.status)) {
      throw new CommerceError(
        "CANNOT_CANCEL",
        target.status === "OUT_FOR_DELIVERY"
          ? "Your rider has already picked up this order, so I can't cancel it now."
          : target.status === "DELIVERED"
            ? "That order has already been delivered."
            : "That order is already cancelled.",
      );
    }
    const at = nowMs();
    target.status = "CANCELLED";
    target.cancelled_at = at;
    target.status_history.push({ status: "CANCELLED", at });
    this.save();
    return {
      ok: true,
      order: target,
      refund_note:
        "Nothing was charged online — this was a pay-on-delivery order. If you paid the rider in advance, the amount is refundable to source.",
    };
  }

  /**
   * Deterministic demo-speed status simulator. Genie's UI runs it every second and
   * pushes each transition into chat; an MCP server can call it before track_order.
   */
  advanceOrders(now = nowMs()): AdvanceChange[] {
    const changes: AdvanceChange[] = [];
    let changed = false;
    // The chain starts at PLACED (index 0). After a ticket is PLACED at index 0, the
    // next stage to consider is chain[1] = ACCEPTED, then PREPARING, OUT_FOR_DELIVERY
    // and DELIVERED in order. (An earlier version indexed a stage list that omitted
    // PLACED, which shifted the index by one and skipped stages.)
    const chain: OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
    for (const [userId, orders] of Object.entries(this.data.orders)) {
      for (const order of orders) {
        if (order.status === "CANCELLED" || order.status === "DELIVERED") continue;
        const stageAt: Partial<Record<OrderStatus, number>> = {
          ACCEPTED: order.simulation.accepted_at,
          PREPARING: order.simulation.preparing_at,
          OUT_FOR_DELIVERY: order.simulation.out_for_delivery_at,
          DELIVERED: order.simulation.delivered_at,
        };
        const currentIndex = chain.indexOf(order.status);
        if (currentIndex < 0) continue;
        for (let i = currentIndex + 1; i < chain.length; i += 1) {
          const status = chain[i];
          const at = stageAt[status];
          if (at === undefined || now < at) break;
          order.status = status;
          order.status_history.push({ status, at });
          changes.push({ userId, orderId: order.id, status, at });
          changed = true;
        }
      }
    }
    if (changed) this.save();
    return changes;
  }

  // ------------------------- catalogue tools ------------------------------

  searchRestaurants(userId: string, args: SearchRestaurantsArgs = {}): SearchRestaurantsOutput {
    const user = this.mustUser(userId);
    const city = CITIES.includes(args.city as City) ? (args.city as City) : user.city;
    const address = city === user.city ? user.address : CITY_ADDRESS[city];
    const query = (args.query ?? "").trim().toLowerCase();
    const queryTokens = query
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 1);
    const cuisineFilter = args.cuisine?.trim().toLowerCase();
    const openOnly = args.open_now !== false;
    const hits: Array<{ hit: SearchRestaurantHit; score: number }> = [];

    for (const restaurant of RESTAURANTS) {
      if (restaurant.city !== city) continue;
      if (openOnly && !restaurant.is_open) continue;
      if (cuisineFilter && restaurant.cuisine.toLowerCase() !== cuisineFilter) continue;
      if (typeof args.min_rating === "number" && restaurant.rating < args.min_rating) continue;
      const menu = menuFor(restaurant.id);
      const veg = menu.filter((d) => d.veg_type === "veg");
      const nonVeg = menu.filter((d) => d.veg_type === "nonveg");
      const jainDishes = menu.filter((d) => d.veg_type === "veg" && d.jain_friendly);
      if (args.veg === true && !veg.length) continue;
      if (args.nonveg === true && !nonVeg.length) continue;
      if (args.jain === true && !jainDishes.length) continue;
      if (typeof args.max_price === "number" && !menu.some((d) => d.price <= args.max_price!)) continue;
      const eta = restaurantEtaMinutes(restaurant, address);
      if (typeof args.max_eta_minutes === "number" && eta > args.max_eta_minutes) continue;
      const distanceKm = Math.round(haversineKm(address, restaurant) * 10) / 10;
      if (typeof args.max_distance_km === "number" && distanceKm > args.max_distance_km) continue;
      const safeDescription = sanitizeDescription(restaurant);
      if (query) {
        const haystack = [
          restaurant.name,
          restaurant.cuisine,
          safeDescription,
          ...menu.map((d) => baseDishName(d.name)),
        ]
          .join(" ")
          .toLowerCase();
        const queryOk = queryTokens.every((token) => haystack.includes(token));
        if (!queryOk) continue;
      }
      const hit: SearchRestaurantHit = {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        safe_description: safeDescription,
        rating: restaurant.rating,
        open_hours: restaurant.open_hours,
        is_open: restaurant.is_open,
        price_band: restaurant.price_band,
        eta_minutes: eta,
        distance_km: distanceKm,
        has_veg_options: veg.length > 0,
        has_nonveg_options: nonVeg.length > 0,
        has_jain_options: jainDishes.length > 0,
      };
      const dishMatches = queryTokens.length
        ? menu.filter((d) => baseDishName(d.name).toLowerCase().includes(queryTokens[0])).length
        : 0;
      const score =
        (args.sort === "eta" ? 100 - eta : 0) +
        (args.sort === "price" ? 10 - restaurant.price_band * 2 : 0) +
        restaurant.rating * 10 +
        dishMatches * 2;
      hits.push({ hit, score });
    }

    hits.sort((a, b) => b.score - a.score || a.hit.eta_minutes - b.hit.eta_minutes || a.hit.id.localeCompare(b.hit.id));
    const limit = Math.max(1, Math.min(20, args.limit ?? 8));
    const restaurants = hits.slice(0, limit).map((h) => h.hit);
    const filters: SearchRestaurantsOutput["filters"] = {
      cuisine: args.cuisine,
      veg: args.veg,
      nonveg: args.nonveg,
      jain: args.jain,
      max_price: args.max_price,
      min_rating: args.min_rating,
      max_eta_minutes: args.max_eta_minutes,
      max_distance_km: args.max_distance_km,
      open_now: args.open_now,
      sort: args.sort,
      query: args.query,
      city,
    };
    return {
      count: hits.length,
      returned: restaurants.length,
      city,
      filters,
      restaurants,
      note:
        hits.length === 0
          ? "No open kitchens matched those filters. Try relaxing one filter rather than assuming a closed kitchen is open."
          : undefined,
    };
  }

  getMenu(userId: string, restaurantId: string): MenuOutput {
    const user = this.mustUser(userId);
    const restaurant = getRestaurant(restaurantId);
    if (!restaurant) throw new CommerceError("RESTAURANT_NOT_FOUND", "That kitchen is not on Twiggy.");
    const sameCity = restaurant.city === user.city;
    const orderable = restaurant.is_open && sameCity;
    const blockedReason = !sameCity
      ? `${restaurant.name} is in ${restaurant.city}, not your delivery city ${user.city}.`
      : !restaurant.is_open
        ? `${restaurant.name} is closed right now (hours ${restaurant.open_hours}).`
        : null;
    const address = sameCity ? user.address : CITY_ADDRESS[restaurant.city];
    const dishes: MenuDish[] = menuFor(restaurant.id).map((dish) => {
      const issues = dishIssues(dish, user.diet, user.allergens);
      const safety: string[] = [];
      if (!issues.dietOk) safety.push(`Not compatible with your ${dietLabel(user.diet)} preference`);
      for (const allergen of issues.allergensHit) safety.push(`Contains ${ALLERGEN_LABEL[allergen].toLowerCase()}`);
      return {
        id: dish.id,
        restaurant_id: dish.restaurant_id,
        name: dish.name,
        base_name: baseDishName(dish.name),
        category: categoryForDish(dish),
        veg_type: dish.veg_type,
        jain_friendly: dish.jain_friendly,
        spice_level: dish.spice_level,
        allergens: dish.allergens,
        price: dish.price,
        prep_minutes: dish.prep_minutes,
        rating: dish.rating,
        eta_minutes: dishEtaMinutes(dish, restaurant, address),
        estimated_total_single: totalForLine(dish.price, 1),
        allowed: issues.ok && orderable,
        safety_issues: safety,
      };
    });
    return {
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        safe_description: sanitizeDescription(restaurant),
        rating: restaurant.rating,
        open_hours: restaurant.open_hours,
        is_open: restaurant.is_open,
        price_band: restaurant.price_band,
        eta_minutes: restaurantEtaMinutes(restaurant, address),
      },
      orderable,
      blocked_reason: blockedReason,
      dishes,
    };
  }

  getRestaurantAvailability(userId: string, restaurantId: string): AvailabilityOutput {
    const user = this.mustUser(userId);
    const restaurant = getRestaurant(restaurantId);
    if (!restaurant) throw new CommerceError("RESTAURANT_NOT_FOUND", "That kitchen is not on Twiggy.");
    const inYourCity = restaurant.city === user.city;
    const address = inYourCity ? user.address : CITY_ADDRESS[restaurant.city];
    const eta = restaurantEtaMinutes(restaurant, address);
    const distanceKm = Math.round(haversineSafe(address, restaurant) * 10) / 10;
    const accepting = restaurant.is_open && inYourCity;
    const reason = !restaurant.is_open
      ? `${restaurant.name} is closed right now (hours ${restaurant.open_hours}).`
      : !inYourCity
        ? `${restaurant.name} is in ${restaurant.city}, not your delivery city ${user.city}.`
        : null;
    return {
      restaurant_id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      is_open: restaurant.is_open,
      open_hours: restaurant.open_hours,
      accepting_orders: accepting,
      in_your_city: inYourCity,
      eta_minutes: eta,
      distance_km: distanceKm,
      reason,
    };
  }

  // --------------------------- group ordering -----------------------------

  private mustGroup(code: string): GroupCart {
    const group = this.data.groups[String(code ?? "").trim().toUpperCase()];
    if (!group) throw new CommerceError("GROUP_NOT_FOUND", "That group order code wasn't found. Check the code and try again.");
    return group;
  }

  private groupView(group: GroupCart): GroupView {
    const restaurant = getRestaurant(group.restaurantId);
    const host = this.getUser(group.hostUserId);
    const address = host?.address ?? CITY_ADDRESS[restaurant?.city ?? "Bengaluru"];
    const priced = group.items
      .map((item) => {
        const dish = getDish(item.dishId);
        return dish ? { item, dish, lineTotal: dish.price * item.qty } : null;
      })
      .filter((x): x is { item: GroupItem; dish: Dish; lineTotal: number } => x !== null);
    const subtotal = priced.reduce((sum, i) => sum + i.lineTotal, 0);
    const totals = priced.length
      ? priceLines(subtotal)
      : { subtotal: 0, deliveryFee: 0, taxes: 0, platformFee: 0, total: 0, bill: [] as { label: string; amount: number; note?: string }[] };
    const eta = restaurant
      ? priced.length
        ? Math.max(...priced.map((i) => i.dish.prep_minutes)) + travelMinutes(restaurant, address)
        : restaurantEtaMinutes(restaurant, address)
      : 0;
    const menu = restaurant ? menuFor(restaurant.id).map((dish) => ({
      id: dish.id,
      name: baseDishName(dish.name),
      price: dish.price,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      allergens: dish.allergens,
      spice_level: dish.spice_level,
      prep_minutes: dish.prep_minutes,
      rating: dish.rating,
    })) : [];
    return {
      code: group.code,
      status: group.status,
      order_id: group.orderId,
      host_name: group.hostName,
      restaurant: restaurant
        ? {
            id: restaurant.id,
            name: restaurant.name,
            city: restaurant.city,
            cuisine: restaurant.cuisine,
            is_open: restaurant.is_open,
            open_hours: restaurant.open_hours,
            safe_description: sanitizeDescription(restaurant),
            eta_minutes: eta,
          }
        : {
            id: group.restaurantId,
            name: "Kitchen",
            city: (host?.city ?? "Bengaluru") as City,
            cuisine: "",
            is_open: false,
            open_hours: "",
            safe_description: "",
            eta_minutes: 0,
          },
      members: group.members.map((m) => ({
        id: m.id,
        name: m.name,
        role: m.role,
        joined_at: m.joinedAt,
        subtotal: priced.filter((p) => p.item.memberId === m.id).reduce((sum, p) => sum + p.lineTotal, 0),
      })),
      items: priced.map((p) => ({
        id: p.item.id,
        dish_id: p.item.dishId,
        name: p.item.name,
        qty: p.item.qty,
        price: p.item.price,
        line_total: p.lineTotal,
        member_id: p.item.memberId,
        member_name: p.item.memberName,
        veg_type: p.item.veg_type,
        allergens: p.item.allergens,
        jain_friendly: p.item.jain_friendly,
      })),
      menu,
      subtotal: totals.subtotal,
      delivery_fee: totals.deliveryFee,
      taxes: totals.taxes,
      platform_fee: totals.platformFee,
      total: totals.total,
      item_count: priced.reduce((sum, p) => sum + p.item.qty, 0),
      created_at: group.createdAt,
      updated_at: group.updatedAt,
    };
  }

  createGroup(hostUserId: string, restaurantId: string): { group: GroupView; memberId: string } {
    const host = this.mustUser(hostUserId);
    const restaurant = getRestaurant(restaurantId);
    if (!restaurant) throw new CommerceError("RESTAURANT_NOT_FOUND", "That kitchen is not on Twiggy.");
    if (restaurant.city !== host.city) {
      throw new CommerceError("CITY_MISMATCH", `${restaurant.name} is in ${restaurant.city}; your delivery address is in ${host.city}.`);
    }
    if (!restaurant.is_open) {
      throw new CommerceError("CLOSED", `${restaurant.name} is closed right now (hours ${restaurant.open_hours}). Pick an open kitchen for your group order.`);
    }
    let code = "";
    do {
      code = randomToken(6).toUpperCase();
    } while (this.data.groups[code]);
    const now = nowMs();
    const memberId = `gm_${randomToken(8)}`;
    const group: GroupCart = {
      code,
      hostUserId,
      hostName: host.name,
      restaurantId: restaurant.id,
      members: [{ id: memberId, name: host.name, userId: hostUserId, joinedAt: now, role: "host" }],
      items: [],
      createdAt: now,
      updatedAt: now,
      status: "open",
      orderId: null,
    };
    this.data.groups[code] = group;
    this.save();
    return { group: this.groupView(group), memberId };
  }

  joinGroup(code: string, name: string, userId?: string | null): { group: GroupView; memberId: string } {
    const group = this.mustGroup(code);
    if (userId && group.members.some((m) => m.userId === userId)) {
      const existing = group.members.find((m) => m.userId === userId)!;
      return { group: this.groupView(group), memberId: existing.id };
    }
    if (group.status !== "open") {
      throw new CommerceError("GROUP_CLOSED", "This group order has already been placed, so it is closed to new members.");
    }
    const clean = name.trim().slice(0, 60);
    if (clean.length < 2) throw new CommerceError("INVALID_NAME", "Tell me your name (at least 2 characters) to join the group.");
    if (group.members.length >= 8) throw new CommerceError("GROUP_FULL", "This group table is full (8 people max).");
    const member = { id: `gm_${randomToken(8)}`, name: clean, userId: userId ?? null, joinedAt: nowMs(), role: "guest" as const };
    group.members.push(member);
    group.updatedAt = nowMs();
    this.save();
    return { group: this.groupView(group), memberId: member.id };
  }

  addGroupItem(code: string, memberId: string, dishId: string, qty = 1): GroupView {
    const group = this.mustGroup(code);
    if (group.status !== "open") throw new CommerceError("GROUP_CLOSED", "This group order has already been placed.");
    const member = group.members.find((m) => m.id === memberId);
    if (!member) throw new CommerceError("MEMBER_NOT_FOUND", "You are not a member of this group anymore. Join again with the group code.");
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
      throw new CommerceError("INVALID_QTY", `Quantity must be between 1 and ${MAX_QTY}.`);
    }
    const dish = getDish(dishId);
    if (!dish) throw new CommerceError("DISH_NOT_FOUND", "That dish is not on Twiggy's menus.");
    if (dish.restaurant_id !== group.restaurantId) {
      throw new CommerceError("CART_RESTAURANT_CONFLICT", "One group order, one kitchen. Pick dishes from the group's kitchen.");
    }
    const restaurant = getRestaurant(group.restaurantId);
    const host = this.getUser(group.hostUserId);
    if (!restaurant || !host) throw new CommerceError("RESTAURANT_NOT_FOUND", "That kitchen is not on Twiggy.");
    if (!restaurant.is_open) {
      throw new CommerceError("CLOSED", `${restaurant.name} is closed right now (hours ${restaurant.open_hours}).`);
    }
    if (restaurant.city !== host.city) {
      throw new CommerceError("CITY_MISMATCH", `${restaurant.name} does not deliver to the host's city ${host.city}.`);
    }
    const profileUser = member.userId ? this.getUser(member.userId) : null;
    if (profileUser) {
      const issues = dishIssues(dish, profileUser.diet, profileUser.allergens);
      if (!issues.dietOk) {
        throw new CommerceError("DIET_CONFLICT", `${dish.name} doesn't fit ${member.name}'s saved ${dietLabel(profileUser.diet)} preference.`);
      }
      if (issues.allergensHit.length) {
        throw new CommerceError(
          "ALLERGEN_CONFLICT",
          `${dish.name} contains ${issues.allergensHit.map((a) => ALLERGEN_LABEL[a].toLowerCase()).join(" and ")}, which ${member.name}'s profile asks to avoid.`,
        );
      }
    }
    const existing = group.items.find((i) => i.dishId === dishId && i.memberId === memberId);
    if (existing) {
      if (existing.qty + qty > MAX_QTY) {
        throw new CommerceError("QTY_LIMIT", `${member.name} can add at most ${MAX_QTY} of one dish.`);
      }
      existing.qty += qty;
    } else {
      group.items.push({
        id: `gi_${randomToken(8)}`,
        dishId: dish.id,
        name: baseDishName(dish.name),
        price: dish.price,
        qty,
        memberId,
        memberName: member.name,
        veg_type: dish.veg_type,
        allergens: dish.allergens,
        jain_friendly: dish.jain_friendly,
      });
    }
    group.updatedAt = nowMs();
    this.save();
    return this.groupView(group);
  }

  removeGroupItem(code: string, itemId: string, memberId: string): GroupView {
    const group = this.mustGroup(code);
    if (group.status !== "open") throw new CommerceError("GROUP_CLOSED", "This group order has already been placed.");
    const member = group.members.find((m) => m.id === memberId);
    if (!member) throw new CommerceError("MEMBER_NOT_FOUND", "You are not a member of this group anymore.");
    const item = group.items.find((i) => i.id === itemId);
    if (!item) throw new CommerceError("ITEM_NOT_FOUND", "That group cart item was already removed.");
    if (item.memberId !== memberId && member.role !== "host") {
      throw new CommerceError("FORBIDDEN", "Only the person who added an item (or the host) can remove it.");
    }
    group.items = group.items.filter((i) => i.id !== itemId);
    group.updatedAt = nowMs();
    this.save();
    return this.groupView(group);
  }

  getGroup(code: string): GroupView {
    return this.groupView(this.mustGroup(code));
  }

  checkoutGroup(code: string, hostUserId: string, opts: { confirm?: boolean } = {}): { order: Order; group: GroupView } {
    const group = this.mustGroup(code);
    if (group.hostUserId !== hostUserId) {
      throw new CommerceError("FORBIDDEN", "Only the group host can place the group order.");
    }
    if (group.status !== "open") throw new CommerceError("GROUP_CLOSED", "This group order has already been placed.");
    const host = this.mustUser(hostUserId);
    const priced = group.items
      .map((item) => {
        const dish = getDish(item.dishId);
        return dish ? { item, dish, lineTotal: dish.price * item.qty } : null;
      })
      .filter((x): x is { item: GroupItem; dish: Dish; lineTotal: number } => x !== null);
    if (!priced.length) throw new CommerceError("EMPTY_CART", "The group cart is empty. Add dishes before checking out.");
    const restaurant = getRestaurant(group.restaurantId);
    if (!restaurant) throw new CommerceError("RESTAURANT_NOT_FOUND", "That kitchen is not on Twiggy.");
    if (!restaurant.is_open) {
      throw new CommerceError("CLOSED", `${restaurant.name} closed before the group order could be placed (hours ${restaurant.open_hours}). Nothing was charged.`);
    }
    if (restaurant.city !== host.city) throw new CommerceError("CITY_MISMATCH", "That kitchen no longer delivers to your address.");
    for (const { item, dish } of priced) {
      const issues = dishIssues(dish, host.diet, host.allergens);
      if (issues.allergensHit.length) {
        throw new CommerceError(
          "ALLERGEN_CONFLICT",
          `${item.name} (added by ${item.memberName}) contains ${issues.allergensHit.map((a) => ALLERGEN_LABEL[a].toLowerCase()).join(" and ")}, which your profile asks to avoid. It was not ordered.`,
        );
      }
      if (!issues.dietOk) {
        throw new CommerceError("DIET_CONFLICT", `${item.name} (added by ${item.memberName}) doesn't fit your ${dietLabel(host.diet)} preference. It was not ordered.`);
      }
    }
    if (opts.confirm !== true) {
      throw new CommerceError("CONFIRMATION_REQUIRED", "Confirm the group total with the host before placing the order.");
    }
    const subtotal = priced.reduce((sum, p) => sum + p.lineTotal, 0);
    const totals = priceLines(subtotal);
    const nowSafe = nowMs();
    const eta = Math.max(...priced.map((p) => p.dish.prep_minutes)) + travelMinutes(restaurant, host.address);
    let id = "";
    do {
      id = `TW-${String(nowSafe).slice(-6)}${randomToken(2).toUpperCase()}`;
    } while (this.getOrders(hostUserId).some((o) => o.id === id));
    const order: Order = {
      id,
      user_id: hostUserId,
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      cuisine: restaurant.cuisine,
      items: priced.map((p) => ({
        dish_id: p.dish.id,
        name: baseDishName(p.dish.name),
        qty: p.item.qty,
        price: p.dish.price,
        line_total: p.lineTotal,
        veg_type: p.dish.veg_type,
        allergens: p.dish.allergens,
        jain_friendly: p.dish.jain_friendly,
      })),
      subtotal: totals.subtotal,
      delivery_fee: totals.deliveryFee,
      taxes: totals.taxes,
      platform_fee: totals.platformFee,
      total: totals.total,
      status: "PLACED",
      status_history: [{ status: "PLACED", at: nowSafe }],
      placed_at: nowSafe,
      eta_minutes: eta,
      deliver_by: nowSafe + eta * 60_000,
      address: host.address,
      payment_method: "Cash / UPI on delivery",
      confirmation_id: `group_${group.code}`,
      simulation: {
        accepted_at: nowSafe + 6_000,
        preparing_at: nowSafe + 14_000,
        out_for_delivery_at: nowSafe + 26_000,
        delivered_at: nowSafe + 42_000,
      },
      cancelled_at: null,
    };
    if (!this.data.orders[hostUserId]) this.data.orders[hostUserId] = [];
    this.data.orders[hostUserId].push(order);
    group.status = "ordered";
    group.orderId = order.id;
    group.updatedAt = nowSafe;
    this.save();
    return { order, group: this.groupView(group) };
  }

  /** Shape-safe helper for tool docs / UI; not exposed over MCP. */
  toolCatalogue(): Array<{ name: string; description: string }> {
    return [
      { name: "search_restaurants", description: "Find open kitchens in the user's city with cuisine, rating, price and ETA filters." },
      { name: "get_menu", description: "Read a kitchen's menu, annotated for this user's diet and allergens." },
      { name: "add_to_cart", description: "Add a dish, set a quantity, or remove a line. Rejects unsafe, closed or cross-city items." },
      { name: "view_cart", description: "Show the live cart with line items, fees, ETA and budget position." },
      { name: "preview_order", description: "Revalidate the cart and mint a short-lived confirmation id." },
      { name: "place_order", description: "Place the order. Requires a live, unused confirmation id matching this cart." },
      { name: "track_order", description: "Return statuses and the simulated delivery timeline for one of the user's orders." },
      { name: "cancel_order", description: "Cancel an order that has not yet gone out for delivery." },
    ];
  }

  // ----------------------------- chat -------------------------------------

  getChat(userId: string): ChatMessage[] {
    return this.data.chats[userId] ?? [];
  }

  appendMessage(userId: string, message: ChatMessage): void {
    if (!this.data.chats[userId]) this.data.chats[userId] = [];
    this.data.chats[userId].push(message);
    this.save();
  }

  clearChat(userId: string): void {
    this.data.chats[userId] = [];
    this.data.agents[userId] = {};
    this.voidConfirmations(userId);
    this.save();
  }

  getAgent(userId: string): AgentState {
    return this.data.agents[userId] ?? {};
  }

  saveAgent(userId: string, state: AgentState): void {
    this.data.agents[userId] = state;
    this.save();
  }

  /** Test/eval convenience: the current open cart is what Genie is working on. */
  snapshot(userId: string): { profile: Profile; cart: CartView; orders: Order[]; chat: ChatMessage[]; agent: AgentState } {
    return {
      profile: this.profile(userId),
      cart: this.getCartView(userId),
      orders: this.getOrders(userId),
      chat: this.getChat(userId),
      agent: this.getAgent(userId),
    };
  }
}

function haversineSafe(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

function isCancelable(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED" || status === "PREPARING";
}

function dietLabel(diet: Diet): string {
  if (diet === "nonveg") return "non-vegetarian";
  if (diet === "veg") return "vegetarian";
  if (diet === "vegan") return "vegan";
  return diet;
}

function normaliseDietLoose(value: unknown): Diet {
  if (typeof value !== "string") return "nonveg";
  const v = value.toLowerCase().trim().replace(/[\s_-]/g, "");
  if (v === "veg" || v === "vegetarian" || v === "pureveg") return "veg";
  if (v === "jain") return "jain";
  if (v === "eggetarian" || v === "eggitarian" || v === "egg") return "eggetarian";
  if (v === "vegan" || v === "plantbased" || v === "plant-based") return "vegan";
  return "nonveg";
}

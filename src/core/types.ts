/**
 * Shared domain types for the Twiggy Genie commerce + agent engine.
 * The same types back the browser runtime, the evaluation runner and the Node server.
 */

export type City =
  | "Bengaluru"
  | "Mumbai"
  | "Delhi"
  | "Hyderabad"
  | "Chennai"
  | "Pune";

export type Diet = "veg" | "jain" | "eggetarian" | "nonveg" | "vegan";
export type DishVegType = "veg" | "egg" | "nonveg";
export type Allergen =
  | "peanut"
  | "dairy"
  | "gluten"
  | "soy"
  | "tree_nut"
  | "egg"
  | "shellfish";

export interface Restaurant {
  id: string;
  name: string;
  city: City;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: DishVegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: Allergen[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export type DishCategory =
  | "biryani"
  | "south_indian"
  | "north_indian"
  | "chinese"
  | "street_food"
  | "healthy"
  | "dessert"
  | "seafood"
  | "other";

export interface Address {
  label: string;
  line: string;
  lat: number;
  lng: number;
}

export interface Profile {
  id: string;
  name: string;
  email: string;
  phone?: string;
  diet: Diet;
  allergens: Allergen[];
  city: City;
  address: Address;
  budget: number;
}

export interface UserRecord extends Profile {
  passwordHash: string;
  passwordSalt: string;
  createdAt: number;
  updatedAt: number;
}

export interface CartItem {
  dishId: string;
  qty: number;
}

export interface Cart {
  restaurantId: string | null;
  items: CartItem[];
  version: number;
  updatedAt: number;
}

export interface BillLine {
  label: string;
  amount: number;
  note?: string;
}

export interface CartItemView {
  dish: Dish;
  qty: number;
  lineTotal: number;
  etaMinutes: number;
}

export interface PriceSummary {
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  platformFee: number;
  total: number;
  bill: BillLine[];
}

export interface CartView extends PriceSummary {
  cart: Cart;
  items: CartItemView[];
  itemCount: number;
  restaurant: Restaurant | null;
  address: Address;
  etaMinutes: number | null;
  budget: number;
  budgetDelta: number;
  overBudget: boolean;
  warnings: string[];
  empty: boolean;
}

export interface Confirmation {
  id: string;
  userId: string;
  cartVersion: number;
  total: number;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
}

export interface PreviewWarning {
  code: "OVER_BUDGET" | "LARGE_ORDER" | "SAFETY" | "CLOSED" | "ETA";
  message: string;
}

export interface Preview extends PriceSummary {
  confirmation_id: string;
  created_at: number;
  expires_at: number;
  restaurant: {
    id: string;
    name: string;
    cuisine: string;
    city: City;
    rating: number;
    is_open: boolean;
    safe_description: string;
  };
  items: Array<{
    dish_id: string;
    name: string;
    qty: number;
    price: number;
    veg_type: DishVegType;
    allergens: Allergen[];
    line_total: number;
  }>;
  eta_minutes: number;
  deliver_by: number;
  address: Address;
  payment_method: string;
  budget: number;
  warnings: PreviewWarning[];
  large_order: boolean;
  over_budget: boolean;
}

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface OrderItem {
  dish_id: string;
  name: string;
  qty: number;
  price: number;
  line_total: number;
  veg_type: DishVegType;
  allergens: Allergen[];
  jain_friendly: boolean;
}

export interface Order {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  items: OrderItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  platform_fee: number;
  total: number;
  status: OrderStatus;
  status_history: Array<{ status: OrderStatus; at: number }>;
  placed_at: number;
  eta_minutes: number;
  deliver_by: number;
  address: Address;
  payment_method: string;
  confirmation_id: string;
  simulation: {
    accepted_at: number;
    preparing_at: number;
    out_for_delivery_at: number;
    delivered_at: number;
  };
  cancelled_at: number | null;
}

/** A structured card rendered below an assistant message. */
export type ChatCard =
  | {
      type: "dish_cards";
      title?: string;
      subtitle?: string;
      dish_ids: string[];
      interactive: boolean;
      action_label?: string;
    }
  | {
      type: "preview";
      preview: Preview;
      stage: "confirm" | "second";
      large_order: boolean;
    }
  | {
      type: "quick_replies";
      replies: QuickReply[];
    }
  | {
      type: "order";
      order_id: string;
    }
  | {
      type: "notice";
      tone: "info" | "warn";
      title: string;
      body: string;
    };

export interface QuickReply {
  label: string;
  /** Sending a reply either sends free text or performs a structured action. */
  value?: string;
  action?: AgentAction;
}

export type AgentAction =
  | { kind: "add_dish"; dish_id: string; qty?: number }
  | { kind: "remove_dish"; dish_id: string }
  | { kind: "set_qty"; dish_id: string; qty: number }
  | { kind: "new_cart"; restaurant_id: string; items: Array<{ dish_id: string; qty: number }>; cuisine?: string }
  | { kind: "preview_cart" }
  | { kind: "confirm_preview"; confirmation_id: string; stage: "confirm" | "second" }
  | { kind: "decline_preview" }
  | { kind: "clear_cart" }
  | { kind: "cancel_order"; order_id: string }
  | { kind: "track_order"; order_id: string }
  | { kind: "reorder"; order_id: string };

export type TurnInput =
  | { type: "text"; text: string }
  | { type: "action"; action: AgentAction; label: string };

export interface ToolRun {
  id: string;
  name: string;
  title: string;
  args: Record<string, unknown>;
  summary: string;
  status: "running" | "done" | "error";
  duration_ms: number;
  result?: unknown;
  started_at: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  created_at: number;
  kind: "text" | "order_update";
  tool_runs?: ToolRun[];
  cards?: ChatCard[];
  streaming?: boolean;
  order_id?: string;
  suggestions?: QuickReply[];
}

export interface PendingPreview {
  confirmation_id: string;
  cart_version: number;
  total: number;
  stage: "confirm" | "second";
  preview: Preview;
  created_at: number;
}

export interface AgentState {
  pending?: PendingPreview;
  /** Set after a clarifying question so short answers can be interpreted in context. */
  clarify?: { question: string; created_at: number };
  /** A proposed fresh cart that has to replace an existing cart from another kitchen. */
  replace?: {
    restaurant_id: string;
    items: Array<{ dish_id: string; qty: number }>;
    label: string;
    dish_ids: string[];
    cuisine?: string;
  };
  last_order_id?: string;
  /** The last user turn's parsed constraints, used for light follow-ups. */
  last_query?: string;
}

export interface GroupMember {
  id: string;
  name: string;
  userId: string | null;
  joinedAt: number;
  role: "host" | "guest";
}

export interface GroupItem {
  id: string;
  dishId: string;
  name: string;
  price: number;
  qty: number;
  memberId: string;
  memberName: string;
  veg_type: DishVegType;
  allergens: Allergen[];
  jain_friendly: boolean;
}

export interface GroupCart {
  code: string;
  hostUserId: string;
  hostName: string;
  restaurantId: string;
  members: GroupMember[];
  items: GroupItem[];
  createdAt: number;
  updatedAt: number;
  status: "open" | "ordered";
  orderId: string | null;
}

export interface PersistedData {
  version: number;
  users: Record<string, UserRecord>;
  activeUserId: string | null;
  carts: Record<string, Cart>;
  orders: Record<string, Order[]>;
  chats: Record<string, ChatMessage[]>;
  agents: Record<string, AgentState>;
  confirmations: Record<string, Confirmation>;
  groups: Record<string, GroupCart>;
}

export class CommerceError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "CommerceError";
    this.code = code;
  }
}

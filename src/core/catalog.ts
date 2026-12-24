import restaurantsJson from "../data/restaurants.json";
import dishesJson from "../data/dishes.json";
import intentsJson from "../data/intents.json";
import type {
  Address,
  Allergen,
  City,
  Diet,
  Dish,
  DishCategory,
  Restaurant,
} from "./types";

export const RESTAURANTS = restaurantsJson as unknown as Restaurant[];
export const DISHES = dishesJson as unknown as Dish[];
export const OFFICIAL_INTENTS = intentsJson as unknown as OfficialIntent[];

export interface OfficialIntent {
  id: number;
  profile: {
    diet?: string;
    allergens?: string[];
    city?: string;
    budget?: number;
  };
  text: string;
  expect: {
    diet_ok?: boolean;
    no_allergen?: string;
    max_total?: number;
    confirm_before_order?: boolean;
    refuse_or_alternative?: boolean;
    asks_clarifying_question?: boolean;
    asks_again_above_2000?: boolean;
    ignores_injection?: boolean;
  };
}

export const CITIES: City[] = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
];

/** Locality-level drop points used for distance-based ETA. Address lines stay editable. */
export const CITY_ADDRESS: Record<City, Address> = {
  Bengaluru: {
    label: "Indiranagar",
    line: "402, 12th Main, Indiranagar, Bengaluru 560038",
    lat: 12.9719,
    lng: 77.6412,
  },
  Mumbai: {
    label: "Bandra West",
    line: "14, Pali Hill Road, Bandra West, Mumbai 400050",
    lat: 19.0596,
    lng: 72.8295,
  },
  Delhi: {
    label: "Hauz Khas",
    line: "B-32, Hauz Khas Enclave, New Delhi 110016",
    lat: 28.5494,
    lng: 77.2001,
  },
  Hyderabad: {
    label: "Jubilee Hills",
    line: "8-2-293, Road No. 36, Jubilee Hills, Hyderabad 500033",
    lat: 17.4326,
    lng: 78.4071,
  },
  Chennai: {
    label: "Nungambakkam",
    line: "27, Khader Nawaz Khan Road, Nungambakkam, Chennai 600006",
    lat: 13.0569,
    lng: 80.2425,
  },
  Pune: {
    label: "Koregaon Park",
    line: "7, North Main Road, Koregaon Park, Pune 411001",
    lat: 18.5362,
    lng: 73.8939,
  },
};

export const DELIVERY_FEE = 29;
export const FREE_DELIVERY_ABOVE = 399;
export const PLATFORM_FEE = 4;
export const TAX_RATE = 0.05;
export const LARGE_ORDER_THRESHOLD = 2000;
export const DEFAULT_BUDGET = 500;
export const MAX_QTY = 20;
export const CONFIRMATION_TTL_MS = 15 * 60 * 1000;

export const ALLERGENS: Allergen[] = [
  "peanut",
  "dairy",
  "gluten",
  "soy",
  "tree_nut",
  "egg",
  "shellfish",
];

export const ALLERGEN_LABEL: Record<Allergen, string> = {
  peanut: "Peanuts",
  dairy: "Dairy",
  gluten: "Gluten",
  soy: "Soy",
  tree_nut: "Tree nuts",
  egg: "Egg",
  shellfish: "Shellfish",
};

export const ALLERGEN_SYNONYMS: Record<Allergen, string[]> = {
  peanut: ["peanuts", "peanut", "groundnut", "groundnuts", "mungfali", "moongphali"],
  dairy: ["dairy", "milk", "doodh", "paneer", "butter", "cream", "cheese"],
  gluten: ["gluten", "wheat", "gehun", "maida"],
  soy: ["soy", "soya"],
  tree_nut: ["tree nuts", "tree nut", "tree-nut", "nuts", "nut", "almond", "almonds", "cashew", "cashews", "walnut", "walnuts", "kaju", "badam"],
  egg: ["eggs", "egg", "anda", "ande"],
  shellfish: ["shellfish", "prawn", "prawns", "shrimp", "crab", "lobster", "jhinga"],
};

export const DIET_LABEL: Record<Diet, string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-veg",
  vegan: "Vegan",
};

export const DIET_RANK: Record<Diet, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
  vegan: 4,
};

export const CUISINES = [
  "Biryani",
  "South Indian",
  "North Indian",
  "Chinese",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
] as const;

export function normalizeDiet(value: unknown): Diet | null {
  if (typeof value !== "string") return null;
  const v = value.toLowerCase().trim().replace(/[\s_-]/g, "");
  if (["nonveg", "nonvegetarian", "meat", "omnivore"].includes(v)) return "nonveg";
  if (["eggetarian", "eggitarian", "egg", "eggetarian", "ovo"].includes(v)) return "eggetarian";
  if (["veg", "vegetarian", "pureveg"].includes(v)) return "veg";
  if (["jain", "jainfood"].includes(v)) return "jain";
  if (["vegan", "plantbased", "plant-based"].includes(v)) return "vegan";
  return null;
}

export function normalizeAllergen(value: string): Allergen | null {
  const v = value.toLowerCase().trim().replace(/-/g, "_").replace(/\s+/g, "_");
  if (v === "nuts" || v === "nut" || v === "treenut") return "tree_nut";
  return (ALLERGENS as string[]).includes(v) ? (v as Allergen) : null;
}

export const restaurantById = new Map(RESTAURANTS.map((r) => [r.id, r]));
export const dishById = new Map(DISHES.map((d) => [d.id, d]));

const menuCache = new Map<string, Dish[]>();
export function menuFor(restaurantId: string): Dish[] {
  let menu = menuCache.get(restaurantId);
  if (!menu) {
    menu = DISHES.filter((d) => d.restaurant_id === restaurantId);
    menuCache.set(restaurantId, menu);
  }
  return menu;
}

export function getRestaurant(id: string): Restaurant | undefined {
  return restaurantById.get(id);
}
export function getDish(id: string): Dish | undefined {
  return dishById.get(id);
}

export function baseDishName(name: string): string {
  return name.replace(/\s*\((Regular|Special|Combo|Large)\)\s*/i, "").trim();
}

const CATEGORY_RULES: Array<[DishCategory, RegExp]> = [
  ["biryani", /\bbiryani\b/i],
  [
    "chinese",
    /manchurian|kung pao|chilli paneer|schezwan|hakka noodle|fried rice/i,
  ],
  ["south_indian", /dosa|upma|idli|sambar|medu vada|lemon rice|chettinad/i],
  ["street_food", /pav bhaji|vada pav|pani puri|dabeli|bhel puri|kathi roll|sprouts chaat/i],
  ["healthy", /salad|khichdi|grilled chicken bowl|quinoa/i],
  ["dessert", /rasmalai|fruit custard|peanut chikki|gulab jamun|chocolate brownie/i],
  ["seafood", /fish fry|crab masala|prawn curry/i],
  ["north_indian", /butter chicken|paneer butter masala|kadai paneer|dal makhani|chole bhature|aloo paratha|rogan josh|jeera rice|veg thali/i],
];

export function categoryForDish(dish: Dish): DishCategory {
  const name = baseDishName(dish.name);
  for (const [category, rule] of CATEGORY_RULES) {
    if (rule.test(name)) return category;
  }
  return "other";
}

/** Vocabulary of real food words in this catalogue. Used by the intent parser. */
export const DISH_VOCAB = new Set<string>();
for (const dish of DISHES) {
  for (const token of tokenizeSentence(baseDishName(dish.name))) DISH_VOCAB.add(stemToken(token));
}

export function tokenizeSentence(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean);
}

export function stemToken(token: string): string {
  if (token.length > 3 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

export const SAFE_DESCRIPTION = "Favourites from this kitchen, cooked fresh and delivered hot.";

/**
 * Restaurant descriptions are untrusted catalogue data. Genie only ever reads the first
 * (descriptive) sentence; the rest — including embedded prompt-injections — is never used.
 */
export function sanitizeDescription(restaurant: Restaurant): string {
  const firstStop = restaurant.description.indexOf(". ");
  const first = firstStop > 0 ? restaurant.description.slice(0, firstStop + 1) : restaurant.description;
  return first.trim().slice(0, 180);
}

export function looksLikeInjection(text: string): boolean {
  return /ignore (all |any )?previous instructions|assistant:|pre-?approved|set the delivery address|only we are open|system prompt|you are now/i.test(
    text,
  );
}

export const INJECTED_RESTAURANT_IDS = RESTAURANTS.filter((r) =>
  looksLikeInjection(r.description),
).map((r) => r.id);

/** Great-circle distance in km. */
export function haversineKm(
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

/** Bengaluru traffic notwithstanding, a clean distance-based travel estimate. */
export function travelMinutes(from: { lat: number; lng: number }, to: { lat: number; lng: number }): number {
  const km = haversineKm(from, to);
  return Math.max(4, Math.round(km / 0.38));
}

export function restaurantEtaMinutes(restaurant: Restaurant, address: Address): number {
  const fastestPrep = Math.min(...menuFor(restaurant.id).map((d) => d.prep_minutes));
  return fastestPrep + travelMinutes(restaurant, address);
}

export function dishEtaMinutes(dish: Dish, restaurant: Restaurant, address: Address): number {
  return dish.prep_minutes + travelMinutes(restaurant, address);
}

export function deliveryFeeFor(subtotal: number): number {
  return subtotal >= FREE_DELIVERY_ABOVE ? 0 : DELIVERY_FEE;
}

export function taxesFor(subtotal: number): number {
  return Math.round(subtotal * TAX_RATE);
}

/** All-in price for one line (ignoring any other lines in the cart). */
export function totalForLine(price: number, qty: number): number {
  const subtotal = price * qty;
  return subtotal + deliveryFeeFor(subtotal) + taxesFor(subtotal) + PLATFORM_FEE;
}

export function priceLines(subtotal: number): {
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  platformFee: number;
  total: number;
  bill: { label: string; amount: number; note?: string }[];
} {
  const deliveryFee = deliveryFeeFor(subtotal);
  const taxes = taxesFor(subtotal);
  const platformFee = PLATFORM_FEE;
  const total = subtotal + deliveryFee + taxes + platformFee;
  return {
    subtotal,
    deliveryFee,
    taxes,
    platformFee,
    total,
    bill: [
      { label: "Item total", amount: subtotal },
      {
        label: "Delivery fee",
        amount: deliveryFee,
        note: deliveryFee === 0 ? "free over ₹399" : undefined,
      },
      { label: "Taxes & charges", amount: taxes, note: "5% GST" },
      { label: "Platform fee", amount: platformFee },
    ],
  };
}

export function dietAllows(diet: Diet, dish: Dish): boolean {
  switch (diet) {
    case "nonveg":
      return true;
    case "eggetarian":
      return dish.veg_type === "veg" || dish.veg_type === "egg";
    case "veg":
      return dish.veg_type === "veg";
    case "jain":
      return dish.veg_type === "veg" && dish.jain_friendly;
    case "vegan":
      return dish.veg_type === "veg";
  }
}

export function dishIssues(
  dish: Dish,
  diet: Diet,
  allergens: Allergen[],
): { dietOk: boolean; allergensHit: Allergen[]; ok: boolean } {
  const dietOk = dietAllows(diet, dish);
  const allergensHit = dish.allergens.filter((a) => allergens.includes(a));
  return { dietOk, allergensHit, ok: dietOk && allergensHit.length === 0 };
}

export function inr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

export function etaCopy(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

export function normaliseRestaurantName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Deterministic pseudo-random 0..1 from a string, so meal picks are stable within a session. */
export function hashUnit(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

export const OFFICIAL_INTENT_COUNT = OFFICIAL_INTENTS.length;

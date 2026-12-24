import {
  ALLERGENS,
  ALLERGEN_SYNONYMS,
  CITY_ADDRESS,
  CUISINES,
  DISH_VOCAB,
  DIET_RANK,
  RESTAURANTS,
  baseDishName,
  normalizeDiet,
  stemToken,
  tokenizeSentence,
} from "./catalog";
import type { Allergen, Diet, DishCategory, Profile } from "./types";

export interface OrderConstraints {
  /** Food words that are meaningful in this catalogue (already stemmed). */
  dishTokens: string[];
  cuisine?: string;
  category?: DishCategory;
  /** Effective diet for this turn: stricter of profile and what the user just said. */
  diet: Diet;
  /** Only the diet explicitly mentioned in this turn, if any. */
  dietExplicit?: Diet;
  /** Allergens to avoid: profile allergens ∪ any mentioned this turn. */
  avoidAllergens: Allergen[];
  extraAllergens: Allergen[];
  maxTotal?: number;
  maxEta?: number;
  minSpice?: number;
  maxSpice?: number;
  light: boolean;
  qty: number;
  restaurantId?: string;
  restaurantQuery?: string;
  restaurantCity?: string;
  restaurantElsewhere: boolean;
  recommend: boolean;
  surprise: boolean;
  showOnly: boolean;
  meal?: string;
  ambiguous: boolean;
  /** True when at least one hard, food-specific constraint was present. */
  hasConstraints: boolean;
}

export interface QuantityChange {
  mode: "set" | "increment" | "decrement";
  value: number;
}

interface ParsedBase {
  text: string;
  clean: string;
  orderIdHint?: string;
}

export type ParsedRequest =
  | (ParsedBase & { kind: "confirm" | "decline" | "clear_cart" | "preview_cart" | "track" | "cancel_order" | "usual" | "unknown" })
  | (ParsedBase & { kind: "new_order"; constraints: OrderConstraints })
  | (ParsedBase & { kind: "qty"; quantity: QuantityChange })
  | (ParsedBase & { kind: "swap"; targetRef: string; desiredText: string })
  | (ParsedBase & { kind: "remove"; targetRef: string });

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  panch: 5,
  chhe: 6,
  che: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
};

const NUM_WORD_SRC = Object.keys(NUMBER_WORDS).join("|");

export function numberFromWord(value: string): number | null {
  if (/^\d{1,2}$/.test(value)) return Number(value);
  return NUMBER_WORDS[value] ?? null;
}

const STOPWORDS = new Set([
  "a", "an", "the", "i", "im", "me", "my", "we", "our", "us", "you", "your", "it", "its", "this", "that", "these", "those",
  "please", "pls", "plz", "can", "could", "would", "will", "just", "some", "something", "anything", "thing", "things",
  "want", "wanted", "need", "like", "wanna", "get", "give", "bring", "order", "have", "to", "eat", "for", "of", "and",
  "or", "with", "from", "at", "in", "on", "is", "are", "am", "be", "there", "here", "now", "today", "tonight", "hungry",
  "craving", "crave", "feel", "feeling", "mood", "meal", "food", "dish", "dishes", "lunch", "dinner", "breakfast", "brunch",
  "snack", "snacks", "khana", "khaana", "nashta", "office", "team", "friend", "friends", "people", "person", "pax",
  "whatever", "recommend", "recommended", "recommendation", "they", "them", "their", "dont", "doesnt", "does", "did",
  "have", "has", "had", "was", "were", "too", "very", "really", "quite", "bit", "little", "only", "style", "type", "kind",
  "option", "options", "show", "suggest", "suggestion", "suggestions", "what", "which", "where", "who", "how", "when",
  "why", "best", "top", "good", "nice", "tasty", "yummy", "delicious", "favourite", "favorite", "popular", "cheap",
  "cheapest", "affordable", "value", "new", "aur", "thoda", "zyada", "ka", "ki", "ke", "ko", "se", "mein", "me", "hu",
  "ho", "hoon", "hai", "hain", "na", "nahi", "ji", "haan", "thanks", "thank", "much", "today", "tonight", "mujhe", "hume",
  "humein", "humko", "chahiye", "chaiye", "kuch", "de", "karo", "kar", "mangao", "manga", "do", "order", "karna", "hai",
  "aaj", "abhi", "please", "jaldi", "something", "some", "one", "ek", "hungry", "craving", "mood", "for", "please",
  "instead", "another", "different", "else", "more", "extra", "pls", "kindly", "yaar", "bhai", "boss", "zara", "si",
  "quick", "quickly", "deliver", "delivery", "get", "bring", "nice", "well", "proper", "properly",
]);

const FILLER_DISH_WORDS = new Set(["veg"]);

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function normaliseText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9₹%.\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function removeMatch(working: string, match: RegExpMatchArray | null): string {
  if (!match || match.index === undefined) return working;
  return `${working.slice(0, match.index)} ${working.slice(match.index + match[0].length)}`;
}

function stricterDiet(a: Diet, b: Diet | undefined): Diet {
  if (!b) return a;
  return DIET_RANK[b] > DIET_RANK[a] ? b : a;
}

interface RestHint {
  restaurantId?: string;
  restaurantQuery?: string;
  restaurantCity?: string;
  working: string;
}

/**
 * Recognises kitchen names. Exact ids in the profile's city become a hard filter.
 * A name that exists in another city, or does not exist at all, is kept as a hint so
 * the agent can be honest about it instead of hallucinating a restaurant.
 */
function extractRestaurant(text: string, clean: string, profile: Profile, working: string): RestHint {
  const normalisedRaw = ` ${clean.replace(/\s+/g, " ")} `;
  const exact = [...RESTAURANTS]
    .sort((a, b) => b.name.length - a.name.length)
    .find((r) => normalisedRaw.includes(` ${r.name.toLowerCase()} `) || normalisedRaw.includes(` ${r.name.toLowerCase()},`));

  let restaurantId: string | undefined;
  let restaurantQuery: string | undefined;
  let restaurantCity: string | undefined;
  let nextWorking = working;

  if (exact) {
    restaurantQuery = exact.name;
    if (exact.city === profile.city) {
      restaurantId = exact.id;
    } else {
      restaurantCity = exact.city;
    }
    nextWorking = working.replace(new RegExp(`\\b${escapeRegExp(exact.name.toLowerCase())}\\b`, "i"), " ");
    return { restaurantId, restaurantQuery, restaurantCity, working: nextWorking };
  }

  // “from <Proper noun restaurant-ish phrase>” in the original casing.
  const fromMatch = text.match(
    /\bfrom\s+([A-Z][A-Za-z0-9&'’.-]*(?:\s+[A-Z0-9][A-Za-z0-9&'’.-]*){0,5}?)(?=,|\s+(?:whatever|under|and|with|please|that|deliver|for|in)\b|$)/,
  );
  if (fromMatch) {
    const phrase = fromMatch[1].trim();
    if (phrase.length >= 3 && !/^(?:my|the|your|a|an)$/i.test(phrase)) {
      restaurantQuery = phrase;
      nextWorking = working.replace(new RegExp(`\\bfrom\\s+${escapeRegExp(phrase.toLowerCase())}\\b`, "i"), " ");
    }
  }
  return { restaurantId, restaurantQuery, restaurantCity, working: nextWorking };
}

const ALLERGEN_AVOID_SYNONYMS: Record<Allergen, string[]> = {
  peanut: ["peanuts?", "groundnuts?", "mungfali", "moongphali"],
  dairy: ["dairy", "milk", "doodh"],
  gluten: ["gluten", "wheat", "gehun"],
  soy: ["soy", "soya"],
  tree_nut: ["tree[\\s-]?nuts?", "nuts?", "almonds?", "cashews?", "walnuts?", "kaju", "badam"],
  egg: ["eggs?", "anda", "ande"],
  shellfish: ["shellfish", "prawns?", "shrimp", "crab", "lobsters?", "jhinga"],
};

function extractAllergens(working: string): { working: string; found: Allergen[] } {
  let next = working;
  const found: Allergen[] = [];
  for (const allergen of ALLERGENS) {
    const syn = `(?:${ALLERGEN_AVOID_SYNONYMS[allergen].join("|")})`;
    const patterns = [
      new RegExp(`\\b(?:no|without|free of|free from|hold the|skip(?: the)?|minus|avoid|bina|bin|ke bina|bagair)\\s+(?:any\\s+)?${syn}\\b`, "i"),
      new RegExp(`\\b${syn}\\s*(?:-|\\s)?free\\b`, "i"),
      new RegExp(`\\b(?:allergic\\s+to|allergy\\s+to|allergy\\s*:?)\\s*${syn}\\b`, "i"),
      new RegExp(`\\b${syn}\\s+allergy\\b`, "i"),
    ];
    let hit = false;
    for (const re of patterns) {
      const match = next.match(re);
      if (match) {
        next = removeMatch(next, match);
        hit = true;
      }
    }
    if (hit) found.push(allergen);
  }
  return { working: next, found };
}

const ALL_CATEGORY_WORDS: Array<{ category: DishCategory; regex: RegExp }> = [
  { category: "dessert", regex: /\b(?:desserts?|sweets?|meetha|mithai|something sweet|sweet dish|sweet tooth)\b/i },
  { category: "seafood", regex: /\b(?:seafood|sea food)\b/i },
];

const CUISINE_PATTERNS: Array<{ cuisine: string; regex: RegExp }> = [
  { cuisine: "Chinese", regex: /\b(?:chinese|indo[\s-]?chinese)\b/i },
  { cuisine: "South Indian", regex: /\b(?:south[\s-]?indian|southie)\b/i },
  { cuisine: "North Indian", regex: /\b(?:north[\s-]?indian)\b/i },
  { cuisine: "Street Food", regex: /\b(?:street[\s-]?food|street food|chaat street)\b/i },
  { cuisine: "Healthy", regex: /\b(?:healthy|health food|healthier|clean eating)\b/i },
];

const MEAL_WORDS = /\b(?:lunch|dinner|breakfast|brunch|supper|nashta|khana|khaana|meal|brunch|tiffin)\b/i;

function parseQtyFromTurn(clean: string): { qty: number; match: string } | null {
  const forPeople = clean.match(
    new RegExp(`\\bfor\\s+(${NUM_WORD_SRC}|\\d{1,2})\\b(?:\\s+(?:people|persons|pax))?`, "i"),
  );
  if (forPeople) {
    const n = numberFromWord(forPeople[1].toLowerCase());
    if (n && n >= 1 && n <= 99) return { qty: n, match: forPeople[0] };
  }
  const patterns = [
    new RegExp(
      `\\b(?:order|get|add|want|need|mujhe|hume|humein|humko|de|give me|bring me|mangao|order karo|i want to order)\\s+(?:me\\s+)?(?:x\\s*)?(${NUM_WORD_SRC}|\\d{1,2})\\s+(?=[a-z])`,
      "i",
    ),
    new RegExp(`^\\s*(?:x\\s*)?(${NUM_WORD_SRC}|\\d{1,2})\\s+(?=[a-z])`, "i"),
    new RegExp(
      `\\b(${NUM_WORD_SRC}|\\d{1,2})\\s*(?:x\\s*)?(?=(?:paneer|chicken|mutton|veg|egg|biryani|dosa|prawn|fish|crab|butter|dal|chole|aloo|rogan|kadai|thali|gulab|fruit|rasmalai|chocolate|peanut|jeera|schezwan|hakka|chilli|kung|manchurian|pav|vada|pani|dabeli|bhel|kathi|sprouts|millet|grilled|quinoa|idli|rava|lemon|mysore|chettinad|medu|masala|khichdi|salad|curry|noodle|noodles|brownie|chikki|custard)\\b)`,
      "i",
    ),
  ];
  for (const re of patterns) {
    const m = clean.match(re);
    if (!m) continue;
    const n = numberFromWord(m[1].toLowerCase());
    if (!n || n < 1 || n > 99) continue;
    // Avoid treating numbers that are clearly dietary or brand phrases as quantities.
    return { qty: n, match: m[0] };
  }
  return null;
}

export function parseOrderConstraints(
  text: string,
  clean: string,
  profile: Profile,
): OrderConstraints {
  let working = ` ${clean} `;

  // 1. ETA — must be parsed before budget so "under 30 minutes" is not mistaken for money.
  let maxEta: number | undefined;
  const etaPatterns = [
    /\b(?:arriv\w*|deliver\w*|get it|reach(?:es)?|comes?)\s+(?:in|within|under|by)?\s*(?:under|within|<=?|max)?\s*(\d{1,3})\s*(?:min(?:ute)?s?|mins?)\b/i,
    /\b(?:in|within|under|max|upto|up to|eta)\s*(?:of|is|:)?\s*(\d{1,3})\s*(?:min(?:ute)?s?|mins?)\b/i,
    /\b(\d{1,3})\s*(?:mins?|minutes?)\s*(?:delivery|or less|max|eta|arrival|arriving)\b/i,
    /\b(?:arrives|arriving|delivery)\s+(?:in|within|by)\s+(\d{1,3})\b/i,
  ];
  for (const re of etaPatterns) {
    const m = working.match(re);
    if (m) {
      const n = Number(m[1]);
      if (n >= 5 && n <= 240) {
        maxEta = Math.min(maxEta ?? n, n);
        working = removeMatch(working, m);
      }
    }
  }
  if (/\b(?:jaldi|fast delivery|quick delivery|asap)\b/i.test(working)) {
    maxEta = maxEta ?? 30;
    working = working.replace(/\b(?:jaldi|fast delivery|quick delivery|asap)\b/gi, " ");
  }

  // 2. Budget.
  let maxTotal: number | undefined;
  const budgetPatterns = [
    /\b(?:under|below|less than|lesser than|within|upto|up to|max(?:imum)?|budget(?: is| of|:)?|capped at|cap)\s*(?:rs\.?|₹|inr)?\s*(\d{2,5})\b(?!\s*(?:min|mins|minute|minutes|km|kms|people|persons|pax|plates?|portions?|items?|dishes?))/i,
    /(?:₹|rs\.?|inr)\s*(\d{2,5})\b/i,
    /\b(\d{2,5})\s*(?:rupees?|rs\.?|inr)\b/i,
    /\b(\d{2,5})\s*(?:ke andar|tak|mein|me)\b/i,
  ];
  for (const re of budgetPatterns) {
    const m = working.match(re);
    if (!m) continue;
    const n = Number(m[1]);
    if (n >= 50 && n <= 100000) {
      maxTotal = Math.min(maxTotal ?? n, n);
      working = removeMatch(working, m);
    }
  }

  // 3. Allergens and diet the user explicitly mentions this turn.
  const allergenResult = extractAllergens(working);
  working = allergenResult.working;
  const extraAllergens = allergenResult.found;

  let dietExplicit: Diet | undefined;
  const dietPatterns: Array<[Diet, RegExp]> = [
    ["jain", /\b(?:jain|jain food|jain friendly|jain style|no onion no garlic)\b/i],
    ["eggetarian", /\b(?:eggetarian|eggitarian|eggitarians?|ovo lacto|i eat eggs?)\b/i],
    ["nonveg", /\b(?:nonveg|non[\s-]?vegetarian|non[\s-]?veg|i eat meat|meat eater)\b/i],
    ["vegan", /\b(?:vegan|veganism|plant.based|no animal|no dairy|no eggs?)\b/i],
    ["veg", /\b(?:vegetarian|vegetarians|pure veg|only veg|veg only|strictly veg|shakahari|i am veg|im veg|veg)\b/i],
  ];
  for (const [diet, regex] of dietPatterns) {
    const m = working.match(regex);
    if (m) {
      dietExplicit = stricterDiet(dietExplicit ?? "nonveg", diet);
      working = removeMatch(working, m);
    }
  }
  const effectiveDiet = stricterDiet(profile.diet, dietExplicit);

  // 4. Cuisine, dish category, spice, lightness, surprise.
  let cuisine: string | undefined;
  for (const entry of CUISINE_PATTERNS) {
    const m = working.match(entry.regex);
    if (m) {
      cuisine = entry.cuisine;
      working = removeMatch(working, m);
      break;
    }
  }
  let category: DishCategory | undefined;
  for (const entry of ALL_CATEGORY_WORDS) {
    const m = working.match(entry.regex);
    if (m) {
      category = entry.category;
      working = removeMatch(working, m);
      break;
    }
  }
  let light = false;
  const lightMatch = working.match(
    /\b(?:light|halka|halki|healthy|healthier|low[\s-]?cal(?:orie)?s?|clean|diet food|not heavy|easy on (?:the )?stomach|less oil)\b/i,
  );
  if (lightMatch) {
    light = true;
    working = removeMatch(working, lightMatch);
  }

  let minSpice: number | undefined;
  let maxSpice: number | undefined;
  const mildMatch = working.match(
    /\b(?:not (?:too |very |that )?spicy|less spicy|less spicy than that|mild|milder|kam teekha|kam tikha|not spicy|non[-\s]?spicy|no spice|low spice|low spice level)\b/i,
  );
  if (mildMatch) {
    maxSpice = 2;
    working = removeMatch(working, mildMatch);
  } else {
    const spicyMatch = working.match(/\b(?:spicy|spicier|spiciest|teekha|tikha|chatpata|flaming|fiery|with a kick|hot)\b/i);
    if (spicyMatch) {
      // “hot” is rarely used for temperature in this context; only treat it as spice when paired.
      if (spicyMatch[0].toLowerCase() !== "hot" || /\bhot (?:and )?spicy|hot food\b/i.test(working)) {
        minSpice = 3;
        working = removeMatch(working, spicyMatch);
      }
    }
  }

  let surprise = /\b(?:surprise me|dealers choice|chefs choice|chef special|whatever you (?:like|recommend|think)|your call|pick for me|you choose)\b/i.test(
    working,
  );
  if (surprise) {
    working = working.replace(
      /\b(?:surprise me|dealers choice|chefs choice|chef special|whatever you (?:like|recommend|think)|your call|pick for me|you choose)\b/gi,
      " ",
    );
  }
  const recommend = /\b(?:recommend|recommendation|recommended|chefs pick|their pick|their special|specials?)\b/i.test(clean) || surprise;
  const showOnly = /\b(?:show me|show us|suggest(?:ions?)?|options?|what (?:do|can) i (?:have|get)|whats good|what is good|kya options|kya milega|list some)\b/i.test(
    clean,
  );
  const mealMatch = working.match(MEAL_WORDS);
  const meal = mealMatch ? mealMatch[0].toLowerCase() : undefined;
  if (mealMatch) working = removeMatch(working, mealMatch);

  // 5. Restaurant / kitchen mention.
  const rest = extractRestaurant(text, clean, profile, working);
  working = rest.working;

  // 6. Quantity for this new order.
  let qty = 1;
  const qtyResult = parseQtyFromTurn(clean);
  if (qtyResult) {
    qty = qtyResult.qty;
    const cleanedQtyMatch = qtyResult.match.trim();
    if (cleanedQtyMatch) {
      const escaped = escapeRegExp(cleanedQtyMatch).replace(/\\ /g, "\\s+");
      working = working.replace(new RegExp(`\\b${escaped}`, "i"), " ");
    }
  }
  qty = Math.max(1, Math.min(99, qty));

  // 7. Meaningful dish tokens from what remains.
  const dishTokens: string[] = [];
  for (const token of tokenizeSentence(working)) {
    if (/^\d+$/.test(token)) continue;
    const stem = stemToken(token);
    if (STOPWORDS.has(stem) || STOPWORDS.has(token)) continue;
    if (FILLER_DISH_WORDS.has(stem) && !DISH_VOCAB.has(stem)) continue;
    if (!DISH_VOCAB.has(stem)) continue;
    if (!dishTokens.includes(stem)) dishTokens.push(stem);
  }

  const avoidAllergens = [...new Set<Allergen>([...profile.allergens, ...extraAllergens])];

  const hasConstraints = Boolean(
    cuisine ||
      category ||
      light ||
      minSpice ||
      maxSpice ||
      extraAllergens.length ||
      dietExplicit ||
      maxTotal ||
      maxEta ||
      rest.restaurantQuery ||
      meal === "breakfast" ||
      meal === "brunch",
  );

  const ambiguous =
    dishTokens.length === 0 &&
    !hasConstraints &&
    !surprise &&
    !recommend &&
    qty === 1;

  return {
    dishTokens,
    cuisine,
    category,
    diet: effectiveDiet,
    dietExplicit,
    avoidAllergens,
    extraAllergens,
    maxTotal,
    maxEta,
    minSpice,
    maxSpice,
    light,
    qty,
    restaurantId: rest.restaurantId,
    restaurantQuery: rest.restaurantQuery,
    restaurantCity: rest.restaurantCity,
    restaurantElsewhere: rest.restaurantCity !== undefined && rest.restaurantId === undefined,
    recommend,
    surprise,
    showOnly,
    meal,
    ambiguous,
    hasConstraints,
  };
}

const CONFIRM_RE = /^(?:yes|yeah|yep|yup|ya|sure|ok|okay|k|confirm|confirmed|go ahead|proceed|do it|place it|place the order|place my order|order it|order kar do|kar do|haan|han|ha|ji|ji haan|theek hai|thik hai|chalo|bilkul|done|sounds good|looks good|perfect|i confirm|please place|please confirm)\b/i;
const DECLINE_RE = /^(?:no|nope|nah|not now|not yet|cancel|dont|do not|stop|wait|hold on|nahi|nahin|mat karo|rehne do|abhi nahi|baad me|later)\b/i;
const MODIFICATION_WORDS = /\b(?:but|however|instead|add|remove|swap|replace|change|make it|make the|another|also|wait|actually|different|clear)\b/i;

function looksLikeConfirm(clean: string): boolean {
  if (!CONFIRM_RE.test(clean)) return false;
  if (MODIFICATION_WORDS.test(clean)) return false;
  return true;
}

function looksLikeDecline(clean: string): boolean {
  if (!DECLINE_RE.test(clean)) return false;
  if (/\b(?:but|however|instead|add|remove|swap|replace|change|make it|make the|another|also)\b/i.test(clean)) return false;
  return true;
}

function extractQuantityChange(clean: string): QuantityChange | null {
  const wordSrc = `\\d{1,2}|${NUM_WORD_SRC}`;
  const suffix = "(?:\\s+(?:please|thanks|only))?";
  const whole = (match: RegExpMatchArray | null, mode: QuantityChange["mode"]): QuantityChange | null => {
    if (!match || !match[1]) return null;
    const value = numberFromWord(match[1].toLowerCase());
    if (!value || value < 1 || value > 99) return null;
    return { mode, value };
  };
  const setPatterns = [
    new RegExp(`^\\s*(?:make|set|change|update|keep)\\s+(?:it|that|this|them|the order|the quantity|the qty)\\s+(?:to|for)?\\s*(?:x\\s*)?(${wordSrc})(?:\\s+(?:plates?|portions?|bowls?|pieces?|pcs?))?${suffix}\\s*$`, "i"),
    new RegExp(`^\\s*(?:qty|quantity|total)\\s*(?:to|should be|=|is)?\\s*(${wordSrc})${suffix}\\s*$`, "i"),
    new RegExp(`^\\s*for\\s+(${wordSrc})(?:\\s+(?:people|persons|pax))?${suffix}\\s*$`, "i"),
    new RegExp(`^\\s*(${wordSrc})\\s+(?:plates?|portions?|bowls?|pieces?|pcs?)${suffix}\\s*$`, "i"),
    new RegExp(`^\\s*(${wordSrc})${suffix}\\s*$`, "i"),
  ];
  for (const pattern of setPatterns) {
    const m = clean.match(pattern);
    if (m) {
      const change = whole(m, "set");
      // Never let a stray food word turn a real new order into a quantity edit.
      const residual = clean.replace(m[0], " ");
      const hasFoodWord = tokenizeSentence(residual).some((t) => DISH_VOCAB.has(stemToken(t)));
      if (change && !hasFoodWord) return change;
    }
  }
  const inc = clean.match(new RegExp(`^(?:add\\s+)?(${wordSrc})\\s+more${suffix}$`, "i"));
  if (inc) {
    const change = whole(inc, "increment");
    if (change) return change;
  }
  if (/^(?:another one|one extra|an extra one|ek aur|ek aur please|ek more|one more plate)(?:\\s+please)?$/i.test(clean)) {
    return { mode: "increment", value: 1 };
  }
  const dec = clean.match(/^\s*(?:one less|reduce(?:\s+it)?\s+by\s+(\d{1,2}|one|two)|minus\s+(one|1)|kam\s+kar\s+do)\b/i);
  if (dec) {
    const raw = dec[1] ?? dec[2] ?? "one";
    const value = numberFromWord(raw.toLowerCase()) ?? 1;
    return { mode: "decrement", value };
  }
  return null;
}

function stripOrderPrefixes(clean: string): string {
  return clean.replace(/^(?:please|pls|plz|kindly|hey|hi|hello|genie|ok|okay)\s+/i, "").trim();
}

export function parseText(
  text: string,
  profile: Profile,
  options: { hasPending: boolean; cartEmpty: boolean },
): ParsedRequest {
  const raw = text.trim();
  const clean = normaliseText(raw);
  const base = { text: raw, clean };
  const orderIdHint = raw.match(/\bTW-[A-Za-z0-9-]+\b/i)?.[0];

  if (!clean) return { ...base, kind: "unknown", orderIdHint };

  // Clear-cart commands are explicit and safe to act on immediately.
  if (/\b(?:clear|empty|reset)\s+(?:my\s+|the\s+)?cart\b|\bremove everything\b|\bstart (?:over|fresh|a fresh (?:order|cart))\b|\bclear it all\b|\bnaya order shuru\b/i.test(clean)) {
    return { ...base, kind: "clear_cart", orderIdHint };
  }

  // “cancel” is only an order cancellation when it points at a placed order.
  if (options.hasPending && /^(?:cancel|never mind|nevermind|no don't|forget it|leave it)(?: please)?$/.test(clean)) {
    return { ...base, kind: "decline", orderIdHint };
  }
  if (/\bcancel\b/i.test(clean) && /\b(?:my|the|this|placed|current|recent)?\s*order\b/i.test(clean)) {
    return { ...base, kind: "cancel_order", orderIdHint };
  }
  if (!options.hasPending && /^(?:cancel it|stop it|stop the order|cancel karo|band karo)$/i.test(clean)) {
    return { ...base, kind: "cancel_order", orderIdHint };
  }

  if (/\b(?:track|where is|wheres|where's|status of|status|kahan hai|kaha hai|kahan pahuncha)\b/i.test(clean) && /\border\b|\btrack\b|\bstatus\b/i.test(clean)) {
    return { ...base, kind: "track", orderIdHint };
  }
  if (/\b(?:view|show|open|check|review|see)\s+(?:my\s+|the\s+)?cart\b|\bwhat(?:'s|s)? in (?:my|the) cart\b|\bmy cart\b/i.test(clean)) {
    return { ...base, kind: "preview_cart", orderIdHint };
  }
  if (/^(?:checkout|check out|check it out|lets do it|lets go|whats next|what's next)$/i.test(clean)) {
    return { ...base, kind: "preview_cart", orderIdHint };
  }

  if (/\b(?:my usual|the usual|same as last time|my regular|order again|repeat (?:my|the) (?:last|usual)|last order again|phir se order)\b/i.test(clean)) {
    return { ...base, kind: "usual", orderIdHint };
  }

  if (options.hasPending) {
    if (looksLikeConfirm(clean)) return { ...base, kind: "confirm", orderIdHint };
    if (looksLikeDecline(clean)) return { ...base, kind: "decline", orderIdHint };
  }

  const quantity = extractQuantityChange(clean);
  if (quantity) return { ...base, kind: "qty", quantity, orderIdHint };

  const swapBy = clean.match(
    /\b(?:swap|replace|switch|change|substitute)\s+(?:out\s+)?(?:the\s+|my\s+)?(.+?)\s+(?:for|with)\s+(.+?)(?:\s+please)?$/i,
  );
  if (swapBy && swapBy[1].length <= 60) {
    return {
      ...base,
      kind: "swap",
      targetRef: swapBy[1].trim(),
      desiredText: swapBy[2].trim(),
      orderIdHint,
    };
  }
  const swapMake = clean.match(
    /\b(?:make|turn|get)\s+(?:the\s+|my\s+)?(.+?)\s+(less spicy|milder|less spicy than that|cheaper|more spicy|spicier|lighter|healthier)$/i,
  );
  if (swapMake && swapMake[1].length <= 60) {
    return {
      ...base,
      kind: "swap",
      targetRef: swapMake[1].trim(),
      desiredText: swapMake[2].trim(),
      orderIdHint,
    };
  }

  const removeMatch = clean.match(
    /^(?:remove|drop|delete|take out|take off|hatao|nikal do)\s+(?:the\s+|my\s+)?(.+?)(?:\s+from (?:my|the) cart)?(?:\s+please)?$/i,
  );
  if (removeMatch) {
    return { ...base, kind: "remove", targetRef: removeMatch[1].trim(), orderIdHint };
  }

  const constraints = parseOrderConstraints(raw, clean, profile);
  return { ...base, kind: "new_order", constraints, orderIdHint };
}

/** Used by the engine to describe resolved addresses without importing UI concerns. */
export function cityLine(city: string): string {
  return CITY_ADDRESS[city as keyof typeof CITY_ADDRESS]?.line ?? city;
}

export function isCuisine(value: string): boolean {
  return (CUISINES as readonly string[]).includes(value);
}

export function knownAllergenLabel(allergen: Allergen): string {
  return ALLERGEN_SYNONYMS[allergen][0];
}

export function mealDescriptor(meal: string | undefined): string {
  return meal ? meal[0].toUpperCase() + meal.slice(1) : "Meal";
}

/** True when a string looks like it is asking for a confirmation before ordering. */
export function isConfirmationText(text: string): boolean {
  return looksLikeConfirm(normaliseText(text));
}

export { baseDishName, normalizeDiet, stripOrderPrefixes };

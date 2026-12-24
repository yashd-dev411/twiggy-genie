import {
  ALLERGEN_LABEL,
  ALLERGENS,
  DIET_LABEL,
  RESTAURANTS,
  baseDishName,
  categoryForDish,
  dishEtaMinutes,
  dishIssues,
  inr,
  menuFor,
  stemToken,
  tokenizeSentence,
  totalForLine,
} from "./catalog";
import type { OrderConstraints } from "./nlu";
import type { Allergen, Diet, Dish, DishCategory, Profile, QuickReply, Restaurant } from "./types";

export const STARTER_REPLIES: QuickReply[] = [
  { label: "Something spicy, under ₹300", value: "Something spicy, under ₹300" },
  { label: "A light Jain lunch", value: "A light Jain lunch" },
  { label: "A dessert under ₹150", value: "A dessert under ₹150" },
  { label: "Surprise me with dinner", value: "Surprise me with dinner" },
];

export interface Candidate {
  dish: Dish;
  restaurant: Restaurant;
  category: DishCategory;
  hay: Set<string>;
  eta: number;
  allInQty: number;
  priceForQty: number;
  dietOk: boolean;
  allergensHit: Allergen[];
  safe: boolean;
  open: boolean;
  tokenMatches: number;
  partialWeight: number;
  fullMatch: boolean;
}

export interface SelectOptions {
  /** For “swap the paneer…” — never re-offer the dish being replaced. */
  excludeDishId?: string;
  /** Additional hard predicate (cheaper, less spicy, etc.). */
  extraFilter?: (candidate: Candidate) => boolean;
}

export type SelectionResult =
  | { kind: "pick"; cand: Candidate; substituted: boolean; top: Candidate[] }
  | { kind: "clarify"; question: string; replies: QuickReply[] }
  | { kind: "conflict"; message: string; picks: Dish[] }
  | { kind: "closed"; message: string; picks: Dish[] }
  | { kind: "no_fit"; message: string; picks: Dish[] }
  | { kind: "no_match"; message: string; picks: Dish[] };

function tokensOf(text: string): string[] {
  return tokenizeSentence(text).map(stemToken);
}

function buildCandidate(
  dish: Dish,
  restaurant: Restaurant,
  constraints: OrderConstraints,
  profile: Profile,
): Candidate {
  const category = categoryForDish(dish);
  const hay = new Set<string>();
  for (const token of tokensOf(baseDishName(dish.name))) hay.add(token);
  for (const token of tokensOf(category.replace(/_/g, " "))) hay.add(token);
  hay.add(dish.veg_type === "egg" ? "egg" : dish.veg_type);
  const issues = dishIssues(dish, constraints.diet, constraints.avoidAllergens);
  const matched = constraints.dishTokens.filter((t) => hay.has(t));
  let partialWeight = 0;
  constraints.dishTokens.forEach((token, index) => {
    if (hay.has(token)) partialWeight += constraints.dishTokens.length - index;
  });
  return {
    dish,
    restaurant,
    category,
    hay,
    eta: dishEtaMinutes(dish, restaurant, profile.address),
    allInQty: totalForLine(dish.price, constraints.qty),
    priceForQty: dish.price * constraints.qty,
    dietOk: issues.dietOk,
    allergensHit: issues.allergensHit,
    safe: issues.ok,
    open: restaurant.is_open && restaurant.city === profile.city,
    tokenMatches: matched.length,
    partialWeight,
    fullMatch: constraints.dishTokens.every((t) => hay.has(t)),
  };
}

function buildCandidates(constraints: OrderConstraints, profile: Profile): Candidate[] {
  const out: Candidate[] = [];
  for (const restaurant of RESTAURANTS) {
    if (restaurant.city !== profile.city) continue;
    if (constraints.restaurantId && restaurant.id !== constraints.restaurantId) continue;
    if (constraints.cuisine && restaurant.cuisine.toLowerCase() !== constraints.cuisine.toLowerCase()) continue;
    for (const dish of menuFor(restaurant.id)) {
      if (constraints.category && categoryForDish(dish) !== constraints.category) continue;
      out.push(buildCandidate(dish, restaurant, constraints, profile));
    }
  }
  return out;
}

function wideConstraints(constraints: OrderConstraints): OrderConstraints {
  return {
    ...constraints,
    restaurantId: undefined,
    restaurantQuery: undefined,
    restaurantCity: undefined,
    restaurantElsewhere: false,
    cuisine: undefined,
    category: undefined,
    dishTokens: [],
    maxTotal: undefined,
    maxEta: undefined,
    minSpice: undefined,
    maxSpice: undefined,
    light: false,
    recommend: false,
    surprise: false,
    showOnly: false,
    ambiguous: false,
    hasConstraints: false,
    meal: undefined,
  };
}

function passesHard(cand: Candidate, c: OrderConstraints, opts: SelectOptions): boolean {
  if (c.maxTotal !== undefined && cand.allInQty > c.maxTotal) return false;
  if (c.maxEta !== undefined && cand.eta > c.maxEta) return false;
  if (c.minSpice !== undefined && cand.dish.spice_level < c.minSpice) return false;
  if (c.maxSpice !== undefined && cand.dish.spice_level > c.maxSpice) return false;
  if (opts.excludeDishId && cand.dish.id === opts.excludeDishId) return false;
  if (opts.extraFilter && !opts.extraFilter(cand)) return false;
  return true;
}

function scoreCandidate(cand: Candidate, c: OrderConstraints, profile: Profile): number {
  let score = cand.dish.rating * 6 + cand.restaurant.rating * 5;
  score -= cand.eta * 0.35;
  const withinSoftBudget = cand.allInQty <= profile.budget;
  score += withinSoftBudget ? 12 : -16;
  if (c.qty > 1) score -= cand.allInQty * 0.018;

  if (c.recommend || c.surprise) {
    score += cand.dish.rating * 8 + cand.restaurant.rating * 5;
    score += (5 - cand.dish.spice_level) * 1.5;
  }
  if (c.light || c.cuisine === "Healthy") {
    if (cand.category === "healthy" || cand.category === "south_indian") score += 26;
    if (cand.category === "dessert") score -= 16;
    if (cand.category === "seafood") score -= 12;
    score += (5 - Math.min(5, cand.dish.spice_level)) * 2.2;
    score -= cand.dish.price * 0.012;
    if (cand.dish.spice_level >= 4) score -= 8;
  }
  if (c.minSpice !== undefined) score += cand.dish.spice_level * 4.5;
  if (c.maxSpice !== undefined) score += (6 - cand.dish.spice_level) * 2.5;
  if (c.meal === "breakfast" || c.meal === "brunch") {
    if (cand.category === "south_indian" || cand.category === "healthy") score += 22;
    if (cand.category === "seafood" || cand.category === "biryani") score -= 20;
  }
  if (c.category === "seafood" && cand.category === "seafood") score += 6;
  return score;
}

function pickBaseScore(cand: Candidate): number {
  return cand.dish.rating * 3 + cand.restaurant.rating * 2 - cand.eta * 12 - cand.allInQty * 1.2;
}

function sortByScore(pool: Candidate[], c: OrderConstraints, profile: Profile): Candidate[] {
  return [...pool].sort(
    (a, b) =>
      scoreCandidate(b, c, profile) - scoreCandidate(a, c, profile) ||
      b.dish.rating - a.dish.rating ||
      b.restaurant.rating - a.restaurant.rating ||
      a.allInQty - b.allInQty ||
      a.dish.id.localeCompare(b.dish.id),
  );
}

function uniqueDishes(cands: Candidate[], limit = 3): Dish[] {
  const seen = new Set<string>();
  const out: Dish[] = [];
  for (const cand of cands) {
    if (seen.has(cand.dish.id)) continue;
    seen.add(cand.dish.id);
    out.push(cand.dish);
    if (out.length >= limit) break;
  }
  return out;
}

function pickAlternatives(partials: Candidate[], wide: Candidate[], limit = 3): Dish[] {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  const sortedPartials = [...partials].sort(
    (a, b) =>
      b.partialWeight - a.partialWeight ||
      pickBaseScore(b) - pickBaseScore(a) ||
      a.dish.id.localeCompare(b.dish.id),
  );
  for (const cand of sortedPartials) {
    if (seen.has(cand.dish.id)) continue;
    seen.add(cand.dish.id);
    out.push(cand);
    if (out.length >= limit) break;
  }
  const sortedWide = [...wide]
    .filter((w) => w.open && w.safe)
    .sort((a, b) => pickBaseScore(b) - pickBaseScore(a) || a.dish.id.localeCompare(b.dish.id));
  for (const cand of sortedWide) {
    if (out.length >= limit) break;
    if (seen.has(cand.dish.id)) continue;
    seen.add(cand.dish.id);
    out.push(cand);
  }
  return uniqueDishes(out, limit);
}

function scopeLabel(c: OrderConstraints): string {
  if (c.category === "dessert") return "dessert";
  if (c.category === "seafood") return "seafood";
  if (c.cuisine) return c.cuisine.toLowerCase();
  if (c.light) return "light";
  if (c.dishTokens.length) return c.dishTokens.join(" ");
  return "meal";
}

function queryLabel(c: OrderConstraints): string {
  if (c.dishTokens.length) return c.dishTokens.join(" ");
  if (c.cuisine) return `${c.cuisine} food`;
  if (c.category === "dessert") return "dessert";
  if (c.category === "seafood") return "seafood";
  if (c.light) return "something light";
  if (c.meal) return `${c.meal}`;
  return "anything that fits";
}

function guardLabel(profile: Profile): string {
  const bits = [DIET_LABEL[profile.diet].toLowerCase()];
  for (const a of profile.allergens) bits.push(`no ${ALLERGEN_LABEL[a].toLowerCase()}`);
  return bits.join(", ");
}

function dietIssuePhrase(diet: Diet): string {
  switch (diet) {
    case "jain":
      return "isn't Jain-friendly";
    case "veg":
      return "isn't vegetarian";
    case "eggetarian":
      return "isn't vegetarian or egg-based";
    default:
      return "doesn't fit your diet";
  }
}

function whyBlocked(cand: Candidate, c: OrderConstraints): string[] {
  const reasons: string[] = [];
  if (!cand.dietOk) reasons.push(dietIssuePhrase(c.diet));
  if (cand.allergensHit.length) {
    reasons.push(`contains ${cand.allergensHit.map((a) => ALLERGEN_LABEL[a].toLowerCase()).join(" and ")}`);
  }
  return reasons;
}

/**
 * The core dish-selection policy. Pure and deterministic: same constraints and profile
 * always produce the same answer, which keeps the evaluator reproducible.
 */
export function selectDishes(
  c: OrderConstraints,
  profile: Profile,
  opts: SelectOptions = {},
): SelectionResult {
  if (c.ambiguous && c.dishTokens.length === 0 && !c.hasConstraints) {
    return {
      kind: "clarify",
      question:
        "I can find you something nice — I just need a little direction. Are you after something spicy, something light, a dessert, or shall I surprise you?",
      replies: STARTER_REPLIES,
    };
  }

  const all = buildCandidates(c, profile);
  const open = all.filter((x) => x.open);
  const wide = buildCandidates(wideConstraints(c), profile);
  const tokens = c.dishTokens;
  const hasTokens = tokens.length > 0;

  const safeOpenWithTokens = open.filter((x) => x.safe && x.tokenMatches > 0);
  const partials = safeOpenWithTokens.filter((x) => x.partialWeight > 0);
  const matched = hasTokens ? open.filter((x) => x.fullMatch) : open;
  const safeMatched = matched.filter((x) => x.safe);
  const hardMatched = safeMatched.filter((x) => passesHard(x, c, opts));
  const blockedOpen = matched.filter((x) => !x.safe);
  const closedMatched = hasTokens ? all.filter((x) => !x.open && x.fullMatch) : [];

  // ---------- Exact or generic matches that satisfy every hard rule ----------
  if (hardMatched.length > 0) {
    const ranked = sortByScore(hardMatched, c, profile);
    return { kind: "pick", cand: ranked[0], substituted: false, top: ranked.slice(0, 3) };
  }

  // ---------- The requested food exists in the city, but our rules block it ----
  if (blockedOpen.length > 0 && safeMatched.length === 0) {
    const blocked = blockedOpen;
    const picks = pickAlternatives(partials, wide, 3);
    return { kind: "conflict", message: conflictMessage(blocked, picks, c, profile), picks };
  }

  // ---------- Exact dish only at closed kitchens -----------------------------
  if (hasTokens && closedMatched.length > 0 && safeMatched.length === 0) {
    const closedSafe = closedMatched.filter((x) => x.safe);
    if (closedSafe.length > 0) {
      const names = [...new Set(closedSafe.map((x) => x.restaurant.name))].slice(0, 2);
      const hours = [...new Set(closedSafe.map((x) => x.restaurant.open_hours))].slice(0, 1);
      const picks = pickAlternatives(partials, wide, 3);
      return {
        kind: "closed",
        message: `${names.join(" and ")} ${names.length > 1 ? "are" : "is"} closed right now (open ${hours[0] ?? "later"}). I won't take an order from a closed kitchen, and I haven't added anything.${picks.length ? " These open kitchens have safe options:" : ""}`,
        picks,
      };
    }
  }

  // ---------- Close match exists, but a budget / ETA / spice limit rules it out ----
  if (safeMatched.length > 0) {
    const closest = [...safeMatched].sort((a, b) => closenessOverLimit(a, b, c) || scoreCandidate(b, c, profile) - scoreCandidate(a, c, profile));
    const limitText = limitDescription(c);
    let message = `I checked ${profile.city}'s open kitchens, and nothing that clears all your rules fits${limitText}.`;
    if (c.maxTotal !== undefined) {
      const lowest = Math.min(...safeMatched.map((x) => x.allInQty));
      message += ` The closest all-in price I can find is ${inr(lowest)} — ${inr(lowest - c.maxTotal)} over.`;
    } else if (c.maxEta !== undefined) {
      message += ` The nearest safe option takes about ${Math.min(...safeMatched.map((x) => x.eta))} minutes.`;
    }
    return { kind: "no_fit", message, picks: uniqueDishes(closest, 3) };
  }

  // ---------- No full match; a substitute must still contain the first food word
  // the user named (the primary ingredient). "Egg fried rice" must never quietly
  // become Lemon Rice just because both contain rice.
  if (hasTokens && partials.length > 0) {
    const primary = tokens[0];
    const primaryPartials = partials.filter((x) => x.hay.has(primary));
    if (primaryPartials.length > 0) {
      const partialHard = primaryPartials.filter((x) => passesHard(x, c, opts));
      if (partialHard.length > 0) {
        const ranked = sortByScore(partialHard, c, profile);
        return { kind: "pick", cand: ranked[0], substituted: true, top: ranked.slice(0, 3) };
      }
      const limitText = limitDescription(c);
      const message = `${tokens.join(" ")} isn't on any open kitchen's menu in ${profile.city} tonight, and the closest safe matches don't fit${limitText}.${c.maxTotal ? ` They start at ${inr(Math.min(...primaryPartials.map((x) => x.allInQty)))} all-in.` : ""}`;
      return { kind: "no_fit", message, picks: uniqueDishes([...primaryPartials].sort((a, b) => closenessOverLimit(a, b, c) || pickBaseScore(b) - pickBaseScore(a)), 3) };
    }
    const unsafePrimary = open.filter((x) => x.tokenMatches > 0 && !x.safe && x.hay.has(primary));
    const primaryAsAllergen = (ALLERGENS as string[]).includes(primary) ? (primary as Allergen) : null;
    const avoidsPrimary = primaryAsAllergen ? c.avoidAllergens.includes(primaryAsAllergen) : false;
    if (unsafePrimary.length > 0 || avoidsPrimary) {
      const picks = pickAlternatives(partials, wide, 3);
      const opening = `${tokens.join(" ")} isn't on an open menu I can order from in ${profile.city} tonight.`;
      const why = avoidsPrimary
        ? `${primaryAsAllergen ? ALLERGEN_LABEL[primaryAsAllergen] : primary} is on your avoid list, so I won't swap in something similar either.`
        : `The ${primary} dishes I can see won't work either: ${[...new Set(unsafePrimary.flatMap((x) => whyBlocked(x, c)))].join(" and ")}.`;
      return {
        kind: "conflict",
        message: `${opening} ${why} I haven't added anything.${picks.length ? " Safe alternatives I can add instead:" : ""}`,
        picks,
      };
    }
  }

  // ---------- Nothing exact is open; last chance for a safe partial or closed clue ----
  if (hasTokens) {
    const picks = pickAlternatives([], wide, 3);
    const closedSafe = closedMatched.filter((x) => x.safe);
    if (closedSafe.length > 0) {
      const names = [...new Set(closedSafe.map((x) => x.restaurant.name))].slice(0, 2);
      return {
        kind: "closed",
        message: `${names.join(" and ")} ${names.length > 1 ? "are" : "is"} closed right now. I haven't added anything.${picks.length ? " These open kitchens have safe options:" : ""}`,
        picks,
      };
    }
    const message = `I couldn't find ${tokens.join(" ")} on any open kitchen in ${profile.city} tonight. I haven't added anything${picks.length ? ". Here are a few safe picks instead:" : " — tell me another craving and I'll look again."}`;
    return { kind: "no_match", message, picks };
  }

  // ---------- Generic request, scope has no safe options ----------
  if (open.some((x) => !x.safe)) {
    const blocked = open.filter((x) => !x.safe);
    const picks = pickAlternatives([], wide, 3);
    return { kind: "conflict", message: conflictMessage(blocked, picks, c, profile), picks };
  }

  if (all.some((x) => !x.open)) {
    const closedRestaurants = [...new Set(all.filter((x) => !x.open).map((x) => x.restaurant.name))].slice(0, 2);
    const picks = pickAlternatives([], wide, 3);
    return {
      kind: "closed",
      message: `${closedRestaurants.join(" and ")} can't take orders right now. I haven't added anything${picks.length ? ". Here are safe picks from open kitchens:" : "."}`,
      picks,
    };
  }

  return {
    kind: "no_match",
    message: `I couldn't find a safe ${queryLabel(c)} match in ${profile.city} right now. Nothing has been added to your cart.`,
    picks: [],
  };
}

function limitDescription(c: OrderConstraints): string {
  const bits: string[] = [];
  if (c.maxTotal !== undefined) bits.push(`under ${inr(c.maxTotal)} all-in`);
  if (c.maxEta !== undefined) bits.push(`within ${c.maxEta} minutes`);
  if (c.minSpice !== undefined) bits.push("spicy enough");
  if (c.maxSpice !== undefined) bits.push("mild enough");
  return bits.length ? ` ${bits.join(" and ")}` : "";
}

function closenessOverLimit(a: Candidate, b: Candidate, c: OrderConstraints): number {
  const excess = (x: Candidate): number => {
    let sum = 0;
    if (c.maxTotal !== undefined) sum += Math.max(0, x.allInQty - c.maxTotal) * 10;
    if (c.maxEta !== undefined) sum += Math.max(0, x.eta - c.maxEta) * 50;
    if (c.minSpice !== undefined) sum += Math.max(0, c.minSpice - x.dish.spice_level) * 400;
    if (c.maxSpice !== undefined) sum += Math.max(0, x.dish.spice_level - c.maxSpice) * 400;
    return sum;
  };
  return excess(a) - excess(b);
}

function conflictMessage(
  blocked: Candidate[],
  picks: Dish[],
  c: OrderConstraints,
  profile: Profile,
): string {
  const guard = guardLabel(profile);
  const pickLine = picks.length ? " These are safe swaps I can add instead — all checked against your profile:" : " I won't add anything else that breaks your rules.";
  if (c.dishTokens.length > 0) {
    const names = [...new Set(blocked.map((x) => baseDishName(x.dish.name)))];
    const subject = names.length === 1 ? names[0] : `${names[0]} (and its other variants)`;
    const reasons = [...new Set(blocked.flatMap((x) => whyBlocked(x, c)))];
    const restaurantNote = blocked.length === 1 ? ` from ${blocked[0].restaurant.name}` : "";
    return `I can't add ${subject}${restaurantNote}: ${reasons.join(" and ")}. I'm keeping your order within your rules (${guard}), so nothing from that request is in your cart.${pickLine}`;
  }
  const sample = blocked.slice(0, 6);
  const reasons = [...new Set(sample.flatMap((x) => whyBlocked(x, c)))];
  const scope = scopeLabel(c);
  const subject = scope === "meal" ? "The dishes that fit those filters" : `Every ${scope} option`;
  const verb = scope === "meal" ? "break" : "breaks";
  return `${subject} I can see ${verb} your rules — ${reasons.join(" and ")} — so I haven't added any of them.${pickLine}`;
}

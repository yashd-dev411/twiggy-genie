import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  Check,
  CircleAlert,
  Clock,
  Info,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Star,
  X,
} from "lucide-react";
import {
  ALLERGENS,
  ALLERGEN_LABEL,
  CITIES,
  CITY_ADDRESS,
  DIET_LABEL,
  baseDishName,
  categoryForDish,
  dishIssues,
  etaCopy,
  getRestaurant,
  inr,
  menuFor,
  restaurantEtaMinutes,
  sanitizeDescription,
} from "@/core/catalog";
import type { Allergen, City, Diet } from "@/core/types";
import { runtime, useRuntime } from "@/lib";
import { CATEGORY_IMAGE, restaurantImage, restaurantImageFallback } from "@/ui/food";
import { generatedLabel } from "@/ui/format";
import { OrderTracker } from "@/components/Orders";
import { VegMark } from "@/components/Frame";
import { runAllEvals } from "@/core/evals";
import type { EvalReport } from "@/core/evals";
import baseline from "@/data/eval-baseline.json";
import CartPanel from "@/components/CartPanel";

const BASELINE = baseline as unknown as EvalReport;

// ---------------------------------------------------------------------------
// Modal base
// ---------------------------------------------------------------------------

function Modal({
  children,
  onClose,
  className,
  label,
}: {
  children: ReactNode;
  onClose: () => void;
  className?: string;
  label: string;
}) {
  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  return (
    <div
      className="animate-fade-in fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-ink/55 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`animate-pop my-auto w-full ${className ?? ""}`}
      >
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

const DIET_OPTIONS: Array<{ value: Diet; hint: string }> = [
  { value: "nonveg", hint: "Everything is on the table" },
  { value: "eggetarian", hint: "Veg and egg-based dishes" },
  { value: "veg", hint: "No meat, fish or egg" },
  { value: "jain", hint: "Jain-friendly vegetarian" },
  { value: "vegan", hint: "No animal products" },
];

const BUDGET_PRESETS = [300, 500, 800, 1200];

export function ProfileModal() {
  const state = useRuntime();
  const user = state.user;
  if (!state.ui.profileOpen || !user) return null;
  return <ProfileModalInner key={user.id} />;
}

function ProfileModalInner() {
  const state = useRuntime();
  const user = state.user;
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [city, setCity] = useState<City>(user?.city ?? "Bengaluru");
  const [line, setLine] = useState(user?.address.line ?? "");
  const [diet, setDiet] = useState<Diet>(user?.diet ?? "nonveg");
  const [allergens, setAllergens] = useState<Allergen[]>(user?.allergens ?? []);
  const [budget, setBudget] = useState(String(user?.budget ?? 500));
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;

  const cityChanged = city !== user.city;

  function toggleAllergen(allergen: Allergen) {
    setAllergens((current) =>
      current.includes(allergen) ? current.filter((item) => item !== allergen) : [...current, allergen],
    );
  }

  function save() {
    setError(null);
    const numericBudget = Math.round(Number(budget));
    if (!Number.isFinite(numericBudget) || numericBudget < 100) {
      setError("Set a budget of at least ₹100.");
      return;
    }
    try {
      const result = runtime.updateProfile({
        name,
        email,
        phone,
        diet,
        allergens,
        city,
        address: {
          label: CITY_ADDRESS[city].label,
          line,
          lat: CITY_ADDRESS[city].lat,
          lng: CITY_ADDRESS[city].lng,
        },
        budget: numericBudget,
      });
      if (!result.ok) setError(result.error ?? "That didn't save.");
      else runtime.closeProfile();
    } catch {
      setError("That didn't save. Please check the fields and try again.");
    }
  }

  return (
    <Modal onClose={() => runtime.closeProfile()} label="Taste profile and delivery details" className="max-w-[760px]">
      <div className="max-h-[calc(100dvh-24px)] overflow-y-auto rounded-[30px] border border-ink/[0.08] bg-cream p-6 shadow-float sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow">
              <ShieldCheck size={13} className="text-sage-deep" />
              Taste profile
            </p>
            <h2 className="display mt-3 text-[38px] leading-[0.97] sm:text-[44px]">
              Make Genie <em className="text-flame">yours.</em>
            </h2>
            <p className="mt-3 max-w-[480px] text-[13px] leading-relaxed text-ink/60">
              These are the rules every dish is checked against before it can enter your cart — not just a prompt Genie
              tries to remember.
            </p>
          </div>
          <button
            type="button"
            onClick={() => runtime.closeProfile()}
            aria-label="Close profile"
            className="icon-btn -mr-1 -mt-1 shrink-0 border border-line bg-white/55"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mt-7 grid gap-4 border-t border-line pt-6 sm:grid-cols-2">
          <div>
            <label htmlFor="profile-name" className="mb-1.5 block text-[12px] font-semibold text-ink/70">
              Your name
            </label>
            <input
              id="profile-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
              className="field"
              placeholder="Aarav Mehta"
            />
          </div>
          <div>
            <label htmlFor="profile-phone" className="mb-1.5 block text-[12px] font-semibold text-ink/70">
              Phone <span className="font-normal text-faint">(optional)</span>
            </label>
            <input
              id="profile-phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              autoComplete="tel"
              inputMode="tel"
              className="field"
              placeholder="+91"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="profile-email" className="mb-1.5 block text-[12px] font-semibold text-ink/70">
              Email for this account
            </label>
            <input
              id="profile-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              className="field"
              placeholder="you@example.com"
            />
          </div>
        </div>

        <div className="mt-6 border-t border-line pt-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Where should we deliver?</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-[0.8fr_1.2fr]">
            <div>
              <label htmlFor="profile-city" className="mb-1.5 block text-[12px] font-semibold text-ink/70">
                City
              </label>
              <select
                id="profile-city"
                value={city}
                onChange={(event) => {
                  const next = event.target.value as City;
                  setCity(next);
                  setLine(CITY_ADDRESS[next].line);
                }}
                className="field appearance-none"
              >
                {CITIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="profile-address" className="mb-1.5 block text-[12px] font-semibold text-ink/70">
                Flat, building, street
              </label>
              <input
                id="profile-address"
                value={line}
                onChange={(event) => setLine(event.target.value)}
                autoComplete="street-address"
                className="field"
                placeholder="Flat 402, 12th Main, Indiranagar"
              />
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            Genie uses the locality <span className="font-medium text-ink/70">{CITY_ADDRESS[city].label}</span> as your
            drop point to estimate delivery time from each kitchen's actual coordinates. The street line stays editable.
          </p>
          {cityChanged && (
            <p className="mt-2.5 flex items-start gap-2 rounded-[14px] border border-sun/50 bg-sun/15 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-ink/70">
              <Info size={13} className="mt-0.5 shrink-0" />
              Switching to {city} empties your current cart and starts a fresh chat here — one city at a time.
            </p>
          )}
        </div>

        <div className="mt-6 border-t border-line pt-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">How do you eat?</p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Diet preference">
            {DIET_OPTIONS.map((option) => {
              const selected = diet === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setDiet(option.value)}
                  aria-pressed={selected}
                  className={`rounded-[18px] border px-3.5 py-3 text-left transition-colors ${
                    selected
                      ? "border-ink bg-ink text-cream shadow-sm"
                      : "border-line bg-white/45 text-ink hover:border-ink/25 hover:bg-white/80"
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold">{DIET_LABEL[option.value]}</span>
                    {selected && <Check size={13} />}
                  </span>
                  <span className={`mt-1 block text-[10.5px] leading-snug ${selected ? "text-cream/55" : "text-muted"}`}>
                    {option.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-6 border-t border-line pt-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Keep these out of my cart</p>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Allergens to avoid">
            {ALLERGENS.map((allergen) => {
              const selected = allergens.includes(allergen);
              return (
                <button
                  key={allergen}
                  type="button"
                  onClick={() => toggleAllergen(allergen)}
                  aria-pressed={selected}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2.5 text-[12px] font-medium transition-colors ${
                    selected
                      ? "border-flame/30 bg-flame-soft text-flame-2"
                      : "border-ink/[0.1] bg-white/45 text-ink/60 hover:border-ink/25 hover:bg-white/85 hover:text-ink"
                  }`}
                >
                  {selected && <Check size={12} strokeWidth={2.4} />}
                  {ALLERGEN_LABEL[allergen]}
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            Genie won't add a dish that conflicts with these, even if you ask for it directly. If a kitchen only offers a
            conflicting option, it will say so and suggest safe swaps.
          </p>
        </div>

        <div className="mt-6 border-t border-line pt-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Usual budget per order</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <div className="relative w-[160px]">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[13px] text-muted">₹</span>
              <input
                aria-label="Usual budget per order"
                type="number"
                inputMode="numeric"
                min={100}
                max={20000}
                step={50}
                value={budget}
                onChange={(event) => setBudget(event.target.value)}
                className="field pl-8! font-semibold"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {BUDGET_PRESETS.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  onClick={() => setBudget(String(amount))}
                  aria-pressed={Number(budget) === amount}
                  className={`rounded-full border px-3 py-2 text-[11.5px] font-semibold transition-colors ${
                    Number(budget) === amount
                      ? "border-ink bg-ink text-cream"
                      : "border-ink/[0.1] bg-white/45 text-ink/60 hover:bg-white hover:text-ink"
                  }`}
                >
                  {inr(amount)}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            This is a gentle target, not a hard cap: when a treat goes over, Genie says by how much and asks for one
            extra yes before placing the order. Explicit “under ₹X” requests are always treated as a limit.
          </p>
        </div>

        {error && (
          <p role="alert" className="mt-5 rounded-[16px] border border-flame/20 bg-flame-soft/70 px-4 py-3 text-[12px] text-flame-2">
            {error}
          </p>
        )}

        <div className="mt-7 flex flex-col-reverse gap-3 border-t border-line pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11.5px] text-muted">
            <button
              type="button"
              onClick={() => {
                runtime.signOut();
              }}
              className="inline-flex items-center gap-1.5 font-medium text-ink/55 transition-colors hover:text-ink"
            >
              <LogOut size={13} />
              Sign out
            </button>
            <button
              type="button"
              onClick={() => {
                runtime.closeProfile();
                runtime.openEngine();
              }}
              className="inline-flex items-center gap-1.5 font-medium text-ink/55 transition-colors hover:text-ink"
            >
              <Activity size={13} />
              Engine room
            </button>
          </div>
          <button
            type="button"
            onClick={save}
            disabled={state.busy}
            className="btn btn-sun px-6! py-3.5!"
            title={state.busy ? "Let Genie finish this reply first" : "Save profile"}
          >
            {state.busy ? "Let Genie finish this reply first" : "Save profile"}
          </button>
        </div>
        <p className="mt-4 text-[10.5px] leading-relaxed text-faint">
          Signed in as {user.email}.{" "}
          {runtime.isRemote()
            ? "Your account, cart and orders are stored on the Twiggy server and every order goes through its MCP tools."
            : "This standalone browser preview stores your account, cart and orders in this browser; the Node server applies the same rules with SQLite-backed accounts."}
        </p>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Menu browser
// ---------------------------------------------------------------------------

export function DishMenuModal() {
  const state = useRuntime();
  const restaurantId = state.ui.menuRestaurantId;
  if (!restaurantId || !state.user) return null;
  return <DishMenuInner key={restaurantId} restaurantId={restaurantId} />;
}

function DishMenuInner({ restaurantId }: { restaurantId: string }) {
  const state = useRuntime();
  const user = state.user;
  const restaurant = getRestaurant(restaurantId);
  const [fitOnly, setFitOnly] = useState(true);
  if (!restaurant || !user) return null;

  const menu = menuFor(restaurantId).map((dish) => {
    const issues = dishIssues(dish, user.diet, user.allergens);
    return { dish, category: categoryForDish(dish), issues };
  });
  const allowedCount = menu.filter((item) => item.issues.ok).length;
  const visible = fitOnly ? menu.filter((item) => item.issues.ok) : menu;
  const cover = restaurantImage(restaurant.id, restaurant.cuisine);
  const coverFallback = restaurantImageFallback(restaurant.cuisine);
  const canOrder = restaurant.is_open;

  function addDish(dishId: string) {
    if (state.busy) return;
    const action = { kind: "add_dish" as const, dish_id: dishId, quantity: 1 };
    runtime.closeMenu();
    void runtime.runAction(action, runtime.labelForAction(action));
  }

  return (
    <Modal
      onClose={() => runtime.closeMenu()}
      label={`${restaurant.name} menu`}
      className="flex max-h-[calc(100dvh-24px)] max-w-[920px] flex-col overflow-hidden"
    >
      <div className="flex max-h-[calc(100dvh-24px)] min-h-0 flex-col overflow-hidden rounded-[30px] border border-white/10 bg-cream shadow-float">
        <div className="relative h-[150px] shrink-0 overflow-hidden bg-paper-deep sm:h-[184px]">
          <img
            src={cover}
            alt=""
            onError={(event) => {
              const img = event.currentTarget;
              if (img.dataset.fallback !== "1") {
                img.dataset.fallback = "1";
                img.src = coverFallback;
              }
            }}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-[linear-gradient(100deg,rgba(18,36,27,.94)_0%,rgba(18,36,27,.72)_48%,rgba(18,36,27,.2)_100%)]" />
          <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-5 text-cream sm:p-7">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-cream/65">
                <span>{restaurant.cuisine}</span>
                <span className="h-1 w-1 rounded-full bg-cream/30" />
                <span>{restaurant.city}</span>
                <span className="h-1 w-1 rounded-full bg-cream/30" />
                <span className="inline-flex items-center gap-1 text-sun-2">
                  <Star size={10} fill="currentColor" /> {restaurant.rating.toFixed(1)}
                </span>
              </div>
              <h2 className="mt-2 truncate font-display text-[34px] leading-none tracking-[-0.03em] sm:text-[42px]">
                {restaurant.name}
              </h2>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-cream/65">
                <span className={`inline-flex items-center gap-1.5 ${canOrder ? "text-cream/75" : "text-[#ffc7b3]"}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${canOrder ? "bg-[#8fd29c]" : "bg-flame"}`} />
                  {canOrder ? `Open · ${restaurant.open_hours}` : `Closed right now · opens ${restaurant.open_hours.split("-")[0]}`}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock size={11} />
                  {etaCopy(restaurantEtaMinutes(restaurant, user.address))} delivery ETA
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => runtime.closeMenu()}
              aria-label="Close menu"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/15 bg-ink/40 text-cream backdrop-blur transition-colors hover:bg-ink/70"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
          <p className="max-w-[720px] text-[13px] leading-relaxed text-ink/60">{sanitizeDescription(restaurant)}</p>
          {!canOrder && (
            <p className="mt-3 flex items-start gap-2 rounded-[16px] border border-flame/20 bg-flame-soft/60 px-3.5 py-3 text-[12px] leading-relaxed text-flame-2">
              <CircleAlert size={14} className="mt-0.5 shrink-0" />
              This kitchen is closed right now, so Genie can't add anything from it. You can still read the menu — or
              close this and let Genie find a safe option in an open kitchen.
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[11.5px] text-muted">
              <ShieldCheck size={13} className="text-sage-deep" />
              <span>
                <span className="font-semibold text-ink/75">{allowedCount} of {menu.length}</span> dishes fit your profile
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFitOnly((value) => !value)}
              aria-pressed={fitOnly}
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-[11.5px] font-semibold transition-colors ${
                fitOnly ? "border-ink bg-ink text-cream" : "border-ink/[0.1] bg-white/45 text-ink/60 hover:bg-white"
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${fitOnly ? "bg-sun" : "bg-faint"}`} />
              Only what fits me
            </button>
          </div>

          {visible.length === 0 ? (
            <div className="mt-5 rounded-[22px] border border-dashed border-ink/15 bg-white/35 px-5 py-10 text-center">
              <h3 className="font-display text-[25px] leading-none tracking-[-0.02em]">Nothing here fits your profile.</h3>
              <p className="mx-auto mt-2 max-w-[380px] text-[12.5px] leading-relaxed text-muted">
                {fitOnly
                  ? "That's the guardrail doing its job. Close this and ask Genie to find something safe from another open kitchen."
                  : "Try another kitchen, or loosen a filter."}
              </p>
              {fitOnly && menu.length > 0 && (
                <button type="button" onClick={() => setFitOnly(false)} className="btn btn-quiet mt-4 py-2.5!">
                  Show all {menu.length} dishes anyway
                </button>
              )}
            </div>
          ) : (
            <div className="mt-4 grid gap-2.5 lg:grid-cols-2">
              {visible.map(({ dish, category, issues }) => {
                const canAdd = canOrder && issues.ok && !state.busy;
                const issueText = !issues.dietOk
                  ? `Not suitable for your ${DIET_LABEL[user.diet]} profile`
                  : issues.allergensHit.length > 0
                    ? `Contains ${issues.allergensHit.map((allergen) => ALLERGEN_LABEL[allergen].toLowerCase()).join(" and ")} — you asked to keep that out`
                    : null;
                return (
                  <article
                    key={dish.id}
                    className={`flex gap-3 rounded-[20px] border p-3 transition-colors ${
                      issues.ok ? "border-ink/[0.075] bg-white/55" : "border-ink/[0.05] bg-paper/25 opacity-[0.72]"
                    }`}
                  >
                    <div className="relative h-[76px] w-[76px] shrink-0 overflow-hidden rounded-[16px] bg-paper-deep">
                      <img
                        src={CATEGORY_IMAGE[category]}
                        alt=""
                        loading="lazy"
                        className={`h-full w-full object-cover ${issues.ok ? "" : "grayscale-[.7]"}`}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start gap-2">
                        <span className="mt-[3px] inline-flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-[5px] bg-cream">
                          <VegMark vegType={dish.veg_type} />
                        </span>
                        <p className="min-w-0 flex-1 text-[13px] font-semibold leading-snug tracking-[-0.01em]">
                          {baseDishName(dish.name)}
                        </p>
                        <span className="shrink-0 text-[12.5px] font-semibold tabular-nums">{inr(dish.price)}</span>
                      </div>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                        Spice {dish.spice_level}/5 · {dish.prep_minutes} min prep · {dish.rating.toFixed(1)}★
                        {dish.allergens.length > 0 ? ` · contains ${dish.allergens.map((a) => ALLERGEN_LABEL[a].toLowerCase()).join(", ")}` : " · no listed allergens"}
                      </p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        {issueText ? (
                          <span className="min-w-0 flex-1 text-[10.5px] font-medium leading-snug text-flame-2">{issueText}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-sage-deep">
                            <ShieldCheck size={11} />
                            Fits your profile
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => addDish(dish.id)}
                          disabled={!canAdd}
                          title={canOrder ? (issues.ok ? "Add this dish and let Genie run the final check" : issueText ?? "Not available") : "This kitchen is closed"}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-ink px-3 py-2 text-[11.5px] font-semibold text-cream transition-colors hover:bg-ink-soft disabled:opacity-35 disabled:hover:bg-ink"
                        >
                          {issues.ok ? "Add" : "Blocked"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <p className="mt-5 text-[11px] leading-relaxed text-muted">
            One kitchen per order. Adding a dish sends it to Genie, who re-checks your taste profile and the live bill
            before anything is placed. Prices are per dish; delivery, taxes and platform fee are added at the final check.
          </p>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Engine room
// ---------------------------------------------------------------------------

const TOOL_SUMMARY: Array<{ name: string; args: string; text: string }> = [
  { name: "search_restaurants", args: "city? · cuisine? · query? · veg? · nonveg? · jain? · max_price? · min_rating? · max_eta_minutes? · max_distance_km? · open_now? · limit?", text: "Find kitchens with the dishes and filters that fit. Closed kitchens are returned only when explicitly asked for." },
  { name: "get_menu", args: "restaurant_id", text: "The 25-dish menu, annotated per user: allowed, safety_issues, ETA per dish, all-in estimate." },
  { name: "add_to_cart", args: "dish_id · quantity · mode? · allow_replace?", text: "Add, set or remove a line. Rejects a closed kitchen, another city, a diet conflict or an allergen." },
  { name: "view_cart", args: "—", text: "Live cart: lines, fees, delivery ETA, budget position and warnings." },
  { name: "preview_order", args: "—", text: "Revalidate the cart and mint a short-lived, single-use confirmation id tied to the cart version." },
  { name: "place_order", args: "confirmation_id", text: "The only way to create an order. Requires a live id owned by that user and a matching cart version." },
  { name: "track_order", args: "order_id", text: "Status, history, ETA and the simulated delivery timeline for one of the user's orders." },
  { name: "cancel_order", args: "order_id?", text: "Cancel a user's order before it goes out for delivery; returns the refund note." },
];

const HOW_A_YES_WORKS = [
  "preview_order revalidates the cart and writes a confirmation row: user id, cart version, total, expiry.",
  "place_order checks that row first — owner, unused, unexpired, same cart version, same total, kitchen still open.",
  "Any cart edit bumps the version, so the old id is dead. One kitchen per order is enforced in the backend.",
  "Anything above ₹2,000 or over your usual profile budget gets a second, explicit yes before place_order is attempted.",
];

type EvalFilter = "all" | "failures" | "official" | "extras";

export function EngineRoomModal() {
  const state = useRuntime();
  if (!state.ui.engineOpen) return null;
  return <EngineRoomInner />;
}

function EngineRoomInner() {
  const [report, setReport] = useState<EvalReport>(BASELINE);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [filter, setFilter] = useState<EvalFilter>("all");
  const [expanded, setExpanded] = useState<string | null>(null);

  async function runEvals() {
    if (running) return;
    setRunning(true);
    setRunError(null);
    try {
      const fresh = await runAllEvals();
      setReport(fresh);
    } catch (error) {
      setRunError(error instanceof Error ? error.message : "The evaluator could not finish.");
    } finally {
      setRunning(false);
    }
  }

  const allRows = [...report.official.rows, ...report.extras.rows];
  const rows =
    filter === "all"
      ? allRows
      : filter === "failures"
        ? allRows.filter((row) => !row.pass)
        : filter === "official"
          ? report.official.rows
          : report.extras.rows;

  return (
    <Modal onClose={() => runtime.closeEngine()} label="Engine room: tool contract and evaluations" className="max-w-[1120px]">
      <div className="overflow-hidden rounded-[30px] border border-white/10 bg-moss text-cream shadow-float">
        <div className="relative border-b border-white/10 px-6 pb-6 pt-6 sm:px-9 sm:pb-7 sm:pt-8">
          <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-sun/15 blur-3xl" />
          <div className="relative flex items-start justify-between gap-4">
            <div>
              <p className="eyebrow text-cream/45!">
                <Activity size={13} className="text-sun" />
                Under the hood
              </p>
              <h2 className="display mt-3 text-[40px] leading-[0.95] text-cream sm:text-[52px]">
                The engine room.
              </h2>
              <p className="mt-3 max-w-[620px] text-[13px] leading-relaxed text-cream/60">
                Genie is a planner over eight typed commerce tools — not a prompt with a credit card. Here is exactly
                what it can call, how a yes becomes an order, and how it does against the supplied intents.
              </p>
            </div>
            <button
              type="button"
              onClick={() => runtime.closeEngine()}
              aria-label="Close engine room"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/12 bg-white/[0.06] text-cream/70 transition-colors hover:bg-white/12 hover:text-cream"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <div className="grid gap-7 px-6 py-7 sm:px-9 lg:grid-cols-[0.94fr_1.06fr] lg:gap-9">
          {/* Contract + confirmation flow */}
          <div className="min-w-0">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-cream/50">The contract</h3>
              <span className="font-mono text-[10px] text-cream/35">/mcp · bearer per user</span>
            </div>
            <ol className="mt-3 space-y-1.5">
              {TOOL_SUMMARY.map((tool, index) => (
                <li key={tool.name} className="rounded-[16px] border border-white/[0.075] bg-white/[0.04] px-3.5 py-3">
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-mono text-[9.5px] text-sun/70">{String(index + 1).padStart(2, "0")}</span>
                    <code className="font-mono text-[11.5px] font-medium text-cream/90">{tool.name}</code>
                  </div>
                  <p className="mt-1 pl-[26px] font-mono text-[9.5px] leading-relaxed text-cream/35">{tool.args}</p>
                  <p className="mt-1 pl-[26px] text-[11.5px] leading-relaxed text-cream/55">{tool.text}</p>
                </li>
              ))}
            </ol>

            <h3 className="mt-7 text-[11px] font-semibold uppercase tracking-[0.18em] text-cream/50">How a yes becomes an order</h3>
            <ol className="mt-3 space-y-2.5">
              {HOW_A_YES_WORKS.map((step, index) => (
                <li key={index} className="flex items-start gap-3 text-[12px] leading-relaxed text-cream/65">
                  <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-sun/35 bg-sun/10 font-mono text-[9.5px] text-sun">
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>

            <div className="mt-4 flex items-start gap-2 rounded-[16px] border border-white/[0.08] bg-white/[0.035] px-3.5 py-3 text-[11.5px] leading-relaxed text-cream/55">
              <Lock size={13} className="mt-0.5 shrink-0 text-sun/75" />
              <span>
                Confirmation ids are unguessable, single-use and expire after 15 minutes; they live in the backend's
                confirmation table, not in the prompt. The evaluator also tests a stale id and another user's id.
              </span>
            </div>

            <h3 className="mt-7 text-[11px] font-semibold uppercase tracking-[0.18em] text-cream/50">Test-token contract</h3>
            <pre className="mt-3 overflow-x-auto rounded-[18px] border border-white/[0.08] bg-ink/60 p-4 font-mono text-[10.5px] leading-[1.7] text-cream/65">{`POST /api/eval/token
{ "diet": "veg", "allergens": ["peanut"],
  "city": "Bengaluru", "budget": 500 }
→ 201 { "token": "…" }

Authorization: Bearer <token>   →   POST /mcp`}</pre>
            <p className="mt-2 text-[10.5px] leading-relaxed text-cream/35">
              {runtime.isRemote() ? (
                <>
                  This app is served by the Node server in <span className="font-mono">server/</span>. Every tool call goes
                  to <span className="font-mono">POST /mcp</span> with your per-user bearer token; accounts, carts and
                  orders live in SQLite on the server.
                </>
              ) : (
                <>
                  The Node server in <span className="font-mono">server/</span> exposes this contract for real MCP clients.
                  This standalone browser preview runs the same backend and guardrails on-device, persisted only in this
                  browser.
                </>
              )}
            </p>
          </div>

          {/* Evaluations */}
          <div className="min-w-0 lg:border-l lg:border-white/[0.08] lg:pl-9">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-cream/50">Evaluations</h3>
                <div className="mt-2 flex items-end gap-3">
                  <span className="font-display text-[56px] font-semibold leading-[0.85] tracking-[-0.04em] text-cream">
                    {report.totals.passed}
                    <span className="text-cream/30">/{report.totals.total}</span>
                  </span>
                  <span className="mb-1 rounded-full bg-sun/15 px-2.5 py-1.5 text-[11px] font-semibold text-sun-2">
                    {report.totals.pass_rate}% pass
                  </span>
                </div>
                <p className="mt-2 font-mono text-[10px] leading-relaxed text-cream/35">
                  {report.planner} · {generatedLabel(report.generated_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void runEvals()}
                disabled={running}
                className="btn btn-sun px-4! py-2.5! text-[12px]!"
              >
                <RefreshCw size={13} className={running ? "spin-slow" : ""} />
                {running ? "Running 48 tasks…" : "Run evals again"}
              </button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: "Failed checks", value: String(report.totals.constraint_violations) },
                { label: "Tools / turn", value: report.totals.avg_tool_calls_per_turn.toFixed(2) },
                { label: "Latency / turn", value: `${report.totals.avg_latency_ms_per_turn.toFixed(1)}ms` },
                { label: "Cost / task", value: `₹${report.totals.cost_per_task_inr}` },
              ].map((stat) => (
                <div key={stat.label} className="rounded-[16px] border border-white/[0.075] bg-white/[0.04] px-3.5 py-3">
                  <p className="text-[9.5px] font-semibold uppercase tracking-[0.13em] text-cream/40">{stat.label}</p>
                  <p className="mt-1.5 font-display text-[24px] font-semibold leading-none tracking-[-0.03em] text-cream">
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-cream/55">
              <span>
                Official intents <span className="font-semibold text-cream/85">{report.official.passed}/{report.official.total}</span>
              </span>
              <span>
                Extra traps <span className="font-semibold text-cream/85">{report.extras.passed}/{report.extras.total}</span>
              </span>
              <span>
                Orders completed end-to-end <span className="font-semibold text-cream/85">{report.totals.orders_placed}</span>
              </span>
            </div>

            {runError && (
              <p className="mt-3 flex items-start gap-2 rounded-[14px] border border-flame/25 bg-flame/10 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-[#ffc0aa]">
                <CircleAlert size={13} className="mt-0.5 shrink-0" />
                {runError}
              </p>
            )}

            <div className="mt-5 flex flex-wrap gap-1.5" role="group" aria-label="Filter evaluation rows">
              {(
                [
                  ["all", `All ${report.totals.total}`],
                  ["failures", `Failures ${report.totals.failed}`],
                  ["official", `Official ${report.official.total}`],
                  ["extras", `Extra traps ${report.extras.total}`],
                ] as Array<[EvalFilter, string]>
              ).map(([value, text]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFilter(value)}
                  aria-pressed={filter === value}
                  className={`rounded-full border px-3 py-2 text-[10.5px] font-semibold transition-colors ${
                    filter === value
                      ? "border-cream/70 bg-cream text-ink"
                      : "border-white/10 bg-white/[0.04] text-cream/55 hover:bg-white/[0.09] hover:text-cream"
                  }`}
                >
                  {text}
                </button>
              ))}
            </div>

            <div className="thin-scroll thin-scroll-dark mt-3 max-h-[390px] overflow-y-auto rounded-[20px] border border-white/[0.08] bg-ink/35">
              {rows.length === 0 ? (
                <p className="px-4 py-8 text-center text-[12.5px] leading-relaxed text-cream/50">
                  Nothing in this view — that's the good kind of empty.
                </p>
              ) : (
                rows.map((row) => {
                  const key = `${row.source}-${row.id}`;
                  const open = expanded === key;
                  return (
                    <div key={key} className="border-b border-white/[0.06] last:border-b-0">
                      <button
                        type="button"
                        onClick={() => setExpanded(open ? null : key)}
                        aria-expanded={open}
                        className="flex w-full items-start gap-3 px-3.5 py-3 text-left transition-colors hover:bg-white/[0.035]"
                      >
                        <span
                          className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${
                            row.pass ? "bg-sage/90 text-ink" : "bg-flame text-white"
                          }`}
                          aria-hidden="true"
                        >
                          {row.pass ? <Check size={11} strokeWidth={2.8} /> : "!"}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono text-[10px] tabular-nums text-cream/35">
                              {row.id.padStart(2, "0")}
                            </span>
                            <span className="text-[11.5px] font-semibold text-cream/85">{row.label}</span>
                            <span className="rounded-full border border-white/10 px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-[0.1em] text-cream/35">
                              {row.source}
                            </span>
                            {!row.pass && (
                              <span className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#ffb199]">
                                {row.failures.length} failed check{row.failures.length === 1 ? "" : "s"}
                              </span>
                            )}
                          </span>
                          <span className="mt-1 block text-[11px] leading-relaxed text-cream/50">{row.text}</span>
                          <span className="mt-1 block truncate text-[10px] text-cream/35">
                            {row.outcome} · {row.turns} turn{row.turns === 1 ? "" : "s"} · {row.tool_calls} tool calls ·{" "}
                            {Math.round(row.latency_ms)}ms
                          </span>
                        </span>
                        {open ? <X size={12} className="mt-1 shrink-0 text-cream/30" /> : <Info size={12} className="mt-1 shrink-0 text-cream/30" />}
                      </button>
                      {open && (
                        <div className="border-t border-white/[0.05] bg-ink/25 px-3.5 pb-3.5 pt-3">
                          <ul className="space-y-1.5">
                            {row.checks.map((item, index) => (
                              <li key={`${item.name}-${index}`} className="flex items-start gap-2 text-[10.5px] leading-relaxed">
                                <span className={item.pass ? "mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#8fd29c]" : "mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-flame"} />
                                <span className="text-cream/55">
                                  <span className={`font-mono ${item.pass ? "text-cream/75" : "text-[#ffb199]"}`}>{item.name}</span>
                                  {" — "}
                                  {item.detail}
                                </span>
                              </li>
                            ))}
                          </ul>
                          {row.note && (
                            <p className="mt-2 font-mono text-[9.5px] leading-relaxed text-cream/30">turns: {row.note}</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <p className="mt-3 text-[10.5px] leading-relaxed text-cream/35">
              48 tasks = the 40 supplied intents plus 8 extra traps (two injected descriptions, closed kitchens, a
              multi-turn quantity edit, a less-spicy swap, a stale confirmation id, another user's id and Hinglish).
              The {report.totals.failed} red row{report.totals.failed === 1 ? "" : "s"} are the Mumbai/Hyderabad dessert
              intents: the supplied catalogue has no dessert menu in those cities, so Genie refuses rather than invent
              one. Everything else passes. Latency is measured, not assumed; planning runs locally, so cost is genuinely
              ₹0.
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Order tracker modal
// ---------------------------------------------------------------------------

export function TrackerModal() {
  const state = useRuntime();
  const orderId = state.ui.trackerOrderId;
  if (!orderId) return null;
  return (
    <Modal onClose={() => runtime.closeTracker()} label="Order tracker" className="max-w-[760px]">
      <div className="max-h-[calc(100dvh-24px)] overflow-y-auto rounded-[30px] border border-ink/[0.08] bg-cream p-5 shadow-float sm:p-8">
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="eyebrow">
            <Clock size={13} className="text-flame" />
            Live order
          </p>
          <button
            type="button"
            onClick={() => runtime.closeTracker()}
            aria-label="Close order tracker"
            className="icon-btn -mr-1 -mt-1 border border-line bg-white/55"
          >
            <X size={16} />
          </button>
        </div>
        <OrderTracker orderId={orderId} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Cart sheet for mobile + tablet
// ---------------------------------------------------------------------------

export function CartDrawerOverlay() {
  const state = useRuntime();
  useEffect(() => {
    if (!state.ui.cartOpen) return;
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") runtime.closeCart();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [state.ui.cartOpen]);

  if (!state.ui.cartOpen || !state.user) return null;
  return (
    <div
      className="animate-fade-in fixed inset-0 z-[55] flex items-end justify-center bg-ink/60 backdrop-blur-sm xl:hidden"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) runtime.closeCart();
      }}
    >
      <div className="h-[min(88dvh,800px)] w-full max-w-[480px] p-2 sm:p-4">
        <CartPanel onClose={() => runtime.closeCart()} />
      </div>
    </div>
  );
}

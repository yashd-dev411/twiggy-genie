import { ChevronRight, Minus, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { DIET_LABEL, MAX_QTY, baseDishName, etaCopy, inr } from "@/core/catalog";
import { runtime, useRuntime } from "@/lib";
import { HERO_IMAGES, restaurantImage, restaurantImageFallback } from "@/ui/food";
import { VegMark } from "@/components/Frame";

function budgetChips(diet: string, allergens: string[], budget: number): string[] {
  const chips: string[] = [];
  chips.push(diet === "nonveg" ? "Non-veg" : DIET_LABEL[diet as keyof typeof DIET_LABEL] ?? diet);
  for (const allergen of allergens) {
    chips.push(`No ${allergen.replace("tree_nut", "tree nuts").replace("_", " ")}`);
  }
  chips.push(`${inr(budget)} usual budget`);
  return chips;
}

export default function CartPanel({
  onClose,
  className = "",
}: {
  onClose?: () => void;
  className?: string;
}) {
  const state = useRuntime();
  const user = state.user;
  const cart = state.cart;
  if (!user) return null;
  const pending = state.agent.pending;
  const pendingLive = Boolean(pending && pending.cart_version === cart.cart.version);
  const previewLarge = Boolean(pending?.preview.large_order);
  const previewOverBudget = Boolean(pending?.preview.over_budget);
  const blockedByWarning = !cart.empty && (cart.warnings.length > 0 || !cart.restaurant?.is_open);

  function handlePrimary() {
    if (state.busy) return;
    if (!pendingLive || !pending) {
      void runtime.runAction({ kind: "preview_cart" }, "Review my cart");
      return;
    }
    const label =
      pending.stage === "second"
        ? "Yes, place it"
        : pending.preview.large_order || pending.preview.over_budget
          ? "Yes, continue with my order"
          : "Yes, place my order";
    void runtime.runAction(
      { kind: "confirm_preview", confirmation_id: pending.confirmation_id, stage: pending.stage },
      label,
    );
  }

  function primaryLabel(): string {
    if (state.busy) return "One moment…";
    if (pendingLive && pending) {
      if (pending.stage === "second") return `Confirm again · ${inr(pending.total)}`;
      if (pending.preview.large_order || pending.preview.over_budget) return `Confirm order · ${inr(pending.total)}`;
      return `Place order · ${inr(pending.total)}`;
    }
    return `Review & confirm · ${inr(cart.total)}`;
  }

  let caption: string;
  if (pendingLive && pending) {
    caption =
      pending.stage === "second"
        ? "One last yes. This places the order at the total you confirmed."
        : previewLarge
          ? "This one's above ₹2,000, so Genie will ask for one more yes before placing."
          : previewOverBudget
            ? "This one's over your usual budget, so Genie will ask for one more yes before placing."
            : "Awaiting your yes. Placing here uses the same confirmation Genie just showed.";
  } else {
    caption = "Genie re-checks your budget, allergies and the live bill before asking for a yes.";
  }

  return (
    <section
      className={`docket-dark relative flex h-full min-h-0 w-full flex-col overflow-hidden rounded-[20px] bg-moss text-cream shadow-lift ${className}`}
      aria-label="Your cart"
    >
      <header className="flex shrink-0 items-start justify-between gap-3 px-6 pb-3 pt-6">
        <div className="min-w-0">
          <p className="text-[12px] text-cream/50">Your cart</p>
          <h2 className="mt-1.5 font-display text-[26px] font-medium leading-none tracking-[-0.025em] text-cream">
            {cart.empty ? "Ready when you are" : "Tonight's order"}
          </h2>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="-mr-2 -mt-2 grid h-9 w-9 place-items-center rounded-[10px] text-cream/65 transition-colors hover:bg-white/10 hover:text-cream"
          >
            <X size={16} />
          </button>
        ) : (
          <span className="mono flex shrink-0 items-center gap-2 pt-1 text-[12px] text-cream/55">
            <span className={`h-1.5 w-1.5 rounded-full ${state.busy ? "bg-sun" : "bg-[#7fc18b]"}`} />
            {cart.empty ? "Live" : `${cart.itemCount} item${cart.itemCount === 1 ? "" : "s"}`}
          </span>
        )}
      </header>

      {cart.empty ? (
        <div className="thin-scroll thin-scroll-dark flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-5">
          <div className="relative mt-1 shrink-0 overflow-hidden rounded-[16px] border border-cream/10">
            <img src={HERO_IMAGES.thali} alt="A North Indian thali" className="h-[172px] w-full object-cover" />
            <span className="absolute bottom-3 left-3 rounded-md bg-cream px-2.5 py-1.5 text-[11.5px] font-medium text-ink">
              Genie reads every dish
            </span>
          </div>

          <h3 className="mt-5 font-display text-[30px] leading-[1.02] tracking-[-0.025em] text-cream">
            Your next meal starts with a <span className="text-sun-2">craving</span>
          </h3>
          <p className="mt-3 max-w-[300px] text-[13px] leading-[1.65] text-cream/60">
            Tell Genie what you feel like. Picks, prices and a live ETA will show up right here as the order takes shape.
          </p>

          <ol className="mt-5 space-y-2.5 border-t border-cream/12 pt-4">
            {[
              ["01", "Say it — a dish, a budget, a mood"],
              ["02", "Genie checks every plate against your profile"],
              ["03", "You give the final yes. Only then does it order"],
            ].map(([number, text]) => (
              <li key={number} className="flex items-start gap-3 text-[12.5px] leading-relaxed text-cream/70">
                <span className="mono mt-px text-[11px] text-cream/45">{number}</span>
                {text}
              </li>
            ))}
          </ol>

          <div className="mt-auto pt-5">
            <div className="rounded-[14px] border border-cream/12 p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[12px] text-cream/50">Your taste profile</p>
                <button
                  type="button"
                  onClick={() => runtime.openProfile()}
                  className="rounded-[8px] border border-cream/15 px-2.5 py-1.5 text-[11.5px] text-cream/80 transition-colors hover:bg-white/10 hover:text-cream"
                >
                  Edit
                </button>
              </div>
              <ul className="mt-3 space-y-1.5 text-[12px] text-cream/70">
                {budgetChips(user.diet, user.allergens, user.budget).map((chip) => (
                  <li key={chip} className="flex items-center gap-2">
                    <span className="h-1 w-1 rounded-full bg-cream/35" />
                    {chip}
                  </li>
                ))}
              </ul>
              <p className="mt-3 border-t border-cream/10 pt-3 text-[11.5px] text-cream/45">
                Delivering to {user.address.label}, {user.city}
              </p>
            </div>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-cream/40">
              <ShieldCheck size={13} strokeWidth={1.75} />
              {runtime.isRemote() ? "8 MCP tools connected" : "8 tools"} · safety checks on every dish
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="thin-scroll thin-scroll-dark min-h-0 flex-1 overflow-y-auto px-6 pb-3 pt-1">
            {cart.restaurant && (
              <div className="flex items-center gap-3 border-b border-cream/12 pb-3">
                <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-[12px] bg-moss-2">
                  <img
                    src={restaurantImage(cart.restaurant.id, cart.restaurant.cuisine)}
                    onError={(event) => {
                      const img = event.currentTarget;
                      if (img.dataset.fallback !== "1") {
                        img.dataset.fallback = "1";
                        img.src = restaurantImageFallback(cart.restaurant!.cuisine);
                      }
                    }}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-[20px] leading-tight tracking-[-0.02em] text-cream">
                    {cart.restaurant.name}
                  </p>
                  <p className="mt-1 truncate text-[11.5px] text-cream/50">
                    {cart.restaurant.cuisine} · {cart.restaurant.rating.toFixed(1)}★ · {cart.address.label}
                  </p>
                </div>
                {cart.etaMinutes !== null && (
                  <span className="mono shrink-0 text-[12px] text-sun-2">{etaCopy(cart.etaMinutes)}</span>
                )}
              </div>
            )}

            <ul>
              {cart.items.map((item) => (
                <li key={item.dish.id} className="flex items-start gap-2.5 border-b border-cream/10 py-3 last:border-b-0">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] bg-cream/90">
                    <VegMark vegType={item.dish.veg_type} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium leading-snug text-cream/95">
                      {baseDishName(item.dish.name)}
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-cream/45">
                      {inr(item.dish.price)} each · {etaCopy(item.etaMinutes)} from kitchen
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                      <div className="flex items-center rounded-[9px] border border-cream/15">
                        <button
                          type="button"
                          onClick={() => runtime.setCartQty(item.dish.id, item.qty - 1)}
                          disabled={state.busy}
                          aria-label={
                            item.qty === 1
                              ? `Remove ${baseDishName(item.dish.name)}`
                              : `Reduce ${baseDishName(item.dish.name)} quantity`
                          }
                          className="grid h-8 w-8 place-items-center rounded-l-[8px] text-cream/70 transition-colors hover:bg-white/10 hover:text-cream disabled:opacity-35"
                        >
                          {item.qty === 1 ? <Trash2 size={12} /> : <Minus size={12} />}
                        </button>
                        <span className="mono w-6 text-center text-[12px] text-cream">{item.qty}</span>
                        <button
                          type="button"
                          onClick={() => runtime.setCartQty(item.dish.id, item.qty + 1)}
                          disabled={state.busy || item.qty >= MAX_QTY}
                          aria-label={`Increase ${baseDishName(item.dish.name)} quantity`}
                          className="grid h-8 w-8 place-items-center rounded-r-[8px] text-cream/70 transition-colors hover:bg-white/10 hover:text-cream disabled:opacity-35"
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => runtime.removeCartItem(item.dish.id)}
                        disabled={state.busy}
                        className="px-1 py-1.5 text-[11.5px] text-cream/45 underline decoration-cream/20 underline-offset-4 transition-colors hover:text-cream disabled:opacity-35"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <span className="mono shrink-0 text-[13px] text-cream/95">{inr(item.lineTotal)}</span>
                </li>
              ))}
            </ul>

            <div className="mt-4">
              <div className="flex items-center justify-between gap-3 text-[11.5px]">
                <span className="text-cream/45">Usual budget</span>
                <span className={`mono ${cart.overBudget ? "text-[#ffc0aa]" : "text-cream/70"}`}>
                  {cart.overBudget
                    ? `${inr(cart.total - cart.budget)} over ${inr(cart.budget)}`
                    : `${inr(Math.max(0, -cart.budgetDelta))} under ${inr(cart.budget)}`}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-[width] duration-500 ${cart.overBudget ? "bg-flame" : "bg-sun"}`}
                  style={{ width: `${Math.min(100, Math.max(4, (cart.total / Math.max(1, cart.budget)) * 100))}%` }}
                />
              </div>
            </div>

            {cart.warnings.length > 0 && (
              <div className="mt-3 rounded-[12px] border border-sun/35 bg-sun/10 px-3.5 py-2.5 text-[12px] leading-relaxed text-[#ffe3ad]">
                {cart.warnings[0]}
              </div>
            )}
          </div>

          <div className="docket-tear shrink-0" aria-hidden="true" />

          <footer className="shrink-0 px-6 pb-5 pt-3">
            <div className="space-y-1.5 text-[12px]">
              <div className="flex items-center justify-between gap-3 text-cream/50">
                <span>Item total</span>
                <span className="mono">{inr(cart.subtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-cream/50">
                <span>Delivery fee</span>
                <span className="mono">{cart.deliveryFee === 0 ? "Free" : inr(cart.deliveryFee)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-cream/50">
                <span>Taxes & charges</span>
                <span className="mono">{inr(cart.taxes)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-cream/50">
                <span>Platform fee</span>
                <span className="mono">{inr(cart.platformFee)}</span>
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-cream/12 pt-3">
                <span className="text-[13px] text-cream/80">All-in total</span>
                <span className="font-display text-[30px] font-medium leading-none tracking-[-0.02em] text-cream">
                  {inr(cart.total)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handlePrimary}
              disabled={state.busy || blockedByWarning}
              className={`btn mt-4 w-full justify-between! py-3.5! pl-5! pr-4! text-[13.5px]! ${
                pendingLive ? "btn-flame" : "bg-cream text-ink hover:bg-white"
              }`}
            >
              <span>{primaryLabel()}</span>
              <ChevronRight size={16} strokeWidth={1.9} />
            </button>
            <p className="mt-2.5 text-[11px] leading-relaxed text-cream/45">{caption}</p>
          </footer>
        </>
      )}
    </section>
  );
}

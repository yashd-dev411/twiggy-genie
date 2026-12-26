import { ChevronRight, Minus, Plus, ShieldCheck, Sparkles, Trash2, X } from "lucide-react";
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
      className={`grain grain-dark relative flex h-full min-h-0 w-full flex-col overflow-hidden rounded-[30px] bg-moss text-cream shadow-lift ${className}`}
      aria-label="Your cart"
    >
      <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-sun/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 -left-20 h-56 w-56 rounded-full bg-sage-deep/25 blur-3xl" />

      <header className="flex shrink-0 items-start justify-between gap-3 px-6 pb-2 pt-6">
        <div className="min-w-0">
          <p className="text-[9.5px] font-semibold uppercase tracking-[0.2em] text-cream/45">Your cart</p>
          <h2 className="mt-2 font-display text-[26px] font-medium leading-none tracking-[-0.03em] text-cream">
            {cart.empty ? "Ready when you are." : "Tonight's order"}
          </h2>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="-mr-1 -mt-1 grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/[0.05] text-cream/70 transition-colors hover:bg-white/10 hover:text-cream"
          >
            <X size={16} />
          </button>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.055] px-2.5 py-1.5 text-[10px] font-medium text-cream/55">
            <span className={`h-1.5 w-1.5 rounded-full ${state.busy ? "animate-breathe bg-sun" : "bg-[#7fc18b]"}`} />
            {cart.empty ? "Live" : `${cart.itemCount} item${cart.itemCount === 1 ? "" : "s"}`}
          </span>
        )}
      </header>

      {cart.empty ? (
        <div className="thin-scroll thin-scroll-dark flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-5">
          <div className="relative mx-auto mb-5 mt-2 h-[178px] w-[178px] shrink-0">
            <div className="animate-orbit absolute inset-0 rounded-full border border-dashed border-cream/20" />
            <div className="absolute inset-[15px] overflow-hidden rounded-full bg-moss-2 ring-1 ring-cream/15 shadow-[0_20px_40px_-18px_rgba(0,0,0,.7)]">
              <img src={HERO_IMAGES.thali} alt="" className="h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-moss/55 via-transparent to-transparent" />
            </div>
            <div className="absolute -right-1 top-1 grid h-11 w-11 rotate-6 place-items-center rounded-full bg-sun text-ink shadow-float">
              <Sparkles size={18} strokeWidth={1.9} />
            </div>
            <div className="absolute -left-1 bottom-3 inline-flex items-center gap-1.5 rounded-full bg-cream px-3 py-1.5 text-[10px] font-semibold text-ink shadow-float">
              <span className="animate-breathe h-1.5 w-1.5 rounded-full bg-[#3f8f5f]" />
              Genie is listening
            </div>
          </div>

          <h3 className="font-display text-[31px] leading-[0.97] tracking-[-0.03em] text-cream">
            Your next meal starts
            <br />
            with a <em>craving.</em>
          </h3>
          <p className="mt-3 max-w-[300px] text-[13px] leading-[1.65] text-cream/60">
            Tell Genie what you feel like. Picks, prices and a live ETA will show up right here as the order takes shape.
          </p>

          <ol className="mt-5 space-y-3">
            {[
              ["01", "Say it — a dish, a budget, a mood."],
              ["02", "Genie checks every plate against your profile."],
              ["03", "You give the final yes. Only then does it order."],
            ].map(([number, text]) => (
              <li key={number} className="flex items-start gap-3 text-[12px] leading-relaxed text-cream/65">
                <span className="mt-[1px] font-mono text-[10px] font-medium tracking-[0.06em] text-sun/80">{number}</span>
                {text}
              </li>
            ))}
          </ol>

          <div className="mt-auto pt-6">
            <div className="rounded-[22px] border border-white/10 bg-white/[0.055] p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[9.5px] font-semibold uppercase tracking-[0.19em] text-cream/40">Your taste profile</p>
                <button
                  type="button"
                  onClick={() => runtime.openProfile()}
                  className="rounded-full border border-white/10 bg-white/[0.06] px-3.5 py-2 text-[10.5px] font-semibold text-cream/75 transition-colors hover:bg-white/10 hover:text-cream"
                >
                  Edit
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {budgetChips(user.diet, user.allergens, user.budget).map((chip) => (
                  <span
                    key={chip}
                    className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.055] px-2.5 py-1 text-[10.5px] text-cream/70"
                  >
                    {chip}
                  </span>
                ))}
              </div>
              <p className="mt-3 flex items-center gap-1.5 text-[10.5px] text-cream/38">
                <span className="h-1 w-1 rounded-full bg-cream/25" />
                Delivering to {user.address.label}, {user.city}
              </p>
            </div>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[10px] text-cream/35">
              <ShieldCheck size={11} />
              {runtime.isRemote() ? "8 MCP tools connected" : "8 tools"} · safety checks on every dish
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="thin-scroll thin-scroll-dark min-h-0 flex-1 overflow-y-auto px-6 pb-3 pt-2">
            {cart.restaurant && (
              <div className="flex items-center gap-3 rounded-[22px] border border-white/10 bg-white/[0.055] p-3">
                <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-[17px] bg-moss-2">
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
                  <p className="truncate font-display text-[21px] leading-none tracking-[-0.025em] text-cream">
                    {cart.restaurant.name}
                  </p>
                  <p className="mt-1.5 truncate text-[11px] text-cream/45">
                    {cart.restaurant.cuisine} · {cart.restaurant.rating.toFixed(1)}★ · {cart.address.label}
                  </p>
                </div>
                {cart.etaMinutes !== null && (
                  <span className="shrink-0 rounded-full border border-sun/25 bg-sun/10 px-2.5 py-1.5 text-[10.5px] font-semibold text-sun-2">
                    {etaCopy(cart.etaMinutes)}
                  </span>
                )}
              </div>
            )}

            <ul className="mt-3">
              {cart.items.map((item) => (
                <li key={item.dish.id} className="flex items-start gap-2.5 border-b border-white/[0.07] py-3 last:border-b-0">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] bg-cream/90">
                    <VegMark vegType={item.dish.veg_type} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium leading-snug tracking-[-0.01em] text-cream/90">
                      {baseDishName(item.dish.name)}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-cream/38">
                      {inr(item.dish.price)} each · {etaCopy(item.etaMinutes)} from kitchen
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-2">
                      <div className="flex items-center gap-0.5 rounded-full border border-white/12 bg-white/[0.05] p-0.5">
                        <button
                          type="button"
                          onClick={() => runtime.setCartQty(item.dish.id, item.qty - 1)}
                          disabled={state.busy}
                          aria-label={
                            item.qty === 1
                              ? `Remove ${baseDishName(item.dish.name)}`
                              : `Reduce ${baseDishName(item.dish.name)} quantity`
                          }
                          className="grid h-8 w-8 place-items-center rounded-full text-cream/70 transition-colors hover:bg-white/10 hover:text-cream disabled:opacity-35"
                        >
                          {item.qty === 1 ? <Trash2 size={11} /> : <Minus size={12} />}
                        </button>
                        <span className="w-5 text-center text-[12px] font-semibold tabular-nums text-cream">{item.qty}</span>
                        <button
                          type="button"
                          onClick={() => runtime.setCartQty(item.dish.id, item.qty + 1)}
                          disabled={state.busy || item.qty >= MAX_QTY}
                          aria-label={`Increase ${baseDishName(item.dish.name)} quantity`}
                          className="grid h-8 w-8 place-items-center rounded-full text-cream/70 transition-colors hover:bg-white/10 hover:text-cream disabled:opacity-35"
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => runtime.removeCartItem(item.dish.id)}
                        disabled={state.busy}
                        className="px-1 py-1.5 text-[10.5px] font-medium text-cream/35 underline decoration-cream/15 underline-offset-4 transition-colors hover:text-cream/75 disabled:opacity-35"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <span className="shrink-0 text-[13px] font-semibold tabular-nums text-cream/90">{inr(item.lineTotal)}</span>
                </li>
              ))}
            </ul>

            <div className="mt-4">
              <div className="flex items-center justify-between gap-3 text-[10.5px]">
                <span className="text-cream/40">Usual budget</span>
                <span className={cart.overBudget ? "font-semibold text-[#ffc0aa]" : "font-medium text-cream/65"}>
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
              <div className="mt-3 rounded-[16px] border border-sun/25 bg-sun/10 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-[#ffe3ad]">
                {cart.warnings[0]}
              </div>
            )}
          </div>

          <footer className="shrink-0 border-t border-white/10 bg-moss/80 px-6 pb-5 pt-4">
            <div className="space-y-1.5 text-[11.5px]">
              <div className="flex items-center justify-between gap-3 text-cream/45">
                <span>Item total</span>
                <span className="tabular-nums">{inr(cart.subtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-cream/45">
                <span>Delivery fee</span>
                <span className="tabular-nums">{cart.deliveryFee === 0 ? "Free" : inr(cart.deliveryFee)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-cream/45">
                <span>Taxes & charges</span>
                <span className="tabular-nums">{inr(cart.taxes)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-cream/45">
                <span>Platform fee</span>
                <span className="tabular-nums">{inr(cart.platformFee)}</span>
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-white/10 pt-3">
                <span className="text-[12.5px] font-medium text-cream/75">All-in total</span>
                <span className="font-display text-[30px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-cream">
                  {inr(cart.total)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handlePrimary}
              disabled={state.busy || blockedByWarning}
              className="btn btn-sun mt-4 w-full justify-between! py-3.5! pl-5! pr-3.5! text-[13px]!"
            >
              <span>{primaryLabel()}</span>
              <span className="grid h-7 w-7 place-items-center rounded-full bg-ink/10">
                <ChevronRight size={15} strokeWidth={2.2} />
              </span>
            </button>
            <p className="mt-2.5 text-[10.5px] leading-relaxed text-cream/40">{caption}</p>
          </footer>
        </>
      )}
    </section>
  );
}

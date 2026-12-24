import { X, Sparkles, Compass, ReceiptText, ShoppingBag, MapPin, ChevronDown, CheckCircle2, Info, CircleAlert, LoaderCircle, Users } from "lucide-react";
import type { ComponentType } from "react";
import { runtime, useRuntime } from "@/lib";
import type { View } from "@/core/runtime";
import { initialsOf, firstNameOf } from "@/ui/format";

// ---------------------------------------------------------------------------
// Brand
// ---------------------------------------------------------------------------

export function TwiggyMark({ size = 36 }: { size?: number }) {
  return (
    <span
      className="relative inline-grid shrink-0 place-items-center rounded-full bg-sun"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" width={size * 0.72} height={size * 0.72} fill="none">
        <path d="M20 31V13" stroke="#16241c" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M20 21.5c-5.2-.5-8.3-3-9.2-7.5 5-.7 8.4 1.8 9.2 7.5Z" fill="#16241c" />
        <path d="M20 17c.5-4.6 3-7.2 7.5-8.1-.4 4.6-3 7.3-7.5 8.1Z" fill="#2f6b4f" />
        <circle cx="29.5" cy="27.5" r="2.2" fill="#dd5a33" />
      </svg>
    </span>
  );
}

export function Logo({ dark = false, compact = false }: { dark?: boolean; compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <TwiggyMark />
      <span
        className={`font-display text-[29px] font-semibold leading-none tracking-[-0.05em] ${dark ? "text-cream" : "text-ink"}`}
      >
        twiggy
      </span>
      {!compact && (
        <span
          className={`ml-0.5 hidden rounded-full border px-2 py-[5px] text-[9px] font-semibold uppercase tracking-[0.2em] sm:inline-flex ${
            dark ? "border-cream/20 text-cream/55" : "border-ink/10 text-muted"
          }`}
        >
          genie
        </span>
      )}
    </span>
  );
}

export function GenieOrb({ size = 34 }: { size?: number }) {
  return (
    <span
      className="relative inline-grid shrink-0 place-items-center rounded-full"
      style={{
        width: size,
        height: size,
        background: "radial-gradient(120% 120% at 24% 18%, #ffe19a 0%, #f5c453 46%, #dd8f37 100%)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,.6), 0 8px 18px -10px rgba(221,143,55,.9)",
      }}
      aria-hidden="true"
    >
      <Sparkles size={size * 0.5} className="text-ink" strokeWidth={1.8} />
    </span>
  );
}

export function VegMark({
  vegType,
  className = "",
}: {
  vegType: "veg" | "egg" | "nonveg";
  className?: string;
}) {
  const color = vegType === "veg" ? "#2f7d4f" : vegType === "egg" ? "#b5822a" : "#a4542f";
  const label = vegType === "veg" ? "Vegetarian" : vegType === "egg" ? "Contains egg" : "Non-vegetarian";
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`inline-flex h-[13px] w-[13px] shrink-0 items-center justify-center rounded-[3px] border ${className}`}
      style={{ borderColor: color }}
    >
      <span className="h-[6px] w-[6px] rounded-full" style={{ background: color }} />
    </span>
  );
}

// ---------------------------------------------------------------------------
// Header + mobile tab bar
// ---------------------------------------------------------------------------

const NAV: Array<{ view: View; label: string; icon: ComponentType<{ size?: number; strokeWidth?: number }> }> = [
  { view: "genie", label: "Genie", icon: Sparkles },
  { view: "discover", label: "Discover", icon: Compass },
  { view: "orders", label: "Orders", icon: ReceiptText },
];

export function Header() {
  const state = useRuntime();
  const user = state.user;
  if (!user) return null;
  const showCartShortcut = state.view !== "orders";
  return (
    <header className="sticky top-0 z-40 border-b border-ink/[0.055] bg-paper/78 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-[1480px] items-center gap-2.5 px-4 sm:px-6 md:h-[76px] lg:px-7">
        <button
          type="button"
          onClick={() => runtime.setView("genie")}
          className="rounded-full transition-transform duration-200 hover:-translate-y-0.5"
          aria-label="Twiggy Genie home"
        >
          <Logo />
        </button>

        <nav
          aria-label="Primary"
          className="ml-2 hidden items-center gap-0.5 rounded-full border border-line bg-cream/65 p-1 shadow-[0_1px_0_rgba(255,255,255,.6)_inset] backdrop-blur md:flex"
        >
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = state.view === item.view;
            return (
              <button
                key={item.view}
                type="button"
                onClick={() => runtime.setView(item.view)}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[12.5px] font-semibold transition-colors ${
                  active ? "bg-ink text-cream shadow-sm" : "text-ink/60 hover:text-ink"
                }`}
              >
                <Icon size={14} strokeWidth={2} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2.5">
          <button
            type="button"
            onClick={() => runtime.openGroup()}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-cream/55 px-3 text-[12px] font-semibold text-ink transition-colors hover:bg-cream"
            title="Group order — shared cart with friends"
            aria-label="Open group order"
          >
            <Users size={15} strokeWidth={1.8} />
            <span className="hidden sm:inline">Group</span>
          </button>

          <button
            type="button"
            onClick={() => runtime.openProfile()}
            className="hidden items-center gap-2 rounded-full border border-line bg-cream/55 px-3 py-2 text-left transition-colors hover:bg-cream sm:flex"
            title="Delivery city and taste profile"
          >
            <MapPin size={14} strokeWidth={1.9} className="text-flame" />
            <span className="max-w-[130px] truncate text-[12px] font-semibold">{user.city}</span>
            <span className="hidden text-[11px] text-muted lg:inline">· {user.address.label}</span>
            <ChevronDown size={13} strokeWidth={1.8} className="text-muted" />
          </button>

          {showCartShortcut && (
            <button
              type="button"
              onClick={() => runtime.openCart()}
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-line bg-cream/55 text-ink transition-colors hover:bg-cream xl:hidden"
              aria-label={`Open cart, ${state.cart.itemCount} item${state.cart.itemCount === 1 ? "" : "s"}`}
            >
              <ShoppingBag size={17} strokeWidth={1.8} />
              {state.cart.itemCount > 0 && (
                <span className="absolute -right-1 -top-1 grid h-[19px] min-w-[19px] place-items-center rounded-full bg-flame px-1 text-[10px] font-bold leading-none text-white">
                  {state.cart.itemCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => runtime.openProfile()}
            className="flex items-center gap-2 rounded-full border border-line bg-cream/55 p-1 transition-colors hover:bg-cream md:pr-3.5"
            aria-label="Open taste profile"
          >
            <span className="grid h-9 w-9 place-items-center rounded-full bg-ink text-[12px] font-semibold text-cream">
              {initialsOf(user.name)}
            </span>
            <span className="hidden text-left leading-tight md:block">
              <span className="block text-[12.5px] font-semibold">{firstNameOf(user.name)}</span>
              <span className="block text-[10.5px] text-muted">Taste profile</span>
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}

export function MobileTabBar() {
  const state = useRuntime();
  if (!state.user) return null;
  return (
    <nav
      aria-label="Primary mobile navigation"
      className="mobile-tabbar fixed inset-x-3 bottom-3 z-40 grid-cols-3 gap-1 rounded-[26px] border border-ink/10 bg-cream/95 p-1.5 shadow-lift backdrop-blur-xl"
    >
      {NAV.map((item) => {
        const Icon = item.icon;
        const active = state.view === item.view;
        return (
          <button
            key={item.view}
            type="button"
            onClick={() => runtime.setView(item.view)}
            aria-current={active ? "page" : undefined}
            className={`flex flex-col items-center gap-1.5 rounded-[20px] py-2.5 text-[10px] font-semibold uppercase tracking-[0.13em] transition-colors ${
              active ? "bg-ink text-cream" : "text-ink/55 hover:text-ink"
            }`}
          >
            <Icon size={17} strokeWidth={1.9} />
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Boot + toast
// ---------------------------------------------------------------------------

export function BootScreen() {
  return (
    <div className="app-shell grid min-h-dvh place-items-center px-6">
      <div className="flex flex-col items-center gap-5 text-center">
        <Logo />
        <div className="flex items-center gap-2.5 rounded-full border border-line bg-cream/70 px-4 py-2.5 text-[12.5px] text-muted">
          <LoaderCircle size={15} className="spin-slow text-flame" />
          Warming up the kitchen…
        </div>
      </div>
    </div>
  );
}

export function ToastView() {
  const state = useRuntime();
  const toast = state.toast;
  if (!toast) return null;
  const Icon = toast.tone === "success" ? CheckCircle2 : toast.tone === "error" ? CircleAlert : Info;
  const tone = toast.tone === "error" ? "text-[#ffb199]" : toast.tone === "success" ? "text-sun-2" : "text-sun";
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[80] flex justify-center px-4 md:bottom-8">
      <div
        role="status"
        className="animate-rise pointer-events-auto flex max-w-[560px] items-start gap-3 rounded-[20px] border border-white/10 bg-ink px-4 py-3.5 text-[13px] leading-relaxed text-cream shadow-float"
      >
        <Icon size={17} className={`mt-0.5 shrink-0 ${tone}`} />
        <p className="min-w-0 flex-1 text-cream/90">{toast.message}</p>
        <button
          type="button"
          onClick={() => runtime.dismissToast()}
          className="-mr-1 -mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-cream/55 transition-colors hover:bg-white/10 hover:text-cream"
          aria-label="Dismiss notification"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}

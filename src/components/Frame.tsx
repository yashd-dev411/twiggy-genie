import {
  X,
  ConciergeBell,
  Compass,
  ReceiptText,
  ShoppingBag,
  MapPin,
  ChevronDown,
  CheckCircle2,
  Info,
  CircleAlert,
  LoaderCircle,
  Users,
} from "lucide-react";
import type { ComponentType } from "react";
import { runtime, useRuntime } from "@/lib";
import type { View } from "@/core/runtime";
import { initialsOf, firstNameOf } from "@/ui/format";

// ---------------------------------------------------------------------------
// Brand
// ---------------------------------------------------------------------------

export function TwiggyMark({ size = 32 }: { size?: number }) {
  return (
    <span
      className="relative inline-grid shrink-0 place-items-center rounded-full bg-sun"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" width={size * 0.72} height={size * 0.72} fill="none">
        <path d="M20 31V13" stroke="#1b241e" strokeWidth="2.8" strokeLinecap="round" />
        <path d="M20 21.5c-5.2-.5-8.3-3-9.2-7.5 5-.7 8.4 1.8 9.2 7.5Z" fill="#1b241e" />
        <path d="M20 17c.5-4.6 3-7.2 7.5-8.1-.4 4.6-3 7.3-7.5 8.1Z" fill="#2f5a43" />
        <circle cx="29.5" cy="27.5" r="2.2" fill="#c0482a" />
      </svg>
    </span>
  );
}

export function Logo({ dark = false, compact = false }: { dark?: boolean; compact?: boolean }) {
  return (
    <span className="inline-flex items-baseline gap-2">
      <TwiggyMark size={30} />
      <span
        className={`font-display text-[27px] font-semibold leading-none tracking-[-0.035em] ${dark ? "text-cream" : "text-ink"}`}
      >
        twiggy
      </span>
      {!compact && (
        <span className={`font-mono text-[11px] ${dark ? "text-cream/55" : "text-muted"}`}>
          genie
        </span>
      )}
    </span>
  );
}

/** Flat slate seal for the concierge. No gloss, no glow. */
export function GenieOrb({ size = 32 }: { size?: number }) {
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-[10px] bg-ink text-cream"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <ConciergeBell size={size * 0.52} strokeWidth={1.75} />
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
  { view: "genie", label: "Genie", icon: ConciergeBell },
  { view: "discover", label: "Discover", icon: Compass },
  { view: "orders", label: "Orders", icon: ReceiptText },
];

export function Header() {
  const state = useRuntime();
  const user = state.user;
  if (!user) return null;
  const showCartShortcut = state.view !== "orders";
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper">
      <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center gap-3 px-4 sm:px-6 md:h-[72px] lg:px-8">
        <button
          type="button"
          onClick={() => runtime.setView("genie")}
          className="flex items-center"
          aria-label="Twiggy Genie home"
        >
          <Logo />
        </button>

        <nav aria-label="Primary" className="ml-5 hidden items-center gap-1 md:flex">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = state.view === item.view;
            return (
              <button
                key={item.view}
                type="button"
                onClick={() => runtime.setView(item.view)}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2 rounded-[10px] px-3 py-2 text-[13.5px] transition-colors ${
                  active ? "bg-ink text-cream" : "text-ink/65 hover:bg-cream hover:text-ink"
                }`}
              >
                <Icon size={16} strokeWidth={1.75} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => runtime.openGroup()}
            className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-line bg-cream px-3 text-[13px] text-ink transition-colors hover:border-line-strong"
            title="Group order — shared cart with friends"
            aria-label="Open group order"
          >
            <Users size={16} strokeWidth={1.75} />
            <span className="hidden sm:inline">Group order</span>
          </button>

          <button
            type="button"
            onClick={() => runtime.openProfile()}
            className="hidden h-10 items-center gap-2 rounded-[10px] px-3 text-left text-[13px] text-ink transition-colors hover:bg-cream sm:flex"
            title="Delivery city and taste profile"
          >
            <MapPin size={16} strokeWidth={1.75} className="text-muted" />
            <span className="max-w-[130px] truncate">{user.city}</span>
            <ChevronDown size={14} strokeWidth={1.75} className="text-muted" />
          </button>

          {showCartShortcut && (
            <button
              type="button"
              onClick={() => runtime.openCart()}
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-line bg-cream text-ink transition-colors hover:border-line-strong xl:hidden"
              aria-label={`Open cart, ${state.cart.itemCount} item${state.cart.itemCount === 1 ? "" : "s"}`}
            >
              <ShoppingBag size={17} strokeWidth={1.75} />
              {state.cart.itemCount > 0 && (
                <span className="mono absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[10px] font-medium leading-none text-cream">
                  {state.cart.itemCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => runtime.openProfile()}
            className="flex items-center gap-2 rounded-[10px] p-0.5 text-left transition-colors hover:bg-cream md:pr-3"
            aria-label="Open taste profile"
          >
            <span className="grid h-9 w-9 place-items-center rounded-full bg-ink text-[12px] font-medium text-cream">
              {initialsOf(user.name)}
            </span>
            <span className="hidden leading-tight md:block">
              <span className="block text-[13px] font-medium text-ink">{firstNameOf(user.name)}</span>
              <span className="block text-[11.5px] text-muted">Taste profile</span>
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
      className="mobile-tabbar fixed inset-x-0 bottom-0 z-40 grid-cols-3 border-t border-line bg-cream pb-[env(safe-area-inset-bottom)]"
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
            className={`relative flex flex-col items-center gap-1 py-2.5 text-[11px] ${
              active ? "text-ink" : "text-muted"
            }`}
          >
            {active && <span className="absolute inset-x-6 top-0 h-[2px] bg-ink" aria-hidden="true" />}
            <Icon size={18} strokeWidth={1.75} />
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
      <div className="flex flex-col items-center gap-4 text-center">
        <Logo />
        <p className="flex items-center gap-2 text-[13px] text-muted">
          <LoaderCircle size={15} className="spin-slow" />
          Starting the kitchen
        </p>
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
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[80] flex justify-center px-4 md:bottom-8">
      <div
        role="status"
        className="animate-rise pointer-events-auto flex max-w-[560px] items-start gap-3 rounded-[14px] bg-ink px-4 py-3 text-[13px] leading-relaxed text-cream shadow-float"
      >
        <Icon size={16} className={`mt-0.5 shrink-0 ${tone}`} />
        <p className="min-w-0 flex-1 text-cream/90">{toast.message}</p>
        <button
          type="button"
          onClick={() => runtime.dismissToast()}
          className="-mr-1 -mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-lg text-cream/55 transition-colors hover:bg-white/10 hover:text-cream"
          aria-label="Dismiss notification"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}

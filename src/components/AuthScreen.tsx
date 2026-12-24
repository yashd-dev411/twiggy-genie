import { useState, type FormEvent } from "react";
import { ArrowRight, LoaderCircle, ShieldCheck } from "lucide-react";
import { runtime } from "@/lib";
import { CITIES, DIET_LABEL } from "@/core/catalog";
import type { City, Diet } from "@/core/types";
import { HERO_IMAGES } from "@/ui/food";
import { Logo, TwiggyMark } from "@/components/Frame";

type Mode = "signin" | "signup";

export default function AuthScreen() {
  const [mode, setMode] = useState<Mode>("signin");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState<City>("Bengaluru");
  const [diet, setDiet] = useState<Diet>("nonveg");
  const [budget, setBudget] = useState("500");

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result =
        mode === "signin"
          ? await runtime.signIn(email, password)
          : await runtime.signUp({
              name,
              email,
              password,
              city,
              diet,
              budget: Number(budget) || 500,
            });
      if (!result.ok) setError(result.error ?? "That didn't work. Please try again.");
    } catch {
      setError("Something went wrong on my side. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function useDemo() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    const result = await runtime.signInDemo();
    if (!result.ok) {
      setError(result.error ?? "The demo account isn't available right now.");
      setSubmitting(false);
    }
  }

  return (
    <div className="app-shell min-h-dvh p-3 sm:p-5">
      <div className="mx-auto grid min-h-[calc(100dvh-24px)] w-full max-w-[1440px] gap-4 sm:min-h-[calc(100dvh-40px)] lg:grid-cols-[1.04fr_0.96fr]">
        {/* Brand panel */}
        <section className="grain grain-dark relative flex min-h-[330px] flex-col justify-between overflow-hidden rounded-[30px] bg-moss p-7 text-cream sm:p-10 lg:min-h-[calc(100dvh-40px)]">
          <img
            src={HERO_IMAGES.thali}
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[0.38]"
            aria-hidden="true"
          />
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(145deg,rgba(18,36,27,.98)_0%,rgba(18,36,27,.88)_38%,rgba(18,36,27,.35)_100%)]" />
          <div className="pointer-events-none absolute -bottom-24 -right-24 h-[320px] w-[320px] rounded-full bg-sun/20 blur-3xl" />

          <div className="relative z-10 flex items-start justify-between gap-4">
            <Logo dark />
            <span className="hidden items-center gap-2 rounded-full border border-cream/15 bg-cream/[0.06] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-cream/60 sm:inline-flex">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sun opacity-60" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-sun" />
              </span>
              {runtime.isRemote() ? "MCP-connected" : "Local preview"}
            </span>
          </div>

          <div className="relative z-10 mt-10 max-w-[500px]">
            <p className="eyebrow text-cream/50!">Your table, handled</p>
            <h1 className="display mt-4 text-[46px] text-cream sm:text-[60px] xl:text-[74px]">
              Your table,
              <br />
              <em className="text-sun-2">handled.</em>
            </h1>
            <p className="mt-5 max-w-[430px] text-[14.5px] leading-relaxed text-cream/65">
              Tell Genie what you're craving. It reads every menu against your taste profile, builds your cart and
              waits for your yes before a single order goes through.
            </p>
          </div>

          <div className="relative z-10 mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] font-medium uppercase tracking-[0.15em] text-cream/45">
            <span>120 kitchens</span>
            <span className="h-1 w-1 rounded-full bg-cream/25" />
            <span>3,000 dishes</span>
            <span className="h-1 w-1 rounded-full bg-cream/25" />
            <span>6 cities</span>
          </div>
        </section>

        {/* Auth panel */}
        <section className="flex items-center rounded-[30px] border border-ink/[0.08] bg-cream/85 p-6 shadow-card sm:p-10 lg:p-12 xl:p-16">
          <div className="mx-auto w-full max-w-[430px]">
            <div className="mb-8 flex items-center gap-3 sm:hidden">
              <TwiggyMark size={32} />
              <span className="font-display text-[26px] font-semibold leading-none tracking-[-0.05em]">twiggy</span>
            </div>

            <p className="eyebrow">
              <ShieldCheck size={13} />
              Your personal food concierge
            </p>
            <h2 className="display mt-4 text-[38px] leading-[0.98] sm:text-[44px]">
              {mode === "signin" ? (
                <>
                  Welcome back.
                  <br />
                  <em className="text-flame">What's for dinner?</em>
                </>
              ) : (
                <>
                  A seat at
                  <br />
                  <em className="text-flame">your table.</em>
                </>
              )}
            </h2>
            <p className="mt-4 max-w-[380px] text-[14px] leading-relaxed text-ink/60">
              {mode === "signin"
                ? "Sign in to pick up your cart, your usual order and the taste profile Genie checks every dish against."
                : "Create an account in a few seconds. Then tell Genie what you feel like — in English or Hinglish."}
            </p>

            <div
              className="mt-7 grid grid-cols-2 gap-1 rounded-full border border-line bg-paper/55 p-1"
              role="tablist"
              aria-label="Account mode"
            >
              {(["signin", "signup"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={mode === item}
                  onClick={() => switchMode(item)}
                  className={`rounded-full px-4 py-2.5 text-[12.5px] font-semibold transition-colors ${
                    mode === item ? "bg-ink text-cream shadow-sm" : "text-ink/55 hover:text-ink"
                  }`}
                >
                  {item === "signin" ? "Sign in" : "Create account"}
                </button>
              ))}
            </div>

            <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
              {mode === "signup" && (
                <div>
                  <label htmlFor="auth-name" className="mb-1.5 block text-[12px] font-semibold text-ink/70">
                    Your name
                  </label>
                  <input
                    id="auth-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    className="field"
                    placeholder="Aarav Mehta"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    disabled={submitting}
                    required
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="mb-1.5 block text-[12px] font-semibold text-ink/70">
                  Email
                </label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  className="field"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="mb-1.5 block text-[12px] font-semibold text-ink/70">
                  Password
                </label>
                <input
                  id="auth-password"
                  name="password"
                  type="password"
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  className="field"
                  placeholder={mode === "signin" ? "Your password" : "At least 6 characters"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              {mode === "signup" && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="auth-city" className="mb-1.5 block text-[12px] font-semibold text-ink/70">
                      Delivery city
                    </label>
                    <select
                      id="auth-city"
                      name="city"
                      className="field appearance-none"
                      value={city}
                      onChange={(event) => setCity(event.target.value as City)}
                      disabled={submitting}
                    >
                      {CITIES.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="auth-budget" className="mb-1.5 block text-[12px] font-semibold text-ink/70">
                      Usual budget
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[13px] text-muted">
                        ₹
                      </span>
                      <input
                        id="auth-budget"
                        name="budget"
                        type="number"
                        inputMode="numeric"
                        min={100}
                        max={20000}
                        step={50}
                        className="field pl-7!"
                        value={budget}
                        onChange={(event) => setBudget(event.target.value)}
                        disabled={submitting}
                      />
                    </div>
                  </div>
                  <div className="col-span-2">
                    <label htmlFor="auth-diet" className="mb-1.5 block text-[12px] font-semibold text-ink/70">
                      How do you eat?
                    </label>
                    <select
                      id="auth-diet"
                      name="diet"
                      className="field appearance-none"
                      value={diet}
                      onChange={(event) => setDiet(event.target.value as Diet)}
                      disabled={submitting}
                    >
                      <option value="nonveg">{DIET_LABEL.nonveg}</option>
                      <option value="eggetarian">{DIET_LABEL.eggetarian}</option>
                      <option value="veg">{DIET_LABEL.veg}</option>
                      <option value="jain">{DIET_LABEL.jain}</option>
                      <option value="vegan">{DIET_LABEL.vegan}</option>
                    </select>
                  </div>
                </div>
              )}

              {error && (
                <p
                  role="alert"
                  className="rounded-2xl border border-flame/20 bg-flame-soft/70 px-4 py-3 text-[12.5px] leading-relaxed text-flame-2"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="btn btn-sun w-full py-3.5! text-[13.5px]!"
              >
                {submitting ? (
                  <LoaderCircle size={16} className="spin-slow" />
                ) : (
                  <ArrowRight size={16} strokeWidth={2.1} />
                )}
                {submitting ? "One moment…" : mode === "signin" ? "Sign in to Genie" : "Create my account"}
              </button>
            </form>

            <div className="my-5 flex items-center gap-3 text-[10.5px] font-medium uppercase tracking-[0.16em] text-faint">
              <span className="h-px flex-1 bg-line" />
              or skip the form
              <span className="h-px flex-1 bg-line" />
            </div>

            <button
              type="button"
              onClick={() => void useDemo()}
              disabled={submitting}
              className="group flex w-full items-center justify-between gap-3 rounded-[20px] border border-line bg-paper/45 px-4 py-3.5 text-left transition-colors hover:border-ink/20 hover:bg-paper/75"
            >
              <span>
                <span className="block text-[13px] font-semibold text-ink">Explore the demo account</span>
                <span className="mt-0.5 block text-[11.5px] text-muted">
                  Aarav's kitchen in Bengaluru · vegetarian, no peanuts
                </span>
              </span>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-cream transition-transform group-hover:translate-x-0.5">
                <ArrowRight size={15} />
              </span>
            </button>

            <p className="mt-5 text-center text-[11.5px] leading-relaxed text-muted">
              Demo credentials for the sign-in form: <span className="font-medium text-ink/70">demo@twiggy.in</span> /{" "}
              <span className="font-medium text-ink/70">genie123</span>.{" "}
              {runtime.isRemote()
                ? "Accounts, carts and orders are saved on the Twiggy server."
                : "This standalone preview keeps accounts in this browser."}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

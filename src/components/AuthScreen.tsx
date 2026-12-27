import { useState, type FormEvent } from "react";
import { ArrowRight, LoaderCircle, ShieldCheck } from "lucide-react";
import { runtime } from "@/lib";
import { CITIES, DIET_LABEL } from "@/core/catalog";
import type { City, Diet } from "@/core/types";
import { HERO_IMAGES } from "@/ui/food";
import { Logo, TwiggyMark } from "@/components/Frame";
import BlurText from "@/components/bits/BlurText";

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
      <div className="mx-auto grid min-h-[calc(100dvh-24px)] w-full max-w-[1360px] gap-4 sm:min-h-[calc(100dvh-40px)] lg:grid-cols-[1.02fr_0.98fr]">
        {/* Cover panel: one real dish, then the promise on solid moss. */}
        <section className="relative flex min-h-[340px] flex-col overflow-hidden rounded-[20px] bg-moss text-cream">
          <div className="relative min-h-[180px] flex-1">
            <img src={HERO_IMAGES.thali} alt="A North Indian thali" className="h-full w-full object-cover" />
            <div className="absolute inset-x-4 top-4 flex items-center justify-between gap-3">
              <span className="inline-flex items-center rounded-lg bg-cream px-2.5 py-2">
                <Logo />
              </span>
              <span className="hidden items-center gap-2 rounded-lg bg-moss/90 px-3 py-2 text-[12px] text-cream/85 sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-sun" />
                {runtime.isRemote() ? "MCP-connected" : "Local preview"}
              </span>
            </div>
            <p className="absolute bottom-4 left-4 max-w-[300px] rounded-lg bg-cream/95 px-3.5 py-2.5 text-[12px] leading-snug text-ink">
              Tonight's plate, picked from your city's kitchens and checked against your rules.
            </p>
          </div>

          <div className="px-6 pb-7 pt-7 sm:px-10 sm:pb-9 sm:pt-8">
            <p className="text-[12px] text-cream/60">Your food concierge</p>
            <h1 className="mt-2">
              <BlurText
                text="Food, sorted"
                animateBy="words"
                direction="top"
                delay={90}
                stepDuration={0.45}
                className="display text-[42px] leading-[1] text-cream sm:text-[54px] xl:text-[62px]"
              />
              <BlurText
                text="by conversation."
                animateBy="words"
                direction="top"
                delay={90}
                stepDuration={0.45}
                className="display text-[42px] leading-[1] text-sun-2 sm:text-[54px] xl:text-[62px]"
              />
            </h1>
            <p className="mt-4 max-w-[430px] text-[14px] leading-relaxed text-cream/70">
              Say what you feel like, in English or Hinglish. Genie reads every menu against your taste profile, builds
              the cart, and waits for your yes before it orders.
            </p>
            <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-3 border-t border-cream/15 pt-5 text-[12px]">
              {[
                ["120", "kitchens"],
                ["3,000", "dishes"],
                ["6", "cities"],
              ].map(([value, label]) => (
                <div key={label} className="flex items-baseline gap-2">
                  <dt className="mono text-[15px] text-cream">{value}</dt>
                  <dd className="text-cream/55">{label}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Form panel */}
        <section className="flex items-center rounded-[20px] border border-line bg-cream p-6 sm:p-10 lg:p-12 xl:p-14">
          <div className="mx-auto w-full max-w-[420px]">
            <div className="mb-7 flex items-center gap-2.5 sm:hidden">
              <TwiggyMark size={28} />
              <span className="font-display text-[24px] font-semibold leading-none tracking-[-0.035em]">twiggy</span>
            </div>

            <p className="eyebrow">
              <ShieldCheck size={15} strokeWidth={1.75} className="text-sage-deep" />
              Profile-checked ordering
            </p>
            <h2 className="display mt-3 text-[34px] leading-[1.02] sm:text-[40px]">
              {mode === "signin" ? "Sign in to Genie" : "Create your account"}
            </h2>
            <p className="mt-3 max-w-[380px] text-[13.5px] leading-relaxed text-ink/65">
              {mode === "signin"
                ? "Pick up your cart, your usual order and the taste profile Genie checks every dish against."
                : "It takes a few seconds. Then tell Genie what you feel like, in English or Hinglish."}
            </p>

            <div
              className="mt-7 grid grid-cols-2 gap-1 rounded-[12px] border border-line bg-paper p-1"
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
                  className={`rounded-[9px] px-4 py-2.5 text-[13px] font-medium transition-colors ${
                    mode === item ? "bg-ink text-cream" : "text-ink/60 hover:text-ink"
                  }`}
                >
                  {item === "signin" ? "Sign in" : "Create account"}
                </button>
              ))}
            </div>

            <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
              {mode === "signup" && (
                <div>
                  <label htmlFor="auth-name" className="mb-1.5 block text-[12.5px] font-medium text-ink/75">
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
                <label htmlFor="auth-email" className="mb-1.5 block text-[12.5px] font-medium text-ink/75">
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
                <label htmlFor="auth-password" className="mb-1.5 block text-[12.5px] font-medium text-ink/75">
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
                    <label htmlFor="auth-city" className="mb-1.5 block text-[12.5px] font-medium text-ink/75">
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
                    <label htmlFor="auth-budget" className="mb-1.5 block text-[12.5px] font-medium text-ink/75">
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
                    <label htmlFor="auth-diet" className="mb-1.5 block text-[12.5px] font-medium text-ink/75">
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
                  className="rounded-[12px] border border-flame/25 bg-flame-soft px-4 py-3 text-[12.5px] leading-relaxed text-flame-2"
                >
                  {error}
                </p>
              )}

              <button type="submit" disabled={submitting} className="btn btn-ink w-full py-3.5! text-[14px]!">
                {submitting ? (
                  <LoaderCircle size={16} className="spin-slow" />
                ) : (
                  <ArrowRight size={16} strokeWidth={1.9} />
                )}
                {submitting ? "One moment…" : mode === "signin" ? "Sign in" : "Create account"}
              </button>
            </form>

            <div className="my-5 flex items-center gap-3 text-[12px] text-faint">
              <span className="h-px flex-1 bg-line" />
              or skip the form
              <span className="h-px flex-1 bg-line" />
            </div>

            <button
              type="button"
              onClick={() => void useDemo()}
              disabled={submitting}
              className="group flex w-full items-center justify-between gap-3 rounded-[12px] border border-line bg-paper/60 px-4 py-3.5 text-left transition-colors hover:border-line-strong hover:bg-paper"
            >
              <span>
                <span className="block text-[13.5px] font-medium text-ink">Use the demo account</span>
                <span className="mt-0.5 block text-[12px] text-muted">
                  Aarav in Bengaluru · vegetarian, no peanuts · ₹500 budget
                </span>
              </span>
              <ArrowRight size={16} strokeWidth={1.75} className="shrink-0 text-ink/60" />
            </button>

            <p className="mt-5 text-[12px] leading-relaxed text-muted">
              Demo login for the form: <span className="font-medium text-ink/75">demo@twiggy.in</span> /{" "}
              <span className="font-medium text-ink/75">genie123</span>.{" "}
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

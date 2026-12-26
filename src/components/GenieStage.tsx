import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  Activity,
  ArrowUp,
  CakeSlice,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Clock,
  Flame,
  History,
  Leaf,
  MapPin,
  Mic,
  Plus,
  ShieldCheck,
  Sparkles,
  Star,
  UtensilsCrossed,
  Volume2,
} from "lucide-react";
import {
  DIET_LABEL,
  RESTAURANTS,
  baseDishName,
  categoryForDish,
  etaCopy,
  getDish,
  getRestaurant,
  inr,
  menuFor,
} from "@/core/catalog";
import type { ChatCard, ChatMessage, Dish, Preview, QuickReply, ToolRun } from "@/core/types";
import { runtime, useRuntime } from "@/lib";
import { CATEGORY_IMAGE, HERO_IMAGES } from "@/ui/food";
import { clockTime } from "@/ui/format";
import { GenieOrb, VegMark } from "@/components/Frame";
import { OrderTracker } from "@/components/Orders";

const CITY_HAS_DESSERT: Set<string> = new Set(
  RESTAURANTS.filter((r) => menuFor(r.id).some((dish) => categoryForDish(dish) === "dessert")).map((r) => r.city),
);

type IconComponent = typeof Flame;

function starterChips(city: string): Array<{ label: string; value: string; icon: IconComponent; tint: string }> {
  const hasDessert = CITY_HAS_DESSERT.has(city);
  return [
    { label: "Something spicy, under ₹300", value: "Something spicy, under ₹300", icon: Flame, tint: "text-flame" },
    { label: "A light Jain lunch", value: "A light Jain lunch", icon: Leaf, tint: "text-sage-deep" },
    hasDessert
      ? { label: "A dessert under ₹150", value: "A dessert under ₹150", icon: CakeSlice, tint: "text-sun-3" }
      : { label: "A biryani for two", value: "A biryani for two", icon: UtensilsCrossed, tint: "text-sun-3" },
    { label: "Surprise me with dinner", value: "Surprise me with dinner", icon: Sparkles, tint: "text-ink" },
  ];
}

interface ContextChip {
  label: string;
  prompt: string;
  reason?: string;
}

function localContext(city: string): { context_line: string; suggestions: ContextChip[] } {
  const hour = new Date().getHours();
  const part = hour < 5 ? "Late night" : hour < 11 ? "Morning" : hour < 16 ? "Afternoon" : hour < 19 ? "Evening" : hour < 23 ? "Night" : "Late night";
  const timeChip =
    hour < 5
      ? { label: "A cosy late-night dinner under ₹350", prompt: "A cosy late-night dinner under ₹350" }
      : hour < 11
        ? { label: "A light breakfast under ₹250", prompt: "A light breakfast under ₹250" }
        : hour < 16
          ? { label: "A light lunch under ₹300", prompt: "A light lunch under ₹300" }
          : hour < 19
            ? { label: "A quick dinner under ₹350", prompt: "A quick dinner under ₹350" }
            : hour < 23
              ? { label: "A cosy dinner under ₹350", prompt: "A cosy dinner under ₹350" }
              : { label: "A cosy late-night dinner under ₹350", prompt: "A cosy late-night dinner under ₹350" };
  return {
    context_line: `${part} in ${city} · time-of-day picks`,
    suggestions: [
      { ...timeChip, reason: `A ${part.toLowerCase()} pick that fits the hour.` },
      { label: "A light Jain meal", prompt: "A light Jain meal under ₹300", reason: "Lighter plates suit this time." },
    ],
  };
}

/** Time-of-day and weather suggestions from the server's /api/context (local fallback when offline). */
function ContextSuggestions({ city, busy }: { city: string; busy: boolean }) {
  const [context, setContext] = useState<{ context_line: string; suggestions: ContextChip[] } | null>(null);
  useEffect(() => {
    let active = true;
    setContext(null);
    fetch(`/api/context?city=${encodeURIComponent(city)}`, { headers: { Accept: "application/json" } })
      .then(async (res) => (res.ok ? ((await res.json()) as { context_line?: string; suggestions?: ContextChip[] }) : null))
      .then((data) => {
        if (!active) return;
        if (data?.context_line && data.suggestions?.length) setContext({ context_line: data.context_line, suggestions: data.suggestions });
        else setContext(localContext(city));
      })
      .catch(() => {
        if (active) setContext(localContext(city));
      });
    return () => {
      active = false;
    };
  }, [city]);
  if (!context) return null;
  const starterPrompts = new Set(starterChips(city).map((chip) => chip.value));
  const visible = context.suggestions.filter((chip) => !starterPrompts.has(chip.prompt));
  if (visible.length === 0) {
    return (
      <p className="mt-4 flex items-center gap-1.5 text-[11.5px] font-medium text-muted">
        <Clock size={12} className="shrink-0 text-flame" />
        {context.context_line}
      </p>
    );
  }
  return (
    <div className="mt-4 rounded-[18px] border border-ink/[0.07] bg-white/45 px-3.5 py-3">
      <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-muted">
        <Clock size={12} className="shrink-0 text-flame" />
        {context.context_line}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {visible.map((chip) => (
          <button
            key={chip.prompt}
            type="button"
            disabled={busy}
            onClick={() => void runtime.sendMessage(chip.prompt)}
            title={chip.reason}
            className="inline-flex items-center gap-1.5 rounded-full border border-ink/[0.09] bg-cream/70 px-3 py-2 text-[11.5px] font-medium text-ink/75 transition-colors hover:border-ink/20 hover:bg-white disabled:opacity-50"
          >
            <Sparkles size={11} className="text-sun-3" />
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function guardLine(diet: string, allergens: string[], budget: number): string {
  const bits: string[] = [];
  bits.push(diet === "nonveg" ? "Non-veg" : DIET_LABEL[diet as keyof typeof DIET_LABEL] ?? diet);
  for (const allergen of allergens) bits.push(`no ${allergen.replace("tree_nut", "tree nuts").replace("_", " ")}`);
  bits.push(`${inr(budget)} usual budget`);
  return bits.join(" · ");
}

function readAloud(text: string): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-IN";
    utterance.rate = 1.02;
    utterance.pitch = 1.02;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Speech output is a progressive enhancement; ignore synthesis failures.
  }
}

// ---------------------------------------------------------------------------
// Stage shell
// ---------------------------------------------------------------------------

export default function GenieStage() {
  const state = useRuntime();
  const hasConversation = state.messages.length > 0;
  return (
    <section className="grain flex h-full min-h-0 flex-col overflow-hidden rounded-[30px] border border-ink/[0.08] bg-cream/[0.94] shadow-card">
      <div className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-7 sm:pt-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <GenieOrb size={34} />
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <h1 className="font-display text-[20px] font-semibold leading-none tracking-[-0.03em]">Genie</h1>
              <span className="hidden text-[10px] font-semibold uppercase tracking-[0.16em] text-faint sm:inline">
                by Twiggy
              </span>
            </div>
            <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
              <span
                className={`h-1.5 w-1.5 rounded-full ${state.busy ? "animate-breathe bg-flame" : "bg-[#3f8f5f]"}`}
              />
              {state.busy ? "Working on it…" : hasConversation ? "Here to help · knows your profile" : "Your food concierge · knows your profile"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => runtime.openEngine()}
            className="pill hidden! border-ink/10! bg-cream/65! px-3! py-2! text-[11px]! font-semibold! sm:inline-flex!"
            title="See the MCP tool contract and Genie's evaluation results"
          >
            <Activity size={13} className="text-sage-deep" />
            {runtime.isRemote() ? "MCP · live" : "Local preview"}
          </button>
          {hasConversation && (
            <button
              type="button"
              onClick={() => void runtime.newChat()}
              disabled={state.busy}
              className="pill border-ink/10! bg-cream/65! px-3! py-2.5! text-[11.5px]! font-semibold!"
              title="Start a new chat. Your cart is kept; any pending confirmation is cancelled."
            >
              <Plus size={13} />
              New chat
            </button>
          )}
        </div>
      </div>

      {hasConversation ? <ChatThread /> : <Landing />}
      <Composer />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Landing
// ---------------------------------------------------------------------------

function Landing() {
  const state = useRuntime();
  const user = state.user;
  if (!user) return null;
  const chips = starterChips(user.city);
  return (
    <div className="landing-scroll thin-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-2 pt-3 sm:px-8 sm:pt-4 lg:px-10">
      <div className="mx-auto flex min-h-full w-full max-w-[1120px] flex-col justify-center py-2 lg:py-4">
        <div className="landing-hero">
          <div className="min-w-0">
            <p className="eyebrow">
              <Sparkles size={13} className="text-flame" />
              Your food concierge
              <span className="hidden h-1 w-1 rounded-full bg-faint sm:inline-block" />
              <span className="hidden sm:inline">English or Hinglish</span>
            </p>
            <h2 className="display mt-4 text-[46px] text-ink sm:text-[56px] md:text-[64px] xl:text-[70px]">
              Say the word.
              <br />
              <em className="text-flame">We'll sort</em>
              <br />
              dinner.
            </h2>
            <p className="mt-5 max-w-[470px] text-pretty text-[14.5px] leading-[1.7] text-ink/65 sm:text-[15px]">
              Tell Genie a craving, a budget or just a mood. It searches the kitchens open near you, reads every dish
              against your taste profile, and builds a cart you approve before it's ordered.
            </p>

            <div className="mt-6 flex flex-wrap gap-2">
              {state.orders.length > 0 && (
                <button
                  type="button"
                  disabled={state.busy}
                  onClick={() => void runtime.sendMessage("my usual")}
                  title="Rebuild your last order, checked against your profile"
                  className="group inline-flex items-center gap-2 rounded-full border border-sage-deep/25 bg-sage/55 px-3.5 py-2.5 text-[12.5px] font-semibold text-ink shadow-[0_1px_0_rgba(255,255,255,.7)_inset] transition-all duration-200 hover:-translate-y-0.5 hover:border-sage-deep/45 hover:bg-sage/80 disabled:opacity-50"
                >
                  <History size={14} strokeWidth={2} className="text-sage-deep" />
                  My usual
                </button>
              )}
              {chips.map((chip) => {
                const Icon = chip.icon;
                return (
                  <button
                    key={chip.value}
                    type="button"
                    disabled={state.busy}
                    onClick={() => void runtime.sendMessage(chip.value)}
                    className="group inline-flex items-center gap-2 rounded-full border border-ink/[0.1] bg-white/62 px-3.5 py-2.5 text-[12.5px] font-medium text-ink shadow-[0_1px_0_rgba(255,255,255,.7)_inset] transition-all duration-200 hover:-translate-y-0.5 hover:border-ink/20 hover:bg-white/90 disabled:opacity-50"
                  >
                    <Icon size={14} strokeWidth={2} className={chip.tint} />
                    {chip.label}
                  </button>
                );
              })}
            </div>

            <ContextSuggestions city={user.city} busy={state.busy} />

            <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] leading-relaxed text-muted">
              <ShieldCheck size={13} className="shrink-0 text-sage-deep" />
              <span>
                Genie checks your profile: <span className="font-semibold text-ink/70">{guardLine(user.diet, user.allergens, user.budget)}</span>.
              </span>
              <button
                type="button"
                onClick={() => runtime.openProfile()}
                className="-my-1 inline-flex min-h-7 items-center px-1.5 font-semibold text-ink underline decoration-ink/20 underline-offset-4 transition-colors hover:decoration-ink"
              >
                Edit
              </button>
            </p>
          </div>

          {/* Editorial food collage — shown only when the stage is wide enough. */}
          <div className="landing-art relative ml-auto h-[382px] w-full max-w-[404px]" aria-hidden="true">
            <div className="art-photo-main absolute right-1 top-1 h-[326px] w-[248px] rotate-[2.5deg] overflow-hidden rounded-[34px] border-[5px] border-cream bg-paper-deep">
              <img src={HERO_IMAGES.thali} alt="" className="h-full w-full object-cover" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/85 via-ink/25 to-transparent p-5 pt-16 text-cream">
                <p className="text-[9.5px] font-semibold uppercase tracking-[0.18em] text-cream/65">Tonight's table</p>
                <p className="mt-1.5 font-display text-[24px] leading-none tracking-[-0.02em]">Handled by Genie.</p>
              </div>
            </div>

            <div className="art-photo-small absolute -left-1 bottom-[42px] z-10 h-[152px] w-[172px] -rotate-[6deg] overflow-hidden rounded-[28px] border-[5px] border-cream bg-paper-deep">
              <img src={HERO_IMAGES.biryani} alt="" className="h-full w-full object-cover" />
            </div>

            <div className="absolute left-[112px] top-[4px] z-20 inline-flex -rotate-[4deg] items-center gap-1.5 rounded-full bg-sun px-3.5 py-2 text-[10.5px] font-semibold text-ink shadow-float">
              <ShieldCheck size={13} strokeWidth={2.1} />
              Checked against your profile
            </div>

            <div className="absolute bottom-[2px] right-0 z-20 flex rotate-[1.5deg] items-center gap-2.5 rounded-[20px] border border-ink/[0.06] bg-cream px-3.5 py-2.5 shadow-float">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-sage text-ink">
                <Star size={13} fill="currentColor" />
              </span>
              <span className="leading-tight">
                <span className="block text-[9.5px] font-semibold uppercase tracking-[0.15em] text-muted">Top pick nearby</span>
                <span className="mt-0.5 block text-[12px] font-semibold">Biryani · from 24 min</span>
              </span>
            </div>

            <div className="absolute right-[6px] top-[268px] z-20 inline-flex rotate-[2deg] items-center gap-1.5 rounded-full border border-ink/[0.06] bg-cream px-3 py-1.5 text-[10.5px] font-medium text-ink shadow-float">
              <span className="h-1.5 w-1.5 rounded-full bg-[#3f8f5f]" />
              4.8 · loved near you
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Chat thread
// ---------------------------------------------------------------------------

function ChatThread() {
  const state = useRuntime();
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (stickRef.current) el.scrollTop = el.scrollHeight;
  }, [state.messages]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = true;
    el.scrollTop = el.scrollHeight;
  }, []);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="thin-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-3 pt-3 sm:px-7 sm:pt-5"
      aria-live="polite"
      aria-label="Conversation with Genie"
    >
      <div className="mx-auto flex w-full max-w-[860px] flex-col gap-6 sm:gap-7">
        <div className="flex items-center gap-3 text-[9.5px] font-semibold uppercase tracking-[0.2em] text-faint">
          <span className="h-px flex-1 bg-line" />
          Today
          <span className="h-px flex-1 bg-line" />
        </div>
        {state.messages.map((message) =>
          message.role === "user" ? (
            <UserBubble key={message.id} message={message} />
          ) : (
            <AssistantTurn key={message.id} message={message} />
          ),
        )}
      </div>
    </div>
  );
}

function UserBubble({ message }: { message: ChatMessage }) {
  return (
    <div className="animate-rise flex justify-end">
      <div className="max-w-[88%] sm:max-w-[74%]">
        <p className="whitespace-pre-line rounded-[24px] rounded-br-[8px] bg-ink px-4 py-3 text-[14px] leading-[1.55] text-cream shadow-card">
          {message.text}
        </p>
      </div>
    </div>
  );
}

function AssistantTurn({ message }: { message: ChatMessage }) {
  const isOrderUpdate = message.kind === "order_update";
  if (isOrderUpdate) return <OrderUpdate message={message} />;

  const streaming = Boolean(message.streaming);
  const runs = message.tool_runs ?? [];
  const hasText = message.text.length > 0;
  const hasCards = (message.cards ?? []).some((card) => card.type !== "quick_replies");
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

  return (
    <div className="animate-rise flex gap-3 sm:gap-3.5">
      <div className="mt-0.5 shrink-0">
        <GenieOrb size={32} />
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        {runs.length > 0 && <ToolTrace runs={runs} />}

        {streaming && !hasText && runs.length === 0 && (
          <div className="flex items-center gap-2.5 rounded-[20px] border border-ink/[0.07] bg-white/55 px-4 py-3.5 text-[13px] text-muted">
            <span className="flex items-center gap-1">
              <span className="typing-dot inline-block h-1.5 w-1.5 rounded-full bg-ink/60" />
              <span className="typing-dot inline-block h-1.5 w-1.5 rounded-full bg-ink/60" />
              <span className="typing-dot inline-block h-1.5 w-1.5 rounded-full bg-ink/60" />
            </span>
            Genie is thinking
          </div>
        )}

        {hasText && (
          <p
            className={`whitespace-pre-line text-pretty text-[14.5px] leading-[1.68] text-ink/90 sm:text-[15px] ${
              streaming ? "stream-caret" : ""
            }`}
          >
            {message.text}
          </p>
        )}

        {(message.cards ?? []).map((card, index) => (
          <CardBody key={`${message.id}-${index}`} card={card} />
        ))}

        {!streaming && (
          <div className="flex items-center gap-2.5 pt-0.5 text-faint">
            {canSpeak && hasText && message.text.length > 24 && (
              <button
                type="button"
                onClick={() => readAloud(message.text)}
                className="-ml-1 inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-ink/[0.06] hover:text-ink"
                aria-label="Read this reply aloud"
                title="Read aloud"
              >
                <Volume2 size={14} />
              </button>
            )}
            {hasText && <span className="text-[10.5px] tabular-nums">{clockTime(message.created_at)}</span>}
            {!hasText && hasCards && <span className="sr-only">Genie sent cards below</span>}
          </div>
        )}
      </div>
    </div>
  );
}

function OrderUpdate({ message }: { message: ChatMessage }) {
  const state = useRuntime();
  const order = state.orders.find((item) => item.id === message.order_id);
  return (
    <div className="animate-rise flex gap-3 sm:gap-3.5">
      <div className="mt-0.5 shrink-0">
        <GenieOrb size={28} />
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-[13px] leading-[1.65] text-ink/75">
          <span className="inline-flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.17em] text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-[#3f8f5f]" />
            Order update
          </span>
          <span className="min-w-0 flex-1">{message.text}</span>
          {order && message.order_id && (
            <button
              type="button"
              onClick={() => runtime.openTracker(message.order_id as string)}
              className="shrink-0 text-[11.5px] font-semibold text-ink underline decoration-ink/20 underline-offset-4 transition-colors hover:decoration-ink"
            >
              View order
            </button>
          )}
        </div>
        {(message.cards ?? []).map((card, index) => (
          <CardBody key={`${message.id}-${index}`} card={card} />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tool trace
// ---------------------------------------------------------------------------

function RunGlyph({ status }: { status: ToolRun["status"] }) {
  if (status === "running") {
    return <span className="spin-slow inline-block h-3.5 w-3.5 shrink-0 rounded-full border-2 border-flame/25 border-t-flame" aria-hidden="true" />;
  }
  if (status === "error") return <CircleAlert size={14} className="shrink-0 text-flame" aria-hidden="true" />;
  return <CheckCircle2 size={14} className="shrink-0 text-sage-deep" aria-hidden="true" />;
}

function ToolTrace({ runs }: { runs: ToolRun[] }) {
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const anyRunning = runs.some((run) => run.status === "running");
  const anyError = runs.some((run) => run.status === "error");
  const totalMs = runs.reduce((sum, run) => sum + run.duration_ms, 0);

  function toggle(id: string) {
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="overflow-hidden rounded-[18px] border border-ink/[0.085] bg-white/55 shadow-[0_1px_0_rgba(255,255,255,.6)_inset]">
      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.17em] text-muted">
          <Activity size={13} className={anyRunning ? "animate-pulse text-flame" : anyError ? "text-flame" : "text-sage-deep"} />
          {anyRunning ? "Genie is working" : "Tool calls"}
        </div>
        <span className="font-mono text-[10px] tabular-nums text-faint">
          {runs.length} {runs.length === 1 ? "step" : "steps"}
          {!anyRunning && totalMs > 0 ? ` · ${totalMs}ms` : ""}
        </span>
      </div>
      <ul className="border-t border-ink/[0.065]">
        {runs.map((run) => {
          const open = openIds.has(run.id);
          return (
            <li key={run.id} className="border-b border-ink/[0.055] last:border-b-0">
              <button
                type="button"
                onClick={() => toggle(run.id)}
                aria-expanded={open}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left transition-colors hover:bg-ink/[0.03]"
              >
                <RunGlyph status={run.status} />
                <span className="shrink-0 font-mono text-[10.5px] font-medium text-ink/80">{run.name}</span>
                <span className={`min-w-0 flex-1 truncate text-[11.5px] ${run.status === "running" ? "shimmer text-muted" : run.status === "error" ? "text-flame-2" : "text-muted"}`}>
                  {run.status === "running" ? "Working…" : run.summary}
                </span>
                {run.status !== "running" && (
                  <span className="hidden shrink-0 font-mono text-[9.5px] tabular-nums text-faint sm:inline">
                    {run.duration_ms}ms
                  </span>
                )}
                <ChevronDown
                  size={12}
                  className={`shrink-0 text-faint transition-transform ${open ? "rotate-180" : ""}`}
                  aria-hidden="true"
                />
              </button>
              {open && (
                <div className="mx-3.5 mb-3 rounded-[14px] bg-ink/[0.045] px-3.5 py-3 font-mono text-[10.5px] leading-[1.6] text-ink/70">
                  <p className="mb-1 text-[9px] font-semibold uppercase tracking-[0.17em] text-faint">Arguments</p>
                  <pre className="whitespace-pre-wrap break-words">{JSON.stringify(run.args, null, 2)}</pre>
                  {run.result !== undefined && (
                    <>
                      <p className="mb-1 mt-2.5 text-[9px] font-semibold uppercase tracking-[0.17em] text-faint">Result</p>
                      <pre className="whitespace-pre-wrap break-words">{JSON.stringify(run.result, null, 2)}</pre>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cards below assistant messages
// ---------------------------------------------------------------------------

function CardBody({ card }: { card: ChatCard }) {
  switch (card.type) {
    case "dish_cards":
      return <DishCards card={card} />;
    case "preview":
      return <PreviewCard preview={card.preview} stage={card.stage} />;
    case "quick_replies":
      return <QuickReplyRow replies={card.replies} />;
    case "order":
      return <OrderCard orderId={card.order_id} />;
    case "notice":
      return (
        <div
          className={`rounded-[18px] border px-4 py-3 text-[12.5px] leading-relaxed ${
            card.tone === "warn" ? "border-sun/40 bg-sun/15 text-ink/80" : "border-ink/10 bg-white/55 text-ink/70"
          }`}
        >
          <p className="font-semibold text-ink/85">{card.title}</p>
          <p className="mt-1">{card.body}</p>
        </div>
      );
  }
}

function QuickReplyRow({ replies }: { replies: QuickReply[] }) {
  const state = useRuntime();
  if (!replies.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {replies.map((reply, index) => (
        <button
          key={`${reply.label}-${index}`}
          type="button"
          disabled={state.busy}
          onClick={() => void runtime.quickReply(reply)}
          className="pill border-ink/[0.11]! bg-cream/75! px-3.5! py-2.5! text-[12px]! font-medium! hover:-translate-y-0.5"
        >
          {reply.label}
        </button>
      ))}
    </div>
  );
}

function DishCards({
  card,
}: {
  card: Extract<ChatCard, { type: "dish_cards" }>;
}) {
  const state = useRuntime();
  const dishes = card.dish_ids.map((id) => getDish(id)).filter((dish): dish is Dish => Boolean(dish));
  if (!dishes.length) return null;
  const interactive = card.interactive;
  return (
    <div className="space-y-2.5">
      {(card.title || card.subtitle) && (
        <div>
          {card.title && <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-muted">{card.title}</p>}
          {card.subtitle && <p className="mt-1 text-[12px] leading-relaxed text-ink/55">{card.subtitle}</p>}
        </div>
      )}
      <div className={interactive ? "grid gap-2.5 sm:grid-cols-3" : "grid gap-2.5 sm:grid-cols-2"}>
        {dishes.map((dish) => {
          const restaurant = getRestaurant(dish.restaurant_id);
          const category = categoryForDish(dish);
          const action = { kind: "add_dish" as const, dish_id: dish.id, quantity: 1 };
          return (
            <article
              key={dish.id}
              className="group flex min-w-0 flex-col overflow-hidden rounded-[22px] border border-ink/[0.085] bg-cream shadow-[0_1px_0_rgba(255,255,255,.65)_inset] transition-shadow duration-200 hover:shadow-card"
            >
              <div className="relative aspect-[16/10] overflow-hidden bg-paper-deep">
                <img
                  src={CATEGORY_IMAGE[category]}
                  alt={baseDishName(dish.name)}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.035]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-ink/35 via-transparent to-transparent" />
                <span className="absolute left-2.5 top-2.5 inline-flex h-6 w-6 items-center justify-center rounded-[7px] bg-cream/95 shadow-sm">
                  <VegMark vegType={dish.veg_type} />
                </span>
                {dish.rating >= 4.2 && (
                  <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-ink/75 px-2 py-1 text-[10px] font-semibold text-cream backdrop-blur">
                    <Star size={10} fill="currentColor" /> {dish.rating.toFixed(1)}
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col p-3.5">
                <p className="line-clamp-2 text-[13px] font-semibold leading-snug tracking-[-0.01em]">{baseDishName(dish.name)}</p>
                <p className="mt-1 truncate text-[11px] text-muted">
                  {restaurant?.name ?? "Twiggy kitchen"} · spice {dish.spice_level}/5
                </p>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold tracking-[-0.02em]">{inr(dish.price)}</span>
                  {interactive && (
                    <button
                      type="button"
                      disabled={state.busy}
                      onClick={() => void runtime.runAction(action, runtime.labelForAction(action))}
                      className="inline-flex items-center gap-1 rounded-full bg-ink px-3 py-2 text-[11.5px] font-semibold text-cream transition-colors hover:bg-ink-soft disabled:opacity-45"
                    >
                      <Plus size={12} strokeWidth={2.4} />
                      {state.busy ? "One sec…" : card.action_label ?? "Add this"}
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function PreviewCard({ preview, stage }: { preview: Preview; stage: "confirm" | "second" }) {
  const state = useRuntime();
  const live = runtime.isLiveConfirmation(preview.confirmation_id, stage);
  const active = live && !state.busy;
  const needsSecond = preview.large_order || preview.over_budget;
  const actionLabel =
    stage === "second" ? "Yes, place it" : needsSecond ? "Yes, continue with my order" : "Yes, place my order";

  function confirm() {
    if (!active) return;
    void runtime.runAction(
      { kind: "confirm_preview", confirmation_id: preview.confirmation_id, stage },
      actionLabel,
    );
  }

  function decline() {
    if (state.busy) return;
    void runtime.runAction({ kind: "decline_preview" }, "No — not yet");
  }

  const liveLabel = live
    ? stage === "second"
      ? "One last yes"
      : preview.large_order
        ? "Above ₹2,000 · two yeses"
        : preview.over_budget
          ? "Over budget · two yeses"
          : "Awaiting your yes"
    : "Out of date";

  return (
    <section
      className={`overflow-hidden rounded-[24px] border bg-cream shadow-[0_1px_0_rgba(255,255,255,.7)_inset,0_18px_36px_-28px_rgba(22,36,28,.4)] transition-opacity ${
        live ? "border-ink/[0.12] opacity-100" : "border-ink/[0.07] opacity-[0.68]"
      }`}
      aria-label="Order preview"
    >
      <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-4 sm:px-5">
        <div>
          <p className="text-[9.5px] font-semibold uppercase tracking-[0.19em] text-muted">Final check</p>
          <h3 className="mt-1.5 font-display text-[23px] leading-[1.02] tracking-[-0.025em]">
            {preview.restaurant.name}
          </h3>
          <p className="mt-1 text-[11.5px] text-muted">
            {preview.restaurant.cuisine} · {preview.restaurant.rating.toFixed(1)}★ · {etaCopy(preview.eta_minutes)} ETA
          </p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[10px] font-semibold ${
            live ? "bg-sun/55 text-ink" : "bg-ink/[0.06] text-muted"
          }`}
        >
          {live ? (
            stage === "second" ? (
              <ShieldCheck size={12} />
            ) : (
              <span className="h-1.5 w-1.5 rounded-full bg-ink/70" />
            )
          ) : (
            <span className="h-1.5 w-1.5 rounded-full bg-faint" />
          )}
          {liveLabel}
        </span>
      </div>

      {stage === "second" && (
        <p className="mx-4 mb-3 rounded-[16px] border border-sun/60 bg-sun/20 px-3.5 py-2.5 text-[12px] leading-relaxed text-ink/80 sm:mx-5">
          {preview.large_order
            ? "This is the extra check for orders above ₹2,000."
            : "This is the extra check for orders over your usual budget."}{" "}
          One more yes and I'll send it to the kitchen.
        </p>
      )}

      <div className="px-4 sm:px-5">
        <div className="divide-y divide-ink/[0.06] rounded-[18px] border border-ink/[0.07] bg-white/55">
          {preview.items.map((item) => {
            const dish = getDish(item.dish_id);
            const image = dish ? CATEGORY_IMAGE[categoryForDish(dish)] : CATEGORY_IMAGE.other;
            return (
              <div key={item.dish_id} className="flex items-center gap-3 px-3 py-2.5">
                <img src={image} alt="" className="h-11 w-11 shrink-0 rounded-[13px] object-cover" loading="lazy" />
                <VegMark vegType={item.veg_type} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold tracking-[-0.01em]">{item.name}</p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {item.qty > 1 ? `${item.qty} × ${inr(item.price)}` : "1 plate"}
                  </p>
                </div>
                <span className="shrink-0 text-[13px] font-semibold tabular-nums">{inr(item.line_total)}</span>
              </div>
            );
          })}
        </div>

        <div className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-1 text-[11.5px] text-muted">
          <span className="flex items-start gap-1.5">
            <MapPin size={12} className="mt-0.5 shrink-0" />
            <span className="min-w-0">
              {preview.address.label}, {preview.restaurant.city}
            </span>
          </span>
          <span className="flex items-start gap-1.5">
            <Clock size={12} className="mt-0.5 shrink-0" />
            <span className="min-w-0">
              ETA {etaCopy(preview.eta_minutes)} · by {clockTime(preview.deliver_by)}
            </span>
          </span>
        </div>

        <div className="mt-3.5 space-y-1.5 text-[12px]">
          <div className="flex items-center justify-between gap-3 text-ink/60">
            <span>Item total</span>
            <span className="tabular-nums">{inr(preview.subtotal)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 text-ink/60">
            <span>Delivery fee</span>
            <span className="tabular-nums">{preview.deliveryFee === 0 ? "Free" : inr(preview.deliveryFee)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 text-ink/60">
            <span>Taxes & charges</span>
            <span className="tabular-nums">{inr(preview.taxes)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 text-ink/60">
            <span>Platform fee</span>
            <span className="tabular-nums">{inr(preview.platformFee)}</span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-3 border-t border-ink/[0.08] pt-2.5">
            <span className="text-[13px] font-semibold">All-in total</span>
            <span className="font-display text-[24px] font-semibold leading-none tracking-[-0.03em] tabular-nums">
              {inr(preview.total)}
            </span>
          </div>
        </div>

        {preview.over_budget && (
          <p className="mt-3 rounded-[15px] border border-flame/15 bg-flame-soft/65 px-3.5 py-2.5 text-[12px] leading-relaxed text-flame-2">
            That's {inr(preview.total - preview.budget)} over your usual {inr(preview.budget)} budget.{" "}
            {stage === "second"
              ? "One more yes places it as a treat."
              : "Tap yes to continue as a treat — Genie will ask for one more yes before placing."}
          </p>
        )}
        {preview.large_order && (
          <p className="mt-2.5 flex items-start gap-2 rounded-[15px] border border-ink/[0.08] bg-white/55 px-3.5 py-2.5 text-[12px] leading-relaxed text-ink/70">
            <ShieldCheck size={14} className="mt-0.5 shrink-0 text-sage-deep" />
            {stage === "second" ? "The kitchen is ready when you are." : "Orders above ₹2,000 need one extra, explicit yes. We'll do that before anything is placed."}
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-col-reverse gap-2 border-t border-ink/[0.07] bg-cream-2/50 px-4 py-4 sm:flex-row sm:px-5">
        <button
          type="button"
          onClick={decline}
          disabled={state.busy || !live}
          className="btn btn-quiet py-3! disabled:opacity-40"
        >
          Not now
        </button>
        <button type="button" onClick={confirm} disabled={!active} className="btn btn-ink flex-1 py-3!">
          {!live ? "This check has expired" : state.busy ? "One moment…" : `${actionLabel} · ${inr(preview.total)}`}
        </button>
      </div>
      <div className="flex items-start gap-2 border-t border-ink/[0.06] px-4 py-2.5 text-[10.5px] leading-relaxed text-muted sm:px-5">
        <ShieldCheck size={12} className="mt-0.5 shrink-0 text-sage-deep" />
        <span>
          Nothing is placed yet. Genie only orders after your yes, and this confirmation expires in 15 minutes.
          {state.busy ? " One moment while Genie checks the latest state." : ""}
        </span>
      </div>
    </section>
  );
}

function OrderCard({ orderId }: { orderId: string }) {
  return <OrderTracker orderId={orderId} compact onOpen={() => runtime.openTracker(orderId)} />;
}

// ---------------------------------------------------------------------------
// Composer
// ---------------------------------------------------------------------------

interface SpeechAlternative {
  0: { transcript: string };
  isFinal?: boolean;
}
interface SpeechResultList {
  length: number;
  [index: number]: SpeechAlternative;
}
interface SpeechResultEvent {
  resultIndex: number;
  results: SpeechResultList;
}
interface SpeechRecognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type SpeechRecognizerCtor = new () => SpeechRecognizer;

function getSpeechCtor(): SpeechRecognizerCtor | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognizerCtor;
    webkitSpeechRecognition?: SpeechRecognizerCtor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

function Composer() {
  const state = useRuntime();
  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognizerRef = useRef<SpeechRecognizer | null>(null);
  const finalRef = useRef("");

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [input]);

  useEffect(
    () => () => {
      try {
        recognizerRef.current?.stop();
      } catch {
        // Recognizer was already stopped.
      }
    },
    [],
  );

  function send() {
    const text = input.trim();
    if (!text || state.busy) return;
    setInput("");
    void runtime.sendMessage(text);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  }

  function toggleVoice() {
    if (state.busy) return;
    if (listening) {
      try {
        recognizerRef.current?.stop();
      } catch {
        // No active recognizer; reset state below.
      }
      setListening(false);
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      runtime.showToast("Voice typing isn't available in this browser. Chrome or Edge work best — or type in Hinglish.", "info");
      textareaRef.current?.focus();
      return;
    }
    try {
      const recognizer = new Ctor();
      recognizer.lang = "en-IN";
      recognizer.continuous = false;
      recognizer.interimResults = true;
      finalRef.current = "";
      recognizer.onresult = (event) => {
        let transcript = "";
        let hasFinal = false;
        for (let i = 0; i < event.results.length; i += 1) {
          const alternative = event.results[i]?.[0];
          if (alternative) transcript += alternative.transcript;
          if (event.results[i]?.isFinal) hasFinal = true;
        }
        transcript = transcript.trim();
        if (transcript) setInput(transcript);
        if (hasFinal) finalRef.current = transcript;
      };
      recognizer.onerror = () => {
        setListening(false);
        runtime.showToast("I didn't quite catch that. Tap the mic and try again, or type it instead.", "error");
      };
      recognizer.onend = () => {
        setListening(false);
        const finalText = finalRef.current.trim();
        finalRef.current = "";
        if (finalText && !runtime.getSnapshot().busy) {
          setInput("");
          void runtime.sendMessage(finalText);
        }
      };
      recognizerRef.current = recognizer;
      recognizer.start();
      setListening(true);
      textareaRef.current?.focus();
    } catch {
      setListening(false);
      runtime.showToast("Voice typing couldn't start here. Type it in English or Hinglish instead.", "error");
    }
  }

  return (
    <div className="px-3 pb-3 pt-1 sm:px-7 sm:pb-5 sm:pt-1.5">
      <div className="mx-auto w-full max-w-[860px] rounded-[26px] border border-ink/[0.1] bg-white/78 p-2 shadow-[0_18px_40px_-30px_rgba(22,36,28,.55)] backdrop-blur transition-[border-color,box-shadow] focus-within:border-ink/25 focus-within:shadow-[0_18px_40px_-26px_rgba(22,36,28,.5)]">
        <div className="flex items-end gap-1.5">
          <span className="mb-2.5 ml-1.5 hidden shrink-0 text-flame sm:block" aria-hidden="true">
            <Sparkles size={17} strokeWidth={1.9} />
          </span>
          <label htmlFor="genie-composer" className="sr-only">
            Ask Genie for anything
          </label>
          <textarea
            id="genie-composer"
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={listening ? "Listening… say what you're craving" : "Tell Genie what you're craving…"}
            className="max-h-[128px] min-h-[44px] flex-1 resize-none bg-transparent px-1.5 py-[11px] text-[14.5px] leading-[1.5] text-ink outline-none placeholder:text-faint"
            autoComplete="off"
            spellCheck={false}
            disabled={false}
            aria-describedby="genie-composer-hint"
          />
          <button
            type="button"
            onClick={toggleVoice}
            disabled={state.busy}
            aria-label={listening ? "Stop voice typing" : "Start voice typing"}
            aria-pressed={listening}
            title={listening ? "Stop listening" : "Speak your order"}
            className={`mb-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full border transition-colors disabled:opacity-40 ${
              listening
                ? "animate-pulse border-flame/40 bg-flame-soft text-flame"
                : "border-ink/[0.1] bg-cream/60 text-ink/65 hover:bg-cream hover:text-ink"
            }`}
          >
            <Mic size={16} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            onClick={send}
            disabled={!input.trim() || state.busy}
            aria-label="Send message to Genie"
            title="Send"
            className={`mb-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full transition-all duration-200 disabled:opacity-40 ${
              input.trim() && !state.busy
                ? "bg-ink text-cream shadow-[0_10px_20px_-12px_rgba(22,36,28,.9)] hover:-translate-y-0.5 hover:bg-ink-soft"
                : "bg-ink/[0.07] text-ink/35"
            }`}
          >
            <ArrowUp size={17} strokeWidth={2.2} />
          </button>
        </div>
        <div
          id="genie-composer-hint"
          className="flex items-center justify-between gap-3 px-2.5 pb-1 pt-1 text-[10.5px] leading-relaxed text-muted"
        >
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck size={12} className="shrink-0 text-sage-deep" />
            Genie never places an order without your yes.
          </span>
          <span className="hidden shrink-0 sm:inline">English or Hinglish · Enter to send</span>
        </div>
      </div>
    </div>
  );
}

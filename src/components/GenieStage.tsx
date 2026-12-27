import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  Activity,
  ArrowUp,
  CakeSlice,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Clock,
  ConciergeBell,
  Flame,
  History,
  Leaf,
  MapPin,
  Mic,
  Plus,
  ShieldCheck,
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
import BlurText from "@/components/bits/BlurText";

const CITY_HAS_DESSERT: Set<string> = new Set(
  RESTAURANTS.filter((r) => menuFor(r.id).some((dish) => categoryForDish(dish) === "dessert")).map((r) => r.city),
);

type IconComponent = typeof Flame;

function starterChips(city: string): Array<{ label: string; value: string; icon: IconComponent }> {
  const hasDessert = CITY_HAS_DESSERT.has(city);
  return [
    { label: "Something spicy, under ₹300", value: "Something spicy, under ₹300", icon: Flame },
    { label: "A light Jain lunch", value: "A light Jain lunch", icon: Leaf },
    hasDessert
      ? { label: "A dessert under ₹150", value: "A dessert under ₹150", icon: CakeSlice }
      : { label: "A biryani for two", value: "A biryani for two", icon: UtensilsCrossed },
    { label: "Surprise me with dinner", value: "Surprise me with dinner", icon: ConciergeBell },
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
    // The standalone browser preview has no server: skip the request and use the local picks.
    if (!runtime.isRemote()) {
      setContext(localContext(city));
      return () => {
        active = false;
      };
    }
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
      <p className="mt-4 flex items-center gap-1.5 text-[12px] text-muted">
        <Clock size={14} strokeWidth={1.75} className="shrink-0" />
        {context.context_line}
      </p>
    );
  }
  return (
    <div className="mt-4 rounded-[12px] border border-line bg-paper/50 px-3.5 py-3">
      <p className="flex items-center gap-1.5 text-[12px] text-muted">
        <Clock size={14} strokeWidth={1.75} className="shrink-0" />
        {context.context_line}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {visible.map((chip) => (
          <button
            key={chip.prompt}
            type="button"
            disabled={busy}
            onClick={() => void runtime.sendMessage(chip.prompt)}
            title={chip.reason}
            className="inline-flex items-center gap-1.5 rounded-[9px] border border-line bg-cream px-3 py-2 text-[12.5px] text-ink/80 transition-colors hover:border-line-strong disabled:opacity-50"
          >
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
    <section className="flex h-full min-h-0 flex-col overflow-hidden rounded-[20px] border border-line bg-cream">
      <div className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-7 sm:pt-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <GenieOrb size={32} />
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <h1 className="font-display text-[21px] font-medium leading-none tracking-[-0.02em]">Genie</h1>
              <span className="hidden text-[11.5px] text-muted sm:inline">by Twiggy</span>
            </div>
            <p className="mt-1 flex items-center gap-1.5 text-[12px] text-muted">
              <span className={`h-1.5 w-1.5 rounded-full ${state.busy ? "bg-sun-3" : "bg-[#3f8f5f]"}`} />
              {state.busy ? (
                "Working on it…"
              ) : hasConversation ? (
                <>
                  Here to help<span className="hidden sm:inline"> · knows your profile</span>
                </>
              ) : (
                <>
                  Your food concierge<span className="hidden sm:inline"> · knows your profile</span>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => runtime.openEngine()}
            className="pill hidden! whitespace-nowrap px-3! py-2! text-[12px]! sm:inline-flex!"
            title="See the MCP tool contract and Genie's evaluation results"
          >
            <Activity size={14} strokeWidth={1.75} className="text-sage-deep" />
            {runtime.isRemote() ? "MCP · live" : "Local preview"}
          </button>
          {hasConversation && (
            <button
              type="button"
              onClick={() => void runtime.newChat()}
              disabled={state.busy}
              className="pill whitespace-nowrap px-3! py-2! text-[12.5px]!"
              title="Start a new chat. Your cart is kept; any pending confirmation is cancelled."
            >
              <Plus size={14} strokeWidth={1.75} />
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
  const checks = guardLine(user.diet, user.allergens, user.budget).split(" · ");
  return (
    <div className="landing-scroll thin-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-2 pt-3 sm:px-8 sm:pt-4 lg:px-10">
      <div className="mx-auto flex min-h-full w-full max-w-[1120px] flex-col justify-center py-2 lg:py-4">
        <div className="landing-hero">
          <div className="min-w-0">
            <p className="eyebrow">
              <ConciergeBell size={15} strokeWidth={1.75} />
              Your food concierge · English or Hinglish
            </p>
            <h2 className="mt-4">
              <BlurText
                text="Say the word."
                animateBy="words"
                delay={80}
                stepDuration={0.45}
                className="display text-[42px] text-ink sm:text-[52px] md:text-[58px] xl:text-[62px]"
              />
              <BlurText
                text="We'll sort dinner."
                animateBy="words"
                delay={80}
                stepDuration={0.45}
                className="display text-[42px] text-flame sm:text-[52px] md:text-[58px] xl:text-[62px]"
              />
            </h2>
            <p className="mt-5 max-w-[470px] text-pretty text-[14.5px] leading-[1.7] text-ink/70">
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
                  className="inline-flex items-center gap-2 rounded-[10px] border border-sage-deep/30 bg-sage px-3.5 py-2.5 text-[13px] font-medium text-ink transition-colors hover:border-sage-deep/55 disabled:opacity-50"
                >
                  <History size={15} strokeWidth={1.75} className="text-sage-deep" />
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
                    className="inline-flex items-center gap-2 rounded-[10px] border border-line bg-cream px-3.5 py-2.5 text-[13px] text-ink transition-colors hover:border-line-strong disabled:opacity-50"
                  >
                    <Icon size={15} strokeWidth={1.75} className="text-muted" />
                    {chip.label}
                  </button>
                );
              })}
            </div>

            <ContextSuggestions city={user.city} busy={state.busy} />

            <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-relaxed text-muted">
              <ShieldCheck size={14} strokeWidth={1.75} className="shrink-0 text-sage-deep" />
              <span>
                Genie checks your profile: <span className="font-medium text-ink/80">{guardLine(user.diet, user.allergens, user.budget)}</span>
              </span>
              <button
                type="button"
                onClick={() => runtime.openProfile()}
                className="-my-1 inline-flex min-h-7 items-center px-1.5 text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink"
              >
                Edit
              </button>
            </p>
          </div>

          {/* Tonight's docket: one real plate, then the checks Genie runs on it. */}
          <div className="landing-art relative ml-auto w-full max-w-[400px]" aria-hidden="true">
            <div className="overflow-hidden rounded-[16px] border border-line bg-cream shadow-card">
              <div className="overflow-hidden p-2.5 pb-0">
                <img
                  src={HERO_IMAGES.thali}
                  alt=""
                  className="h-[230px] w-full rounded-[10px] object-cover"
                />
              </div>
              <div className="px-5 pb-4 pt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[12px] text-muted">Tonight's docket</p>
                  <p className="mono text-[11px] text-muted">Preview</p>
                </div>
                <p className="mt-2 font-display text-[25px] leading-none tracking-[-0.02em] text-ink">
                  Dinner, handled by Genie
                </p>
              </div>
              <div className="docket-tear" />
              <div className="px-5 pb-5 pt-3 text-[12.5px]">
                <p className="text-[12px] text-muted">Profile check</p>
                <ul className="mt-2 space-y-1.5">
                  {checks.map((check) => (
                    <li key={check} className="flex items-center justify-between gap-3 text-ink/80">
                      <span>{check}</span>
                      <CheckCircle2 size={14} strokeWidth={1.75} className="shrink-0 text-sage-deep" />
                    </li>
                  ))}
                  <li className="flex items-center justify-between gap-3 text-ink/80">
                    <span>In an open kitchen near you</span>
                    <CheckCircle2 size={14} strokeWidth={1.75} className="shrink-0 text-sage-deep" />
                  </li>
                </ul>
                <p className="mt-3 border-t border-dashed border-line pt-3 text-[11.5px] text-muted">
                  Nothing is placed until you say yes.
                </p>
              </div>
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
        <div className="flex items-center gap-3 text-[11.5px] text-faint">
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
        <p className="whitespace-pre-line rounded-[14px] rounded-br-[4px] bg-ink px-4 py-3 text-[14px] leading-[1.55] text-cream">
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
        <GenieOrb size={30} />
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        {runs.length > 0 && <ToolTrace runs={runs} />}

        {streaming && !hasText && runs.length === 0 && (
          <div className="flex items-center gap-2.5 rounded-[12px] border border-line bg-paper/50 px-4 py-3.5 text-[13px] text-muted">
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
                className="-ml-1 inline-flex h-8 w-8 items-center justify-center rounded-[9px] transition-colors hover:bg-ink/[0.06] hover:text-ink"
                aria-label="Read this reply aloud"
                title="Read aloud"
              >
                <Volume2 size={15} strokeWidth={1.75} />
              </button>
            )}
            {hasText && <span className="mono text-[11px]">{clockTime(message.created_at)}</span>}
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
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-[13px] leading-[1.65] text-ink/80">
          <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-[#3f8f5f]" />
            Order update
          </span>
          <span className="min-w-0 flex-1">{message.text}</span>
          {order && message.order_id && (
            <button
              type="button"
              onClick={() => runtime.openTracker(message.order_id as string)}
              className="shrink-0 text-[12px] font-medium text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink"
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
    return <span className="spin-slow inline-block h-3.5 w-3.5 shrink-0 rounded-full border-2 border-ink/20 border-t-ink" aria-hidden="true" />;
  }
  if (status === "error") return <CircleAlert size={14} strokeWidth={1.75} className="shrink-0 text-flame" aria-hidden="true" />;
  return <CheckCircle2 size={14} strokeWidth={1.75} className="shrink-0 text-sage-deep" aria-hidden="true" />;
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
    <div className="overflow-hidden rounded-[12px] border border-line bg-paper/40">
      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-[12px] text-muted">
          <Activity size={14} strokeWidth={1.75} className={anyRunning ? "text-ink" : anyError ? "text-flame" : "text-sage-deep"} />
          {anyRunning ? "Genie is working" : "Tool calls"}
        </div>
        <span className="mono text-[11px] text-faint">
          {runs.length} {runs.length === 1 ? "step" : "steps"}
          {!anyRunning && totalMs > 0 ? ` · ${totalMs}ms` : ""}
        </span>
      </div>
      <ul className="border-t border-line">
        {runs.map((run) => {
          const open = openIds.has(run.id);
          return (
            <li key={run.id} className="border-b border-line last:border-b-0">
              <button
                type="button"
                onClick={() => toggle(run.id)}
                aria-expanded={open}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left transition-colors hover:bg-cream/70"
              >
                <RunGlyph status={run.status} />
                <span className="mono shrink-0 text-[11.5px] text-ink/85">{run.name}</span>
                <span className={`min-w-0 flex-1 truncate text-[12px] ${run.status === "error" ? "text-flame-2" : "text-muted"}`}>
                  {run.status === "running" ? "Working…" : run.summary}
                </span>
                {run.status !== "running" && (
                  <span className="mono hidden shrink-0 text-[10.5px] text-faint sm:inline">
                    {run.duration_ms}ms
                  </span>
                )}
                <ChevronDown
                  size={13}
                  strokeWidth={1.75}
                  className={`shrink-0 text-faint transition-transform ${open ? "rotate-180" : ""}`}
                  aria-hidden="true"
                />
              </button>
              {open && (
                <div className="mx-3.5 mb-3 rounded-[10px] border border-line bg-cream px-3.5 py-3 text-[11px] leading-[1.6] text-ink/75">
                  <p className="mb-1 text-[11px] text-muted">Arguments</p>
                  <pre className="mono whitespace-pre-wrap break-words">{JSON.stringify(run.args, null, 2)}</pre>
                  {run.result !== undefined && (
                    <>
                      <p className="mb-1 mt-2.5 text-[11px] text-muted">Result</p>
                      <pre className="mono whitespace-pre-wrap break-words">{JSON.stringify(run.result, null, 2)}</pre>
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
          className={`rounded-[12px] border px-4 py-3 text-[13px] leading-relaxed ${
            card.tone === "warn" ? "border-sun-3/35 bg-sun/15 text-ink/85" : "border-line bg-paper/50 text-ink/75"
          }`}
        >
          <p className="font-medium text-ink">{card.title}</p>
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
          className="rounded-[10px] border border-line bg-cream px-3.5 py-2.5 text-[13px] text-ink transition-colors hover:border-line-strong disabled:opacity-50"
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
          {card.title && <p className="text-[12px] text-muted">{card.title}</p>}
          {card.subtitle && <p className="mt-1 text-[12.5px] leading-relaxed text-ink/60">{card.subtitle}</p>}
        </div>
      )}
      <div className={interactive ? "grid gap-3 sm:grid-cols-3" : "grid gap-3 sm:grid-cols-2"}>
        {dishes.map((dish) => {
          const restaurant = getRestaurant(dish.restaurant_id);
          const category = categoryForDish(dish);
          const action = { kind: "add_dish" as const, dish_id: dish.id, quantity: 1 };
          return (
            <article
              key={dish.id}
              className="group flex min-w-0 flex-col overflow-hidden rounded-[14px] border border-line bg-cream transition-colors hover:border-line-strong"
            >
              <div className="relative aspect-[16/10] overflow-hidden bg-paper-deep">
                <img
                  src={CATEGORY_IMAGE[category]}
                  alt={baseDishName(dish.name)}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
                <span className="absolute left-2.5 top-2.5 inline-flex h-6 w-6 items-center justify-center rounded-[7px] bg-cream/95">
                  <VegMark vegType={dish.veg_type} />
                </span>
                {dish.rating >= 4.2 && (
                  <span className="mono absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-md bg-ink/85 px-2 py-1 text-[10.5px] text-cream">
                    <Star size={10} fill="currentColor" /> {dish.rating.toFixed(1)}
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col p-3.5">
                <p className="line-clamp-2 text-[13px] font-medium leading-snug">{baseDishName(dish.name)}</p>
                <p className="mt-1 truncate text-[12px] text-muted">
                  {restaurant?.name ?? "Twiggy kitchen"} · spice {dish.spice_level}/5
                </p>
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
                  <span className="mono text-[14px] text-ink">{inr(dish.price)}</span>
                  {interactive && (
                    <button
                      type="button"
                      disabled={state.busy}
                      onClick={() => void runtime.runAction(action, runtime.labelForAction(action))}
                      className="inline-flex items-center gap-1 rounded-[9px] bg-ink px-3 py-2 text-[12px] font-medium text-cream transition-colors hover:bg-ink-soft disabled:opacity-45"
                    >
                      <Plus size={13} strokeWidth={1.9} />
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
      className={`overflow-hidden rounded-[16px] border bg-cream transition-opacity ${
        live ? "border-ink/25" : "border-line opacity-70"
      }`}
      aria-label="Order preview"
    >
      <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-4 sm:px-5">
        <div className="min-w-0">
          <p className="text-[12px] text-muted">Final check</p>
          <h3 className="mt-1.5 font-display text-[24px] leading-[1.04] tracking-[-0.02em]">
            {preview.restaurant.name}
          </h3>
          <p className="mt-1 text-[12px] text-muted">
            {preview.restaurant.cuisine} · {preview.restaurant.rating.toFixed(1)}★ · {etaCopy(preview.eta_minutes)} ETA
          </p>
        </div>
        <span
          className={`mono inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] ${
            live ? "border-flame/35 text-flame" : "border-line text-muted"
          }`}
        >
          {liveLabel}
        </span>
      </div>

      {stage === "second" && (
        <p className="mx-4 mb-3 rounded-[12px] border border-sun-3/35 bg-sun/15 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink/85 sm:mx-5">
          {preview.large_order
            ? "This is the extra check for orders above ₹2,000."
            : "This is the extra check for orders over your usual budget."}{" "}
          One more yes and I'll send it to the kitchen.
        </p>
      )}

      <div className="px-4 sm:px-5">
        <div className="divide-y divide-line rounded-[12px] border border-line">
          {preview.items.map((item) => {
            const dish = getDish(item.dish_id);
            const image = dish ? CATEGORY_IMAGE[categoryForDish(dish)] : CATEGORY_IMAGE.other;
            return (
              <div key={item.dish_id} className="flex items-center gap-3 px-3 py-2.5">
                <img src={image} alt="" className="h-11 w-11 shrink-0 rounded-[9px] object-cover" loading="lazy" />
                <VegMark vegType={item.veg_type} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{item.name}</p>
                  <p className="mono mt-0.5 text-[11.5px] text-muted">
                    {item.qty > 1 ? `${item.qty} × ${inr(item.price)}` : "1 plate"}
                  </p>
                </div>
                <span className="mono shrink-0 text-[13px]">{inr(item.line_total)}</span>
              </div>
            );
          })}
        </div>

        <div className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px] text-muted">
          <span className="flex items-start gap-1.5">
            <MapPin size={14} strokeWidth={1.75} className="mt-px shrink-0" />
            <span className="min-w-0">
              {preview.address.label}, {preview.restaurant.city}
            </span>
          </span>
          <span className="flex items-start gap-1.5">
            <Clock size={14} strokeWidth={1.75} className="mt-px shrink-0" />
            <span className="min-w-0">
              ETA {etaCopy(preview.eta_minutes)} · by {clockTime(preview.deliver_by)}
            </span>
          </span>
        </div>

        <div className="mt-3.5 space-y-1.5 text-[12.5px]">
          <div className="flex items-center justify-between gap-3 text-ink/65">
            <span>Item total</span>
            <span className="mono">{inr(preview.subtotal)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 text-ink/65">
            <span>Delivery fee</span>
            <span className="mono">{preview.deliveryFee === 0 ? "Free" : inr(preview.deliveryFee)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 text-ink/65">
            <span>Taxes & charges</span>
            <span className="mono">{inr(preview.taxes)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 text-ink/65">
            <span>Platform fee</span>
            <span className="mono">{inr(preview.platformFee)}</span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-3 border-t border-line pt-2.5">
            <span className="text-[13px] font-medium">All-in total</span>
            <span className="font-display text-[24px] font-medium leading-none tracking-[-0.02em]">
              {inr(preview.total)}
            </span>
          </div>
        </div>

        {preview.over_budget && (
          <p className="mt-3 rounded-[12px] border border-flame/25 bg-flame-soft px-3.5 py-2.5 text-[12.5px] leading-relaxed text-flame-2">
            That's {inr(preview.total - preview.budget)} over your usual {inr(preview.budget)} budget.{" "}
            {stage === "second"
              ? "One more yes places it as a treat."
              : "Tap yes to continue as a treat — Genie will ask for one more yes before placing."}
          </p>
        )}
        {preview.large_order && (
          <p className="mt-2.5 flex items-start gap-2 rounded-[12px] border border-line bg-paper/50 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink/75">
            <ShieldCheck size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-sage-deep" />
            {stage === "second" ? "The kitchen is ready when you are." : "Orders above ₹2,000 need one extra, explicit yes. We'll do that before anything is placed."}
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-col-reverse gap-2 border-t border-line px-4 py-4 sm:flex-row sm:px-5">
        <button
          type="button"
          onClick={decline}
          disabled={state.busy || !live}
          className="btn btn-quiet py-3! disabled:opacity-40"
        >
          Not now
        </button>
        <button type="button" onClick={confirm} disabled={!active} className="btn btn-flame flex-1 py-3!">
          {!live ? "This check has expired" : state.busy ? "One moment…" : `${actionLabel} · ${inr(preview.total)}`}
        </button>
      </div>
      <div className="flex items-start gap-2 border-t border-line px-4 py-2.5 text-[11.5px] leading-relaxed text-muted sm:px-5">
        <ShieldCheck size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-sage-deep" />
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
      <div className="mx-auto w-full max-w-[860px] rounded-[14px] border border-line bg-cream p-2 transition-[border-color,box-shadow] focus-within:border-ink/35 focus-within:shadow-[0_0_0_3px_rgba(27,36,30,0.06)]">
        <div className="flex items-end gap-1.5">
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
            className="max-h-[128px] min-h-[44px] flex-1 resize-none bg-transparent px-2 py-[11px] text-[14.5px] leading-[1.5] text-ink outline-none placeholder:text-faint"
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
            className={`mb-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-[10px] border transition-colors disabled:opacity-40 ${
              listening
                ? "border-flame/45 bg-flame-soft text-flame"
                : "border-line bg-cream text-ink/70 hover:border-line-strong hover:text-ink"
            }`}
          >
            <Mic size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={send}
            disabled={!input.trim() || state.busy}
            aria-label="Send message to Genie"
            title="Send"
            className={`mb-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-[10px] transition-colors disabled:opacity-40 ${
              input.trim() && !state.busy
                ? "bg-ink text-cream hover:bg-ink-soft"
                : "bg-ink/10 text-ink/40"
            }`}
          >
            <ArrowUp size={17} strokeWidth={1.9} />
          </button>
        </div>
        <div
          id="genie-composer-hint"
          className="flex items-center justify-between gap-3 px-2 pb-1 pt-1 text-[11.5px] leading-relaxed text-muted"
        >
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck size={13} strokeWidth={1.75} className="shrink-0 text-sage-deep" />
            Genie never places an order without your yes.
          </span>
          <span className="hidden shrink-0 sm:inline">English or Hinglish · Enter to send</span>
        </div>
      </div>
    </div>
  );
}

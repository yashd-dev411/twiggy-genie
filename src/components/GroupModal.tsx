import { useEffect, useState } from "react";
import { Check, Copy, LoaderCircle, Plus, RefreshCw, ShieldCheck, Trash2, Users, X } from "lucide-react";
import { inr } from "@/core/catalog";
import { runtime, useRuntime } from "@/lib";
import { VegMark } from "@/components/Frame";

interface GroupMemberView {
  id: string;
  name: string;
  role: "host" | "guest";
  joined_at: number;
  subtotal: number;
}

interface GroupItemView {
  id: string;
  dish_id: string;
  name: string;
  qty: number;
  price: number;
  line_total: number;
  member_id: string;
  member_name: string;
  veg_type: "veg" | "egg" | "nonveg";
  allergens: string[];
  jain_friendly: boolean;
}

interface GroupMenuDish {
  id: string;
  name: string;
  price: number;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: string[];
  spice_level: number;
  prep_minutes: number;
  rating: number;
}

interface GroupView {
  code: string;
  status: "open" | "ordered";
  order_id: string | null;
  host_name: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
    open_hours: string;
    safe_description: string;
    eta_minutes: number;
  };
  members: GroupMemberView[];
  items: GroupItemView[];
  menu: GroupMenuDish[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  platform_fee: number;
  total: number;
  item_count: number;
}

interface KitchenOption {
  id: string;
  name: string;
  cuisine: string;
  rating: number;
  eta_minutes: number;
}

const storageKey = (userId: string) => `twiggy.group.v1.${userId}`;

async function api<T>(method: string, path: string, body?: unknown, token?: string | null): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!response.ok) throw new Error(data?.error?.message ?? `Request failed (${response.status}).`);
  return data as T;
}

function readStored(userId: string): { code: string; memberId: string } | null {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    return raw ? (JSON.parse(raw) as { code: string; memberId: string }) : null;
  } catch {
    return null;
  }
}

function writeStored(userId: string, value: { code: string; memberId: string } | null): void {
  try {
    if (value) window.localStorage.setItem(storageKey(userId), JSON.stringify(value));
    else window.localStorage.removeItem(storageKey(userId));
  } catch {
    // storage blocked — the modal still works for this session
  }
}

export default function GroupModal() {
  const state = useRuntime();
  const user = state.user;
  const remote = runtime.isRemote();
  const [group, setGroup] = useState<GroupView | null>(null);
  const [memberId, setMemberId] = useState<string | null>(null);
  const [kitchens, setKitchens] = useState<KitchenOption[]>([]);
  const [kitchenId, setKitchenId] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [joinName, setJoinName] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const open = state.ui.groupOpen;

  // Reset transient UI each time the modal opens and restore a stored membership.
  useEffect(() => {
    if (!open || !user) return;
    setError(null);
    setConfirming(false);
    setQuery("");
    setJoinName((current) => current || user.name);
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("group")?.trim().toUpperCase().slice(0, 10) || null;
    const stored = readStored(user.id);
    if (stored && (!invite || invite === stored.code)) {
      setJoinCode(stored.code);
      void (async () => {
        try {
          const data = await api<{ group: GroupView }>("GET", `/api/groups/${encodeURIComponent(stored.code)}`);
          setGroup(data.group);
          setMemberId(stored.memberId);
        } catch {
          writeStored(user.id, null);
        }
      })();
      return;
    }
    // A fresh invite link wins over an older membership saved on this device.
    if (stored) writeStored(user.id, null);
    setGroup(null);
    setMemberId(null);
    if (invite) setJoinCode(invite);
  }, [open, user]);

  // Host kitchen list (only when signed in over the server and not in a group yet).
  useEffect(() => {
    if (!open || !user || group || !remote) return;
    const token = runtime.sessionToken();
    if (!token) return;
    let active = true;
    void (async () => {
      try {
        const data = await api<{ restaurants: KitchenOption[] }>(
          "GET",
          `/api/restaurants?limit=20&city=${encodeURIComponent(user.city)}`,
          undefined,
          token,
        );
        if (!active) return;
        const openKitchens = data.restaurants.filter((k) => k.id);
        setKitchens(openKitchens);
        setKitchenId((current) => current || openKitchens[0]?.id || "");
      } catch {
        // The join flow still works when this list fails.
      }
    })();
    return () => {
      active = false;
    };
  }, [open, user, group, remote]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") runtime.closeGroup();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!open || !user) return null;

  const token = runtime.sessionToken();
  const myMembership = group?.members.find((m) => m.id === memberId) ?? null;
  const isHost = myMembership?.role === "host";
  const canRemove = (item: GroupItemView) => isHost || item.member_id === memberId;

  async function run(fn: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  function clearInviteParam() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("group")) return;
    url.searchParams.delete("group");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  function adopt(next: GroupView, nextMemberId?: string) {
    setGroup(next);
    const resolved = nextMemberId ?? memberId;
    if (resolved) {
      setMemberId(resolved);
      writeStored(user!.id, { code: next.code, memberId: resolved });
      clearInviteParam();
    }
  }

  function createGroup() {
    if (!kitchenId) return;
    void run(async () => {
      const data = await api<{ group: GroupView; memberId: string }>(
        "POST",
        "/api/groups",
        { action: "create", restaurant_id: kitchenId },
        token,
      );
      adopt(data.group, data.memberId);
    });
  }

  function joinGroup() {
    const code = joinCode.trim().toUpperCase();
    if (code.length < 4) {
      setError("Enter the 6-character group code your host shared.");
      return;
    }
    if (joinName.trim().length < 2) {
      setError("Tell the group your name (at least 2 characters).");
      return;
    }
    void run(async () => {
      const data = await api<{ group: GroupView; memberId: string }>(
        "POST",
        "/api/groups/join",
        { code, name: joinName.trim() },
        token,
      );
      adopt(data.group, data.memberId);
    });
  }

  function refresh() {
    if (!group) return;
    void run(async () => {
      const data = await api<{ group: GroupView }>("GET", `/api/groups/${encodeURIComponent(group.code)}`);
      adopt(data.group);
    });
  }

  function addItem(dishId: string) {
    if (!group || !memberId) return;
    void run(async () => {
      const data = await api<{ group: GroupView }>("POST", `/api/groups/${group.code}/items`, {
        memberId,
        dish_id: dishId,
        quantity: 1,
      });
      adopt(data.group);
    });
  }

  function removeItem(itemId: string) {
    if (!group || !memberId) return;
    void run(async () => {
      const data = await api<{ group: GroupView }>(
        "DELETE",
        `/api/groups/${group.code}/items/${encodeURIComponent(itemId)}?memberId=${encodeURIComponent(memberId)}`,
      );
      adopt(data.group);
    });
  }

  function checkout() {
    if (!group) return;
    void run(async () => {
      const data = await api<{ group: GroupView; order: { id: string; total: number } }>(
        "POST",
        `/api/groups/${group.code}/checkout`,
        { confirm: true },
        token,
      );
      adopt(data.group);
      setConfirming(false);
      runtime.closeGroup();
      runtime.refreshOrders();
      runtime.showToast(`Group order ${data.order.id} placed for ${inr(data.order.total)}.`, "success");
      runtime.openTracker(data.order.id);
    });
  }

  function leaveGroup() {
    writeStored(user!.id, null);
    clearInviteParam();
    setGroup(null);
    setMemberId(null);
    setError(null);
    setConfirming(false);
  }

  function copyInvite() {
    if (!group) return;
    const link = `${window.location.origin}${window.location.pathname}?group=${group.code}`;
    const done = () => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    };
    const fallback = () => {
      try {
        const area = document.createElement("textarea");
        area.value = link;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(area);
        if (ok) done();
        else runtime.showToast("Could not copy the link. Share the group code instead.", "info");
      } catch {
        runtime.showToast("Could not copy the link. Share the group code instead.", "info");
      }
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(link).then(done, fallback);
    } else {
      fallback();
    }
  }

  const matchingMenu = group
    ? group.menu.filter((dish) => dish.name.toLowerCase().includes(query.trim().toLowerCase()))
    : [];
  const filteredMenu = matchingMenu.slice(0, 18);

  return (
    <div
      className="animate-fade-in fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-ink/55 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) runtime.closeGroup();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Group order"
        className="animate-pop my-auto w-full max-w-[860px]"
      >
        <div className="max-h-[calc(100dvh-24px)] overflow-y-auto rounded-[30px] border border-ink/[0.08] bg-cream p-6 shadow-float sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="eyebrow">
                <Users size={13} className="text-flame" />
                Group order
              </p>
              <h2 className="display mt-3 text-[34px] leading-[0.97] sm:text-[40px]">
                One table, <em className="text-flame">one cart.</em>
              </h2>
              <p className="mt-3 max-w-[520px] text-[13px] leading-relaxed text-ink/60">
                Share a code with friends. Each person adds dishes from the same kitchen. The host checks the total and
                confirms once — safety rules apply to every dish.
              </p>
            </div>
            <button
              type="button"
              onClick={() => runtime.closeGroup()}
              aria-label="Close group order"
              className="icon-btn -mr-1 -mt-1 shrink-0 border border-line bg-white/55"
            >
              <X size={16} />
            </button>
          </div>

          {!remote && (
            <div className="mt-6 rounded-[20px] border border-line bg-white/60 p-4 text-[13px] leading-relaxed text-ink/70">
              Group ordering needs the Twiggy server. Start it with <code className="font-semibold">npx tsx server/index.ts</code>{" "}
              and open the web app from that server. The standalone browser preview keeps data on this device only.
            </div>
          )}

          {remote && !group && (
            <div className="mt-7 grid gap-5 border-t border-line pt-6 sm:grid-cols-2">
              <div className="rounded-[22px] border border-line bg-white/55 p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Join a group</p>
                <label htmlFor="group-code" className="mb-1.5 mt-3 block text-[12px] font-semibold text-ink/70">
                  Group code
                </label>
                <input
                  id="group-code"
                  value={joinCode}
                  onChange={(event) => setJoinCode(event.target.value.toUpperCase().slice(0, 8))}
                  className="field uppercase tracking-[0.2em]"
                  placeholder="ABC123"
                  autoComplete="off"
                />
                <label htmlFor="group-name" className="mb-1.5 mt-3 block text-[12px] font-semibold text-ink/70">
                  Your name at the table
                </label>
                <input
                  id="group-name"
                  value={joinName}
                  onChange={(event) => setJoinName(event.target.value)}
                  className="field"
                  placeholder="Priya"
                  autoComplete="name"
                />
                <button
                  type="button"
                  onClick={joinGroup}
                  disabled={busy}
                  className="pill mt-4 w-full justify-center border-ink! bg-ink! px-4! py-2.5! text-[12.5px]! font-semibold! text-cream! disabled:opacity-50"
                >
                  {busy ? <LoaderCircle size={14} className="spin-slow" /> : <Users size={14} />}
                  Join group
                </button>
              </div>

              <div className="rounded-[22px] border border-line bg-white/55 p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Host a group</p>
                {token ? (
                  <>
                    <label htmlFor="group-kitchen" className="mb-1.5 mt-3 block text-[12px] font-semibold text-ink/70">
                      Pick the kitchen ({user.city})
                    </label>
                    <select
                      id="group-kitchen"
                      value={kitchenId}
                      onChange={(event) => setKitchenId(event.target.value)}
                      className="field appearance-none"
                    >
                      {kitchens.map((kitchen) => (
                        <option key={kitchen.id} value={kitchen.id}>
                          {kitchen.name} · {kitchen.cuisine} · {kitchen.eta_minutes} min
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={createGroup}
                      disabled={busy || !kitchenId}
                      className="pill mt-4 w-full justify-center border-flame! bg-flame! px-4! py-2.5! text-[12.5px]! font-semibold! text-white! disabled:opacity-50"
                    >
                      {busy ? <LoaderCircle size={14} className="spin-slow" /> : <Plus size={14} />}
                      Start a group order
                    </button>
                    <p className="mt-3 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-muted">
                      <ShieldCheck size={13} className="mt-0.5 shrink-0 text-sage-deep" />
                      The host signs in to start the table. Guests join with the code and their name.
                    </p>
                  </>
                ) : (
                  <p className="mt-3 text-[13px] text-ink/65">Sign in to start a group. Guests can still join with a code.</p>
                )}
              </div>
            </div>
          )}

          {group && (
            <div className="mt-6 border-t border-line pt-5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-full bg-ink px-3.5 py-2 font-mono text-[15px] font-semibold uppercase tracking-[0.28em] text-cream">
                  {group.code}
                </span>
                <button
                  type="button"
                  onClick={copyInvite}
                  className="pill border-line! bg-white/65! px-3! py-2.5! text-[11.5px]! font-semibold!"
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  {copied ? "Link copied" : "Copy invite link"}
                </button>
                <button
                  type="button"
                  onClick={refresh}
                  disabled={busy}
                  className="pill border-line! bg-white/65! px-3! py-2.5! text-[11.5px]! font-semibold!"
                >
                  <RefreshCw size={13} className={busy ? "spin-slow" : ""} />
                  Refresh
                </button>
                <span
                  className={`ml-auto rounded-full px-3 py-1.5 text-[11px] font-semibold ${
                    group.status === "open" ? "bg-sage/45 text-ink" : "bg-sun/60 text-ink"
                  }`}
                >
                  {group.status === "open" ? "Open" : `Ordered · ${group.order_id ?? ""}`}
                </span>
              </div>

              <div className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[12.5px] text-ink/70">
                <span className="font-semibold text-ink">{group.restaurant.name}</span>
                <span>· {group.restaurant.cuisine}</span>
                <span>· ETA ~{group.restaurant.eta_minutes} min</span>
                {!group.restaurant.is_open && <span className="font-semibold text-flame">· closed now</span>}
              </div>

              <div className="mt-5 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Shared cart</p>
                  {group.items.length === 0 ? (
                    <p className="mt-3 rounded-[18px] border border-dashed border-line bg-white/40 p-4 text-[12.5px] text-muted">
                      Nothing here yet. Add dishes from the menu below.
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {group.items.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center gap-2.5 rounded-[16px] border border-line bg-white/60 px-3.5 py-2.5"
                        >
                          <VegMark vegType={item.veg_type} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-semibold text-ink">
                              {item.qty} × {item.name}
                            </p>
                            <p className="text-[11px] text-muted">
                              Added by {item.member_name}
                              {item.member_id === memberId ? " (you)" : ""} · {inr(item.price)} each
                            </p>
                          </div>
                          <span className="text-[12.5px] font-semibold tabular-nums">{inr(item.line_total)}</span>
                          {group.status === "open" && canRemove(item) && (
                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              disabled={busy}
                              aria-label={`Remove ${item.name}`}
                              className="grid h-8 w-8 place-items-center rounded-full text-muted transition-colors hover:bg-ink/5 hover:text-flame"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {group.members.map((member) => (
                      <span
                        key={member.id}
                        className="rounded-full border border-line bg-white/60 px-2.5 py-1 text-[11px] text-ink/70"
                      >
                        {member.name}
                        {member.id === memberId ? " (you)" : ""}
                        {member.role === "host" ? " · host" : ""}
                        {member.subtotal > 0 ? ` · ${inr(member.subtotal)}` : ""}
                      </span>
                    ))}
                  </div>

                  <div className="mt-4 rounded-[18px] border border-line bg-white/55 p-4 text-[12px] leading-relaxed text-ink/70">
                    <div className="flex justify-between"><span>Item total</span><span>{inr(group.subtotal)}</span></div>
                    <div className="mt-1 flex justify-between"><span>Delivery fee</span><span>{group.delivery_fee === 0 ? "Free" : inr(group.delivery_fee)}</span></div>
                    <div className="mt-1 flex justify-between"><span>Taxes &amp; charges</span><span>{inr(group.taxes)}</span></div>
                    <div className="mt-1 flex justify-between"><span>Platform fee</span><span>{inr(group.platform_fee)}</span></div>
                    <div className="mt-2 flex justify-between border-t border-line pt-2 text-[14px] font-semibold text-ink">
                      <span>Total</span><span>{inr(group.total)}</span>
                    </div>
                  </div>

                  {group.status === "open" && (
                    <div className="mt-4">
                      {isHost ? (
                        confirming ? (
                          <div className="rounded-[18px] border border-sun bg-sun/20 p-4">
                            <p className="text-[12.5px] leading-relaxed text-ink/80">
                              Place this group order for <strong>{inr(group.total)}</strong> from {group.restaurant.name}?
                              It will be added to your orders and sent to the kitchen.
                            </p>
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={checkout}
                                disabled={busy || group.items.length === 0}
                                className="pill border-flame! bg-flame! px-4! py-2.5! text-[12.5px]! font-semibold! text-white! disabled:opacity-50"
                              >
                                {busy ? <LoaderCircle size={14} className="spin-slow" /> : <ShieldCheck size={14} />}
                                Yes, place the group order
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirming(false)}
                                className="pill border-line! bg-white! px-4! py-2.5! text-[12.5px]! font-semibold!"
                              >
                                Not yet
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirming(true)}
                            disabled={busy || group.items.length === 0}
                            className="pill w-full justify-center border-ink! bg-ink! px-4! py-2.5! text-[12.5px]! font-semibold! text-cream! disabled:opacity-50"
                          >
                            <ShieldCheck size={14} />
                            Review and place group order
                          </button>
                        )
                      ) : (
                        <p className="rounded-[18px] border border-line bg-white/50 p-3.5 text-[12.5px] text-ink/65">
                          Waiting for the host{group.host_name ? ` (${group.host_name})` : ""} to review and place the order.
                          Each item is checked against the ordering profile before the order is sent.
                        </p>
                      )}
                    </div>
                  )}

                  {group.status === "ordered" && (
                    <button
                      type="button"
                      onClick={() => {
                        runtime.closeGroup();
                        runtime.setView("orders");
                      }}
                      className="pill mt-4 w-full justify-center border-ink! bg-ink! px-4! py-2.5! text-[12.5px]! font-semibold! text-cream!"
                    >
                      Track the order
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={leaveGroup}
                    className="mt-3 text-[11.5px] font-semibold text-muted underline decoration-ink/20 underline-offset-4 hover:text-ink"
                  >
                    Leave this group
                  </button>
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Add from the menu</p>
                  {group.status !== "open" ? (
                    <p className="mt-3 text-[12.5px] text-muted">The group cart is closed because the order is placed.</p>
                  ) : (
                    <>
                      <input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        className="field mt-3"
                        placeholder="Search this kitchen's menu…"
                        aria-label="Search group menu"
                      />
                      <ul className="thin-scroll mt-3 max-h-[340px] space-y-2 overflow-y-auto pr-1">
                        {filteredMenu.map((dish) => (
                          <li key={dish.id} className="flex items-center gap-2.5 rounded-[16px] border border-line bg-white/60 px-3 py-2">
                            <VegMark vegType={dish.veg_type} />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[12.5px] font-semibold text-ink">{dish.name}</p>
                              <p className="text-[11px] text-muted">
                                {inr(dish.price)} · spice {dish.spice_level}/5 · {dish.prep_minutes} min
                                {dish.jain_friendly ? " · Jain-friendly" : ""}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => addItem(dish.id)}
                              disabled={busy || !memberId}
                              className="pill border-line! bg-white! px-3! py-2.5! text-[11.5px]! font-semibold!"
                              aria-label={`Add ${dish.name} to the group cart`}
                            >
                              <Plus size={12} />
                              Add
                            </button>
                          </li>
                        ))}
                        {filteredMenu.length === 0 && (
                          <li className="rounded-[16px] border border-dashed border-line p-3 text-[12px] text-muted">
                            No dish matches that search.
                          </li>
                        )}
                      </ul>
                      {matchingMenu.length > filteredMenu.length && (
                        <p className="mt-2 text-[11px] leading-relaxed text-muted">
                          Showing {filteredMenu.length} of {matchingMenu.length} dishes. Search to find the rest.
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="mt-4 rounded-[16px] border border-flame/30 bg-flame/10 px-3.5 py-2.5 text-[12.5px] text-ink/80">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

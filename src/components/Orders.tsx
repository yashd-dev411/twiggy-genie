import { useState } from "react";
import { ChevronRight, Clock, MapPin, ReceiptText, RotateCcw, ShieldCheck } from "lucide-react";
import { categoryForDish, etaCopy, getDish, inr } from "@/core/catalog";
import type { Order, OrderStatus } from "@/core/types";
import { runtime, useRuntime } from "@/lib";
import { CATEGORY_IMAGE, restaurantImage } from "@/ui/food";
import { clockTime, dateTimeLabel, ORDER_STEPS, statusLabel, statusTone, stepIndexFor } from "@/ui/format";
import { VegMark } from "@/components/Frame";

function isCancelable(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED" || status === "PREPARING";
}

function orderItemsSummary(order: Order): string {
  return order.items.map((item) => `${item.qty > 1 ? `${item.qty} × ` : ""}${item.name}`).join(", ");
}

export function StatusPill({ status, quiet = false }: { status: OrderStatus; quiet?: boolean }) {
  const tone = statusTone(status);
  const styles = quiet
    ? "bg-white/60 text-ink/70 border border-ink/[0.08]"
    : tone === "done"
      ? "bg-sage text-ink"
      : tone === "dead"
        ? "bg-flame-soft text-flame-2"
        : "bg-sun/70 text-ink";
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[10.5px] font-semibold ${styles}`}>
      {tone === "active" && <span className="animate-breathe h-1.5 w-1.5 rounded-full bg-flame" />}
      {statusLabel(status)}
    </span>
  );
}

function Steps({ status }: { status: OrderStatus }) {
  if (status === "CANCELLED") {
    return (
      <div className="rounded-[16px] border border-ink/[0.07] bg-white/45 px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
        This order was cancelled before it went out for delivery. Nothing was charged online.
      </div>
    );
  }
  const activeIndex = stepIndexFor(status);
  return (
    <ol className="flex w-full items-start" aria-label="Order progress">
      {ORDER_STEPS.map((step, index) => {
        const done = index <= activeIndex;
        const current = index === activeIndex && status !== "DELIVERED";
        return (
          <li key={step.key} className="relative min-w-0 flex-1">
            {index > 0 && (
              <span
                aria-hidden="true"
                className={`absolute right-1/2 top-[5px] h-px w-full -translate-y-1/2 ${index <= activeIndex ? "bg-ink/55" : "bg-ink/10"}`}
              />
            )}
            <div className="relative z-10 flex flex-col items-center gap-1.5">
              <span
                aria-hidden="true"
                className={`grid h-[11px] w-[11px] place-items-center rounded-full border transition-colors ${
                  done
                    ? current
                      ? "animate-breathe border-flame bg-flame"
                      : "border-ink bg-ink"
                    : "border-ink/20 bg-cream"
                }`}
              />
              <span
                className={`w-full truncate text-center text-[9px] font-semibold uppercase tracking-[0.08em] ${
                  done ? "text-ink/75" : "text-faint"
                }`}
              >
                {step.label}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function deliveryLine(order: Order): string {
  if (order.status === "DELIVERED") return "Delivered to your door";
  if (order.status === "CANCELLED") return "Order cancelled";
  return `ETA ${etaCopy(order.eta_minutes)} · expected around ${clockTime(order.deliver_by)}`;
}

function orderBillRows(order: Order): Array<{ label: string; amount: number }> {
  return [
    { label: "Item total", amount: order.subtotal },
    { label: "Delivery fee", amount: order.delivery_fee },
    { label: "Taxes & charges", amount: order.taxes },
    { label: "Platform fee", amount: order.platform_fee },
  ];
}

export function OrderTracker({
  orderId,
  compact = false,
  onOpen,
}: {
  orderId: string;
  compact?: boolean;
  onOpen?: () => void;
}) {
  const state = useRuntime();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const order = state.orders.find((item) => item.id === orderId);

  if (!order) {
    return (
      <div className="rounded-[20px] border border-ink/[0.08] bg-white/50 px-4 py-3 text-[12px] text-muted">
        This order isn't in your account any more.
      </div>
    );
  }

  function cancelOrder() {
    if (!confirmCancel) {
      setConfirmCancel(true);
      return;
    }
    setConfirmCancel(false);
    void runtime.runAction({ kind: "cancel_order", order_id: order!.id }, "Cancel my order");
  }

  if (compact) {
    const firstDish = order.items[0] ? getDish(order.items[0].dish_id) : undefined;
    const image = restaurantImage(order.restaurant_id, order.cuisine);
    return (
      <section className="overflow-hidden rounded-[24px] border border-ink/[0.1] bg-cream shadow-[0_1px_0_rgba(255,255,255,.7)_inset,0_18px_36px_-28px_rgba(22,36,28,.4)]" aria-label={`Order ${order.id}`}>
        <div className="flex items-start gap-3 px-4 pb-3 pt-4 sm:px-5">
          <div className="relative hidden h-12 w-12 shrink-0 overflow-hidden rounded-[15px] bg-paper-deep sm:block">
            <img src={image} alt="" className="h-full w-full object-cover" loading="lazy" />
            {firstDish && (
              <span className="absolute bottom-1 left-1 inline-flex h-4 w-4 items-center justify-center rounded-[4px] bg-cream/95">
                <VegMark vegType={firstDish.veg_type} />
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[9.5px] font-semibold uppercase tracking-[0.19em] text-muted">
                  {order.status === "CANCELLED" ? "Order cancelled" : order.status === "DELIVERED" ? "Order delivered" : "Order placed"}
                </p>
                <h3 className="mt-1 truncate font-display text-[21px] leading-none tracking-[-0.025em]">
                  {order.restaurant_name}
                </h3>
              </div>
              <StatusPill status={order.status} />
            </div>
            <p className="mt-1.5 truncate text-[11.5px] text-muted">
              {order.id} · {dateTimeLabel(order.placed_at)} · {order.restaurant_name}
            </p>
          </div>
        </div>
        <div className="px-4 sm:px-5">
          <Steps status={order.status} />
        </div>
        <div className="mt-3.5 flex flex-wrap items-end justify-between gap-3 border-t border-ink/[0.07] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="truncate text-[12.5px] font-medium text-ink/75">
              {orderItemsSummary(order)} · <span className="font-semibold text-ink">{inr(order.total)}</span>
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
              <Clock size={11} />
              {deliveryLine(order)}
              <span className="text-faint"> · demo-speed simulator</span>
            </p>
          </div>
          {onOpen && (
            <button type="button" onClick={onOpen} className="btn btn-quiet px-3.5! py-2! text-[12px]!">
              View order
              <ChevronRight size={13} />
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[9.5px] font-semibold uppercase tracking-[0.19em] text-muted">Order {order.id}</p>
          <h2 className="mt-1.5 font-display text-[32px] leading-[0.98] tracking-[-0.03em]">{order.restaurant_name}</h2>
          <p className="mt-1.5 text-[12px] text-muted">
            {order.cuisine} · placed {dateTimeLabel(order.placed_at)}
          </p>
        </div>
        <StatusPill status={order.status} />
      </div>

      <div className="rounded-[20px] border border-ink/[0.08] bg-white/50 px-4 py-4 sm:px-5">
        <Steps status={order.status} />
      </div>

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <Clock size={12} />
          {deliveryLine(order)}
        </span>
        <span className="inline-flex items-start gap-1.5">
          <MapPin size={12} className="mt-0.5" />
          <span>
            {order.address.label} · {order.address.line}
          </span>
        </span>
      </p>

      <div className="overflow-hidden rounded-[20px] border border-ink/[0.07] bg-white/55">
        {order.items.map((item) => {
          const dish = getDish(item.dish_id);
          const image = dish ? CATEGORY_IMAGE[categoryForDish(dish)] : CATEGORY_IMAGE.other;
          return (
            <div key={item.dish_id} className="flex items-center gap-3 border-b border-ink/[0.06] px-3.5 py-3 last:border-b-0">
              <img src={image} alt="" className="h-12 w-12 shrink-0 rounded-[14px] object-cover" loading="lazy" />
              <VegMark vegType={item.veg_type} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold">{item.name}</p>
                <p className="mt-0.5 text-[11px] text-muted">
                  {item.qty} × {inr(item.price)}
                  {item.allergens.length > 0 ? ` · contains ${item.allergens.map((a) => a.replace("tree_nut", "tree nuts").replace("_", " ")).join(", ")}` : ""}
                </p>
              </div>
              <span className="text-[13px] font-semibold tabular-nums">{inr(item.line_total)}</span>
            </div>
          );
        })}
      </div>

      <div className="grid gap-x-8 gap-y-1.5 text-[12.5px] sm:grid-cols-2">
        {orderBillRows(order).map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-3 text-ink/60">
            <span>{row.label}</span>
            <span className="tabular-nums">{row.amount === 0 && row.label === "Delivery fee" ? "Free" : inr(row.amount)}</span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-ink/[0.08] pt-3">
        <span className="text-[13px] font-semibold">Paid on delivery</span>
        <span className="font-display text-[28px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{inr(order.total)}</span>
      </div>
      <p className="flex items-start gap-2 rounded-[16px] border border-ink/[0.07] bg-paper/40 px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
        <ShieldCheck size={13} className="mt-0.5 shrink-0 text-sage-deep" />
        Every line was checked against your taste profile before the kitchen saw it. Statuses advance in demo time so
        you can watch the whole journey; the ETA comes from kitchen prep plus distance.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {isCancelable(order.status) && (
          <button
            type="button"
            onClick={cancelOrder}
            disabled={state.busy}
            className={`btn py-2.5! ${confirmCancel ? "bg-flame text-white hover:bg-flame-2" : "btn-quiet"}`}
          >
            {confirmCancel ? "Tap again to cancel this order" : "Cancel order"}
          </button>
        )}
        {confirmCancel && isCancelable(order.status) && (
          <button
            type="button"
            onClick={() => setConfirmCancel(false)}
            className="text-[12px] font-medium text-muted underline decoration-ink/15 underline-offset-4 hover:text-ink"
          >
            Keep my order
          </button>
        )}
        {(order.status === "DELIVERED" || order.status === "CANCELLED") && (
          <button
            type="button"
            onClick={() => {
              runtime.closeTracker();
              runtime.orderAgain(order.id);
            }}
            disabled={state.busy}
            className="btn btn-sun py-2.5!"
          >
            <RotateCcw size={14} />
            Order that again
          </button>
        )}
        {state.busy && <span className="text-[11.5px] text-muted">Genie is updating your order…</span>}
      </div>
    </div>
  );
}

function OrdersView() {
  const state = useRuntime();
  const orders = state.orders;

  if (!orders.length) {
    return (
      <div className="grain flex h-full min-h-0 flex-col overflow-hidden rounded-[30px] border border-ink/[0.08] bg-cream/[0.94] shadow-card">
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-[900px] flex-col items-center justify-center px-6 py-14 text-center">
            <span className="grid h-20 w-20 place-items-center rounded-full bg-sage text-ink">
              <ReceiptText size={28} strokeWidth={1.6} />
            </span>
            <p className="eyebrow mt-6">Nothing here yet</p>
            <h1 className="display mt-4 text-[42px] text-ink sm:text-[54px]">
              Your first order
              <br />
              <em className="text-flame">is a craving away.</em>
            </h1>
            <p className="mt-4 max-w-[420px] text-pretty text-[14px] leading-relaxed text-ink/60">
              When Genie places something for you, it will live here — with live status, the full bill and a one-tap
              "order that again".
            </p>
            <button type="button" onClick={() => runtime.setView("genie")} className="btn btn-ink mt-7 py-3.5! px-5!">
              Tell Genie what you're craving
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const active = orders.filter((order) => statusTone(order.status) === "active").length;
  return (
    <div className="grain flex h-full min-h-0 flex-col overflow-hidden rounded-[30px] border border-ink/[0.08] bg-cream/[0.94] shadow-card">
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto w-full max-w-[980px]">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div>
              <p className="eyebrow">
                <ReceiptText size={13} className="text-flame" />
                Your orders
              </p>
              <h1 className="display mt-4 text-[46px] text-ink sm:text-[58px]">
                From craving
                <br />
                <em className="text-flame">to doorstep.</em>
              </h1>
              <p className="mt-3 max-w-[500px] text-pretty text-[13.5px] leading-relaxed text-ink/60">
                {orders.length} order{orders.length === 1 ? "" : "s"}{active > 0 ? ` · ${active} still moving` : " · all settled"}. Live statuses are pushed straight into your chat with Genie.
              </p>
            </div>
            <button type="button" onClick={() => runtime.setView("genie")} className="btn btn-ink py-3!">
              Back to Genie
              <ChevronRight size={15} />
            </button>
          </div>

          <div className="mt-8 space-y-3.5">
            {orders.map((order) => {
              const image = restaurantImage(order.restaurant_id, order.cuisine);
              const terminal = order.status === "DELIVERED" || order.status === "CANCELLED";
              return (
                <article
                  key={order.id}
                  className="animate-rise rounded-[26px] border border-ink/[0.085] bg-white/58 p-3.5 shadow-[0_1px_0_rgba(255,255,255,.65)_inset] sm:p-4"
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <div className="relative h-[86px] w-full shrink-0 overflow-hidden rounded-[20px] bg-paper-deep sm:h-[92px] sm:w-[116px]">
                      <img src={image} alt="" className="h-full w-full object-cover" loading="lazy" />
                      <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full bg-cream/95 px-2 py-1 text-[9.5px] font-semibold text-ink">
                        {order.restaurant_name}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate font-display text-[24px] leading-none tracking-[-0.025em]">
                          {order.restaurant_name}
                        </h2>
                        <StatusPill status={order.status} quiet />
                      </div>
                      <p className="mt-2 line-clamp-1 text-[12.5px] text-ink/65">{orderItemsSummary(order)}</p>
                      <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted">
                        <span>{order.id}</span>
                        <span className="h-1 w-1 rounded-full bg-faint" />
                        <span>{dateTimeLabel(order.placed_at)}</span>
                        <span className="h-1 w-1 rounded-full bg-faint" />
                        <span className="inline-flex items-center gap-1">
                          <Clock size={11} />
                          {terminal ? deliveryLine(order) : `${etaCopy(order.eta_minutes)} ETA · by ${clockTime(order.deliver_by)}`}
                        </span>
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                      <span className="font-display text-[25px] font-semibold leading-none tracking-[-0.03em] tabular-nums">
                        {inr(order.total)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => runtime.openTracker(order.id)}
                          className="btn btn-quiet px-3.5! py-2.5! text-[12px]!"
                        >
                          Track order
                          <ChevronRight size={13} />
                        </button>
                        {terminal && (
                          <button
                            type="button"
                            onClick={() => runtime.orderAgain(order.id)}
                            disabled={state.busy}
                            className="btn btn-ink px-3.5! py-2.5! text-[12px]!"
                            title={state.cart.empty ? "Rebuild this cart" : "Available once your current cart is empty"}
                          >
                            <RotateCcw size={13} />
                            Again
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {statusTone(order.status) === "active" && (
                    <div className="mt-3.5 rounded-[18px] border border-ink/[0.07] bg-paper/35 px-4 py-3">
                      <Steps status={order.status} />
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          <p className="mt-5 text-center text-[11px] leading-relaxed text-muted">
            Statuses advance in demo time so you can watch an order move from kitchen to doorstep. ETA is always computed
            from dish prep plus the distance to your address.
          </p>
        </div>
      </div>
    </div>
  );
}

// Additional helpers kept nearby for the tracker modal in Modals.tsx
export { orderItemsSummary, isCancelable };
export default OrdersView;

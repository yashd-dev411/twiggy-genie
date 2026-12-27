import { useState } from "react";
import { ChevronRight, Clock, ReceiptText, RotateCcw, ShieldCheck } from "lucide-react";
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
    ? "border-line bg-cream text-ink/75"
    : tone === "done"
      ? "border-sage-deep/30 bg-sage text-ink"
      : tone === "dead"
        ? "border-flame/25 bg-flame-soft text-flame-2"
        : "border-line bg-cream text-ink";
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-[11.5px] font-medium ${styles}`}
    >
      {tone === "active" && <span className="h-1.5 w-1.5 rounded-full bg-flame" />}
      {statusLabel(status)}
    </span>
  );
}

function Steps({ status }: { status: OrderStatus }) {
  if (status === "CANCELLED") {
    return (
      <div className="rounded-[10px] border border-line bg-paper/40 px-3.5 py-3 text-[12px] leading-relaxed text-muted">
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
                className={`absolute right-1/2 top-[5px] h-px w-full -translate-y-1/2 ${index <= activeIndex ? "bg-ink/60" : "bg-ink/12"}`}
              />
            )}
            <div className="relative z-10 flex flex-col items-center gap-1.5">
              <span
                aria-hidden="true"
                className={`grid h-[11px] w-[11px] place-items-center rounded-full border ${
                  done
                    ? current
                      ? "border-flame bg-flame"
                      : "border-ink bg-ink"
                    : "border-ink/20 bg-cream"
                }`}
              />
              <span
                className={`w-full truncate text-center text-[10.5px] ${
                  done ? "font-medium text-ink/80" : "text-faint"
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
      <div className="rounded-[12px] border border-line bg-paper/50 px-4 py-3 text-[12.5px] text-muted">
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
      <section className="overflow-hidden rounded-[14px] border border-line bg-cream" aria-label={`Order ${order.id}`}>
        <div className="flex items-start gap-3 px-4 pb-3 pt-4 sm:px-5">
          <div className="relative hidden h-12 w-12 shrink-0 overflow-hidden rounded-[10px] bg-paper-deep sm:block">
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
                <p className="text-[12px] text-muted">
                  {order.status === "CANCELLED" ? "Order cancelled" : order.status === "DELIVERED" ? "Order delivered" : "Order placed"}
                </p>
                <h3 className="mt-1 truncate font-display text-[21px] leading-none tracking-[-0.02em]">
                  {order.restaurant_name}
                </h3>
              </div>
              <StatusPill status={order.status} />
            </div>
            <p className="mono mt-1.5 truncate text-[11px] text-muted">
              {order.id} · {dateTimeLabel(order.placed_at)}
            </p>
          </div>
        </div>
        <div className="px-4 sm:px-5">
          <Steps status={order.status} />
        </div>
        <div className="mt-3.5 flex flex-wrap items-end justify-between gap-3 border-t border-line px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="truncate text-[12.5px] text-ink/75">
              {orderItemsSummary(order)} · <span className="mono font-medium text-ink">{inr(order.total)}</span>
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-[11.5px] text-muted">
              <Clock size={13} strokeWidth={1.75} />
              {deliveryLine(order)}
              <span className="text-faint"> · demo-speed simulator</span>
            </p>
          </div>
          {onOpen && (
            <button type="button" onClick={onOpen} className="btn btn-quiet px-3.5! py-2! text-[12px]!">
              View order
              <ChevronRight size={14} strokeWidth={1.75} />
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
          <p className="mono text-[12px] text-muted">Order {order.id}</p>
          <h2 className="mt-1.5 font-display text-[30px] leading-[1.02] tracking-[-0.02em]">{order.restaurant_name}</h2>
          <p className="mt-1.5 text-[12.5px] text-muted">
            {order.cuisine} · placed {dateTimeLabel(order.placed_at)}
          </p>
        </div>
        <StatusPill status={order.status} />
      </div>

      <div className="rounded-[14px] border border-line bg-paper/40 px-4 py-4 sm:px-5">
        <Steps status={order.status} />
      </div>

      {order.items.length > 0 && (
        <ul className="divide-y divide-line rounded-[14px] border border-line">
          {order.items.map((item) => {
            const dish = getDish(item.dish_id);
            const image = dish ? CATEGORY_IMAGE[categoryForDish(dish)] : CATEGORY_IMAGE.other;
            return (
              <li key={item.dish_id} className="flex items-center gap-3 px-3.5 py-2.5">
                <img src={image} alt="" className="h-11 w-11 shrink-0 rounded-[9px] object-cover" loading="lazy" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">
                    {item.qty > 1 ? `${item.qty} × ` : ""}
                    {item.name}
                  </p>
                  <p className="mono mt-0.5 text-[11.5px] text-muted">
                    {item.qty > 1 ? `${item.qty} × ${inr(item.price)}` : "1 plate"}
                  </p>
                </div>
                <span className="mono shrink-0 text-[13px]">{inr(item.line_total)}</span>
              </li>
            );
          })}
        </ul>
      )}

      <div className="grid gap-x-8 gap-y-1.5 text-[12.5px] sm:grid-cols-2">
        {orderBillRows(order).map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-3 text-ink/65">
            <span>{row.label}</span>
            <span className="mono">{row.amount === 0 && row.label === "Delivery fee" ? "Free" : inr(row.amount)}</span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-line pt-3">
        <span className="text-[13px] font-medium">Paid on delivery</span>
        <span className="font-display text-[28px] font-medium leading-none tracking-[-0.02em] tabular-nums">
          {inr(order.total)}
        </span>
      </div>
      <p className="flex items-start gap-2 rounded-[12px] border border-line bg-paper/40 px-3.5 py-3 text-[12px] leading-relaxed text-muted">
        <ShieldCheck size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-sage-deep" />
        Every line was checked against your taste profile before the kitchen saw it. Statuses advance in demo time so
        you can watch the whole journey; the ETA comes from kitchen prep plus distance.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        {isCancelable(order.status) && (
          <button
            type="button"
            onClick={cancelOrder}
            disabled={state.busy}
            className={`btn py-2.5! ${confirmCancel ? "btn-flame" : "btn-quiet"}`}
          >
            {confirmCancel ? "Tap again to cancel this order" : "Cancel order"}
          </button>
        )}
        {confirmCancel && isCancelable(order.status) && (
          <button
            type="button"
            onClick={() => setConfirmCancel(false)}
            className="text-[12.5px] text-muted underline decoration-ink/20 underline-offset-4 hover:text-ink"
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
            <RotateCcw size={15} strokeWidth={1.75} />
            Order that again
          </button>
        )}
        {state.busy && <span className="text-[12px] text-muted">Genie is updating your order…</span>}
      </div>
    </div>
  );
}

function OrdersView() {
  const state = useRuntime();
  const orders = state.orders;

  if (!orders.length) {
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[20px] border border-line bg-cream">
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-[900px] flex-col items-center justify-center px-6 py-14 text-center">
            <span className="grid h-16 w-16 place-items-center rounded-[14px] bg-sage text-ink">
              <ReceiptText size={26} strokeWidth={1.6} />
            </span>
            <p className="eyebrow mt-5">No orders yet</p>
            <h1 className="display mt-3 max-w-[520px] text-[36px] text-ink sm:text-[46px]">
              Your first order starts with a craving
            </h1>
            <p className="mt-4 max-w-[420px] text-pretty text-[14px] leading-relaxed text-ink/65">
              When Genie places something for you, it will live here — with live status, the full bill and a one-tap
              "order that again".
            </p>
            <button type="button" onClick={() => runtime.setView("genie")} className="btn btn-ink mt-7 px-5! py-3.5!">
              Tell Genie what you're craving
              <ChevronRight size={16} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const active = orders.filter((order) => statusTone(order.status) === "active").length;
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[20px] border border-line bg-cream">
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto w-full max-w-[980px]">
          <div className="flex flex-wrap items-end justify-between gap-5 border-b border-line pb-6">
            <div className="min-w-0">
              <p className="eyebrow">
                <ReceiptText size={15} strokeWidth={1.75} />
                Your orders
              </p>
              <h1 className="display mt-3 text-[38px] text-ink sm:text-[50px]">
                From craving <span className="text-flame">to doorstep</span>
              </h1>
              <p className="mt-3 max-w-[540px] text-pretty text-[13.5px] leading-relaxed text-ink/65">
                {orders.length} order{orders.length === 1 ? "" : "s"}
                {active > 0 ? ` · ${active} still moving` : " · all settled"}. Live statuses are pushed straight into your
                chat with Genie.
              </p>
            </div>
            <button type="button" onClick={() => runtime.setView("genie")} className="btn btn-ink py-3!">
              Back to Genie
              <ChevronRight size={16} strokeWidth={1.75} />
            </button>
          </div>

          <div className="mt-6 space-y-4">
            {orders.map((order) => {
              const image = restaurantImage(order.restaurant_id, order.cuisine);
              const terminal = order.status === "DELIVERED" || order.status === "CANCELLED";
              return (
                <article key={order.id} className="animate-rise rounded-[16px] border border-line bg-cream p-4">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <div className="relative h-[88px] w-full shrink-0 overflow-hidden rounded-[12px] bg-paper-deep sm:h-[92px] sm:w-[116px]">
                      <img src={image} alt="" className="h-full w-full object-cover" loading="lazy" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate font-display text-[23px] leading-none tracking-[-0.02em]">
                          {order.restaurant_name}
                        </h2>
                        <StatusPill status={order.status} quiet />
                      </div>
                      <p className="mt-2 line-clamp-1 text-[13px] text-ink/70">{orderItemsSummary(order)}</p>
                      <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-muted">
                        <span className="mono">{order.id}</span>
                        <span className="h-1 w-1 rounded-full bg-faint" />
                        <span>{dateTimeLabel(order.placed_at)}</span>
                        <span className="h-1 w-1 rounded-full bg-faint" />
                        <span className="inline-flex items-center gap-1.5">
                          <Clock size={13} strokeWidth={1.75} />
                          {terminal ? deliveryLine(order) : `${etaCopy(order.eta_minutes)} ETA · by ${clockTime(order.deliver_by)}`}
                        </span>
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                      <span className="font-display text-[26px] font-medium leading-none tracking-[-0.02em] tabular-nums">
                        {inr(order.total)}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => runtime.openTracker(order.id)}
                          className="btn btn-quiet px-3.5! py-2.5! text-[12px]!"
                        >
                          Track order
                          <ChevronRight size={14} strokeWidth={1.75} />
                        </button>
                        {terminal && (
                          <button
                            type="button"
                            onClick={() => runtime.orderAgain(order.id)}
                            disabled={state.busy}
                            className="btn btn-ink px-3.5! py-2.5! text-[12px]!"
                            title={state.cart.empty ? "Rebuild this cart" : "Available once your current cart is empty"}
                          >
                            <RotateCcw size={14} strokeWidth={1.75} />
                            Again
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {statusTone(order.status) === "active" && (
                    <div className="mt-3.5 rounded-[12px] border border-line bg-paper/40 px-4 py-3">
                      <Steps status={order.status} />
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          <p className="mt-5 text-center text-[12px] leading-relaxed text-muted">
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

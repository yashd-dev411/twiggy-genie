import type { DishCategory, OrderStatus } from "@/core/types";

export const CUISINE_CATEGORY: Record<string, DishCategory> = {
  Biryani: "biryani",
  "South Indian": "south_indian",
  "North Indian": "north_indian",
  Chinese: "chinese",
  "Street Food": "street_food",
  Healthy: "healthy",
  Desserts: "dessert",
  Seafood: "seafood",
};

export function categoryForCuisine(cuisine: string): DishCategory {
  return CUISINE_CATEGORY[cuisine] ?? "biryani";
}

export function clockTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  } catch {
    return new Date(ts).toISOString();
  }
}

export function shortDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  } catch {
    return new Date(ts).toISOString().slice(0, 10);
  }
}

export function dateTimeLabel(ts: number): string {
  try {
    return new Date(ts).toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return new Date(ts).toISOString();
  }
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "T";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? "" : "";
  return `${first}${last}`.toUpperCase();
}

export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

export function statusLabel(status: OrderStatus): string {
  switch (status) {
    case "PLACED":
      return "Placed";
    case "ACCEPTED":
      return "Accepted";
    case "PREPARING":
      return "Preparing";
    case "OUT_FOR_DELIVERY":
      return "On the way";
    case "DELIVERED":
      return "Delivered";
    case "CANCELLED":
      return "Cancelled";
  }
}

export function statusTone(status: OrderStatus): "active" | "done" | "dead" {
  if (status === "DELIVERED") return "done";
  if (status === "CANCELLED") return "dead";
  return "active";
}

export const ORDER_STEPS: Array<{ key: OrderStatus | "OUT_FOR_DELIVERY"; label: string }> = [
  { key: "PLACED", label: "Placed" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "PREPARING", label: "Preparing" },
  { key: "OUT_FOR_DELIVERY", label: "On the way" },
  { key: "DELIVERED", label: "Delivered" },
];

export function stepIndexFor(status: OrderStatus): number {
  switch (status) {
    case "PLACED":
      return 0;
    case "ACCEPTED":
      return 1;
    case "PREPARING":
      return 2;
    case "OUT_FOR_DELIVERY":
      return 3;
    case "DELIVERED":
      return 4;
    default:
      return -1;
  }
}

export function generatedLabel(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

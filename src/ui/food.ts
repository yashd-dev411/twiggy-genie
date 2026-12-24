/**
 * Browser-side presentation mapping: cuisine categories -> bundled food photography.
 * Kept separate from the core so the commerce/agent engine can run in Node without asset imports.
 */
import type { DishCategory } from "@/core/types";
import { RESTAURANTS } from "@/core/catalog";
import { categoryForCuisine } from "@/ui/format";
import biryani from "@/assets/food/biryani.jpg";
import chinese from "@/assets/food/chinese.jpg";
import dessert from "@/assets/food/dessert.jpg";
import healthy from "@/assets/food/healthy.jpg";
import lassi from "@/assets/food/lassi.jpg";
import northIndian from "@/assets/food/north-indian.jpg";
import seafood from "@/assets/food/seafood.jpg";
import southIndian from "@/assets/food/south-indian.jpg";
import streetFood from "@/assets/food/street-food.jpg";
import thali from "@/assets/food/thali.jpg";

export const CATEGORY_IMAGE: Record<DishCategory, string> = {
  biryani,
  south_indian: southIndian,
  north_indian: northIndian,
  chinese,
  street_food: streetFood,
  healthy,
  dessert,
  seafood,
  other: northIndian,
};

export const CATEGORY_LABEL: Record<DishCategory, string> = {
  biryani: "Biryani & rice",
  south_indian: "South Indian",
  north_indian: "North Indian",
  chinese: "Indo-Chinese",
  street_food: "Street food",
  healthy: "Healthy bowls",
  dessert: "Desserts",
  seafood: "Seafood",
  other: "Comfort food",
};

export const HERO_IMAGES = { thali, biryani, southIndian, northIndian, dessert, lassi, chinese };

/**
 * One distinct cover photo per restaurant, served from /food/restaurants/.
 * Restaurants are numbered within their cuisine (sorted by id): 01 is the
 * original category photo, 02+ are tiles from generated food photo grids.
 * This keeps all 120 kitchens visually unique while dish cards keep the
 * category photos above.
 */
const CUISINE_SLUG: Record<string, string> = {
  "South Indian": "south-indian",
  Chinese: "chinese",
  Biryani: "biryani",
  "Street Food": "street-food",
  Healthy: "healthy",
  Desserts: "desserts",
  "North Indian": "north-indian",
  Seafood: "seafood",
};

const RESTAURANT_PHOTO: Record<string, string> = {};
{
  const counts: Record<string, number> = {};
  for (const restaurant of [...RESTAURANTS].sort((a, b) => a.id.localeCompare(b.id))) {
    const slug = CUISINE_SLUG[restaurant.cuisine];
    if (!slug) continue;
    counts[slug] = (counts[slug] ?? 0) + 1;
    RESTAURANT_PHOTO[restaurant.id] = `/food/restaurants/${slug}-${String(counts[slug]).padStart(2, "0")}.jpg`;
  }
}

/** Unique cover photo for a restaurant, with the category photo as fallback. */
export function restaurantImage(restaurantId: string, cuisine: string): string {
  return RESTAURANT_PHOTO[restaurantId] ?? CATEGORY_IMAGE[categoryForCuisine(cuisine)];
}

/** Fallback handler for restaurant cover images when /food/ files are unavailable. */
export function restaurantImageFallback(cuisine: string): string {
  return CATEGORY_IMAGE[categoryForCuisine(cuisine)];
}

export const STOCK_CREDITS = [
  "Pure Punjabi (Pexels)",
  "Jack Baghel (Pexels)",
  "Alberta Studios / Harish .P (Pexels)",
  "Nano Erdozain (Pexels)",
  "Swapnali Khaire (Pexels)",
  "Novkov Visuals (Pexels)",
  "Dino Uniyal (Pexels)",
  "Ganshyam Ramchandanni (Pexels)",
  "Aditya Mara (Pexels)",
  "Chait Goli (Pexels)",
];

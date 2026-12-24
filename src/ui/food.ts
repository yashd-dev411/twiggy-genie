/**
 * Browser-side presentation mapping: cuisine categories -> bundled food photography.
 * Kept separate from the core so the commerce/agent engine can run in Node without asset imports.
 */
import type { DishCategory } from "@/core/types";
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

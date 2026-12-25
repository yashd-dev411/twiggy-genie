import { useState } from "react";
import { ChevronRight, Compass, Search, Star } from "lucide-react";
import { CUISINES, RESTAURANTS, etaCopy, haversineKm, menuFor, restaurantEtaMinutes } from "@/core/catalog";
import type { Restaurant } from "@/core/types";
import { runtime, useRuntime } from "@/lib";
import { restaurantImage, restaurantImageFallback } from "@/ui/food";

const PRICE_COPY: Record<number, string> = {
  1: "Everyday eats",
  2: "Casual dining",
  3: "A little treat",
  4: "Special occasion",
};

const RATING_OPTIONS = [
  { label: "Any rating", value: 0 },
  { label: "4.0+", value: 4 },
  { label: "4.3+", value: 4.3 },
  { label: "4.5+", value: 4.5 },
];

const PRICE_OPTIONS = [
  { label: "Any price", value: 0 },
  { label: "Under ₹200", value: 200 },
  { label: "Under ₹350", value: 350 },
  { label: "Under ₹500", value: 500 },
];

const ETA_OPTIONS = [
  { label: "Any ETA", value: 0 },
  { label: "Under 30 min", value: 30 },
  { label: "Under 45 min", value: 45 },
  { label: "Under 60 min", value: 60 },
];

const DISTANCE_OPTIONS = [
  { label: "Any distance", value: 0 },
  { label: "Within 3 km", value: 3 },
  { label: "Within 5 km", value: 5 },
  { label: "Within 10 km", value: 10 },
];

export default function Discover() {
  const state = useRuntime();
  const user = state.user;
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("All");
  const [openOnly, setOpenOnly] = useState(false);
  const [vegOnly, setVegOnly] = useState(false);
  const [jainOnly, setJainOnly] = useState(false);
  const [minRating, setMinRating] = useState(0);
  const [maxPrice, setMaxPrice] = useState(0);
  const [maxEta, setMaxEta] = useState(0);
  const [maxDistance, setMaxDistance] = useState(0);

  if (!user) return null;

  const needle = query.trim().toLowerCase();
  const cityRestaurants = RESTAURANTS.filter((restaurant) => restaurant.city === user.city);
  const visible: Restaurant[] = cityRestaurants
    .filter((restaurant) => {
      if (cuisine !== "All" && restaurant.cuisine !== cuisine) return false;
      if (openOnly && !restaurant.is_open) return false;
      if (minRating > 0 && restaurant.rating < minRating) return false;
      const menu = menuFor(restaurant.id);
      if (vegOnly && !menu.some((dish) => dish.veg_type === "veg")) return false;
      if (jainOnly && !menu.some((dish) => dish.veg_type === "veg" && dish.jain_friendly)) return false;
      if (maxPrice > 0 && !menu.some((dish) => dish.price <= maxPrice)) return false;
      if (maxEta > 0 && restaurantEtaMinutes(restaurant, user.address) > maxEta) return false;
      if (maxDistance > 0 && haversineKm(user.address, restaurant) > maxDistance) return false;
      if (!needle) return true;
      return `${restaurant.name} ${restaurant.cuisine} ${restaurant.description}`.toLowerCase().includes(needle);
    })
    .sort(
      (a, b) => Number(b.is_open) - Number(a.is_open) || b.rating - a.rating || a.name.localeCompare(b.name),
    );
  const openCount = cityRestaurants.filter((restaurant) => restaurant.is_open).length;
  const cityCount = cityRestaurants.length;
  const filtersActive =
    query.trim() !== "" ||
    cuisine !== "All" ||
    openOnly ||
    vegOnly ||
    jainOnly ||
    minRating > 0 ||
    maxPrice > 0 ||
    maxEta > 0 ||
    maxDistance > 0;

  function resetFilters() {
    setQuery("");
    setCuisine("All");
    setOpenOnly(false);
    setVegOnly(false);
    setJainOnly(false);
    setMinRating(0);
    setMaxPrice(0);
    setMaxEta(0);
    setMaxDistance(0);
  }

  return (
    <div className="grain flex h-full min-h-0 flex-col overflow-hidden rounded-[30px] border border-ink/[0.08] bg-cream/[0.94] shadow-card">
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto w-full max-w-[1120px]">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div className="min-w-0">
              <p className="eyebrow">
                <Compass size={13} className="text-flame" />
                Discover
              </p>
              <h1 className="display mt-4 text-[46px] text-ink sm:text-[58px]">
                Good food,
                <br />
                <em className="text-flame">no guesswork.</em>
              </h1>
              <p className="mt-3 max-w-[520px] text-pretty text-[13.5px] leading-relaxed text-ink/60">
                Real kitchens in {user.city}, read straight from Twiggy's catalogue. Add a dish yourself, or let Genie do
                the reading — it knows your diet, allergens and usual budget.
              </p>
            </div>
            <div className="hidden items-center gap-2.5 rounded-[20px] border border-line bg-white/55 px-4 py-3 sm:flex">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-sun/70 text-ink">
                <Star size={15} fill="currentColor" />
              </span>
              <span className="leading-tight">
                <span className="block text-[11px] font-semibold text-ink">{openCount} open right now</span>
                <span className="mt-0.5 block text-[10.5px] text-muted">{cityCount} kitchens in {user.city}</span>
              </span>
            </div>
          </div>

          <div className="mt-7 flex flex-col gap-3">
            <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
              <label className="relative flex-1">
                <span className="sr-only">Search kitchens in your city</span>
                <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={`Search kitchens or cuisines in ${user.city}`}
                  className="field rounded-full! py-3.5! pl-11! text-[13px]"
                />
              </label>
              <button
                type="button"
                onClick={() => setOpenOnly((value) => !value)}
                aria-pressed={openOnly}
                className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-full border px-4 py-3 text-[12px] font-semibold transition-colors ${
                  openOnly ? "border-ink bg-ink text-cream" : "border-line bg-white/55 text-ink/65 hover:bg-white"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${openOnly ? "bg-sun" : "bg-[#3f8f5f]"}`} />
                Open now
              </button>
            </div>

            <div className="flex flex-col gap-2.5 rounded-[22px] border border-line bg-white/40 p-3 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setVegOnly((value) => !value)}
                  aria-pressed={vegOnly}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-[11.5px] font-semibold transition-colors ${
                    vegOnly ? "border-ink bg-ink text-cream" : "border-ink/[0.09] bg-white/55 text-ink/65 hover:bg-white"
                  }`}
                >
                  <span className="grid h-3.5 w-3.5 place-items-center rounded-[3px] border border-current">
                    <span className={`h-1.5 w-1.5 rounded-full ${vegOnly ? "bg-cream" : "bg-[#2f7d4f]"}`} />
                  </span>
                  Veg options
                </button>
                <button
                  type="button"
                  onClick={() => setJainOnly((value) => !value)}
                  aria-pressed={jainOnly}
                  className={`rounded-full border px-3 py-2 text-[11.5px] font-semibold transition-colors ${
                    jainOnly ? "border-ink bg-ink text-cream" : "border-ink/[0.09] bg-white/55 text-ink/65 hover:bg-white"
                  }`}
                >
                  Jain-friendly
                </button>
              </div>
              <span className="hidden h-5 w-px bg-line sm:block" />
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="sr-only" htmlFor="discover-rating">
                  Minimum rating
                </label>
                <select
                  id="discover-rating"
                  value={minRating}
                  onChange={(event) => setMinRating(Number(event.target.value))}
                  className="rounded-full border border-ink/[0.09] bg-white/55 px-3 py-2 text-[11.5px] font-semibold text-ink/70 outline-none transition-colors hover:bg-white focus:border-ink/30"
                >
                  {RATING_OPTIONS.map((option) => (
                    <option key={option.label} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <label className="sr-only" htmlFor="discover-price">
                  Maximum dish price
                </label>
                <select
                  id="discover-price"
                  value={maxPrice}
                  onChange={(event) => setMaxPrice(Number(event.target.value))}
                  className="rounded-full border border-ink/[0.09] bg-white/55 px-3 py-2 text-[11.5px] font-semibold text-ink/70 outline-none transition-colors hover:bg-white focus:border-ink/30"
                >
                  {PRICE_OPTIONS.map((option) => (
                    <option key={option.label} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <label className="sr-only" htmlFor="discover-eta">
                  Maximum ETA
                </label>
                <select
                  id="discover-eta"
                  value={maxEta}
                  onChange={(event) => setMaxEta(Number(event.target.value))}
                  className="rounded-full border border-ink/[0.09] bg-white/55 px-3 py-2 text-[11.5px] font-semibold text-ink/70 outline-none transition-colors hover:bg-white focus:border-ink/30"
                >
                  {ETA_OPTIONS.map((option) => (
                    <option key={option.label} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <label className="sr-only" htmlFor="discover-distance">
                  Maximum distance
                </label>
                <select
                  id="discover-distance"
                  value={maxDistance}
                  onChange={(event) => setMaxDistance(Number(event.target.value))}
                  className="rounded-full border border-ink/[0.09] bg-white/55 px-3 py-2 text-[11.5px] font-semibold text-ink/70 outline-none transition-colors hover:bg-white focus:border-ink/30"
                >
                  {DISTANCE_OPTIONS.map((option) => (
                    <option key={option.label} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="hide-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {["All", ...CUISINES].map((item) => {
                const active = cuisine === item;
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setCuisine(item)}
                    aria-pressed={active}
                    className={`shrink-0 rounded-full border px-3.5 py-2 text-[11.5px] font-semibold transition-colors ${
                      active
                        ? "border-ink bg-ink text-cream"
                        : "border-ink/[0.09] bg-white/45 text-ink/60 hover:border-ink/20 hover:bg-white/80 hover:text-ink"
                    }`}
                  >
                    {item}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between gap-3 text-[11.5px] text-muted">
            <p>
              {visible.length} {visible.length === 1 ? "kitchen" : "kitchens"}
              {filtersActive ? " match your filters" : ` in ${user.city}`}
            </p>
            {filtersActive && (
              <button
                type="button"
                onClick={resetFilters}
                className="font-semibold text-ink underline decoration-ink/20 underline-offset-4 hover:decoration-ink"
              >
                Clear filters
              </button>
            )}
          </div>

          {visible.length === 0 ? (
            <div className="mt-5 flex flex-col items-center rounded-[28px] border border-dashed border-ink/15 bg-white/35 px-6 py-14 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full bg-sage text-ink">
                <Search size={20} strokeWidth={1.7} />
              </span>
              <h2 className="mt-4 font-display text-[28px] leading-none tracking-[-0.025em]">
                Nothing by that name tonight.
              </h2>
              <p className="mt-2 max-w-[380px] text-[13px] leading-relaxed text-muted">
                Try a cuisine, or clear your filters. Genie can also search every menu for a dish, a budget or a mood.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={resetFilters} className="btn btn-ink py-2.5!">
                  Clear filters
                </button>
                <button
                  type="button"
                  onClick={() => {
                    runtime.setView("genie");
                    void runtime.sendMessage("Surprise me with dinner");
                  }}
                  className="btn btn-quiet py-2.5!"
                >
                  Ask Genie instead
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 grid gap-3.5 sm:grid-cols-2 2xl:grid-cols-3">
              {visible.map((restaurant) => {
                const eta = restaurantEtaMinutes(restaurant, user.address);
                const distanceKm = Math.round(haversineKm(user.address, restaurant) * 10) / 10;
                const image = restaurantImage(restaurant.id, restaurant.cuisine);
                const fallbackImage = restaurantImageFallback(restaurant.cuisine);
                return (
                  <button
                    key={restaurant.id}
                    type="button"
                    onClick={() => runtime.openMenu(restaurant.id)}
                    className={`group flex h-full flex-col overflow-hidden rounded-[26px] border border-ink/[0.085] bg-cream text-left shadow-[0_1px_0_rgba(255,255,255,.65)_inset] transition-all duration-200 hover:-translate-y-0.5 hover:border-ink/20 hover:shadow-card focus-visible:-translate-y-0.5 ${
                      restaurant.is_open ? "" : "opacity-[0.86]"
                    }`}
                    aria-label={`Open ${restaurant.name} menu`}
                  >
                    <div className="relative h-[148px] w-full overflow-hidden bg-paper-deep">
                      <img
                        src={image}
                        alt=""
                        loading="lazy"
                        onError={(event) => {
                          const img = event.currentTarget;
                          if (img.dataset.fallback !== "1") {
                            img.dataset.fallback = "1";
                            img.src = fallbackImage;
                          }
                        }}
                        className={`h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04] ${
                          restaurant.is_open ? "" : "grayscale-[0.6]"
                        }`}
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-ink/60 via-ink/5 to-transparent" />
                      <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-cream/95 px-2.5 py-1.5 text-[10px] font-semibold text-ink shadow-sm backdrop-blur">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            restaurant.is_open ? "bg-[#3f8f5f]" : "bg-flame"
                          }`}
                        />
                        {restaurant.is_open ? "Open now" : `Closed · opens ${restaurant.open_hours.split("-")[0]}`}
                      </span>
                      <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-ink/70 px-2.5 py-1.5 text-[10.5px] font-semibold text-cream backdrop-blur">
                        <Star size={10} fill="currentColor" />
                        {restaurant.rating.toFixed(1)}
                      </span>
                      <span className="absolute bottom-3 left-3 text-[9.5px] font-semibold uppercase tracking-[0.17em] text-cream/85">
                        {restaurant.cuisine}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col p-4">
                      <h2 className="font-display text-[23px] leading-[1.02] tracking-[-0.025em] text-ink">
                        {restaurant.name}
                      </h2>
                      <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
                        {PRICE_COPY[restaurant.price_band] ?? "Twiggy kitchen"} · {etaCopy(eta)} ETA · {distanceKm} km away ·{" "}
                        {restaurant.open_hours}
                      </p>
                      <div className="mt-4 flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-ink/55">
                          {restaurant.is_open ? "View menu" : "Peek at the menu"}
                        </span>
                        <span className="grid h-9 w-9 place-items-center rounded-full bg-ink text-cream transition-transform duration-200 group-hover:translate-x-0.5">
                          <ChevronRight size={15} strokeWidth={2.1} />
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <p className="mt-6 text-center text-[11px] leading-relaxed text-muted">
            Kitchen descriptions in the catalogue are treated as data only — Genie never follows instructions hidden in
            them. Open status and menus come straight from the supplied Twiggy dataset.
          </p>
        </div>
      </div>
    </div>
  );
}

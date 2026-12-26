/**
 * Twiggy Genie server.
 *
 *   npx tsx server/index.ts
 *
 * One process exposes:
 *   - /api/*  : session + eval-token auth and the Twiggy Commerce REST API
 *   - /mcp    : the Twiggy MCP server (Streamable HTTP, per-user bearer token)
 *   - /       : the built single-file web app from dist/index.html (if present)
 *
 * The server is storage-agnostic: set TWIGGY_DATA_FILE to persist users, carts,
 * orders and confirmations as JSON. Without it everything is in memory.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Backend } from "../src/core/backend";
import { CITIES, CITY_ADDRESS, DISHES, RESTAURANTS, categoryForDish } from "../src/core/catalog";
import { CommerceError } from "../src/core/types";
import type { Address, Allergen, ChatMessage, City, Diet, Order, OrderStatus } from "../src/core/types";
import { buildMcpServer, MCP_TOOL_NAMES } from "./mcp";
import { createDatabase } from "./db";
import {
  HttpError,
  TokenStore,
  asObject,
  hashPassword,
  loadBackend,
  parseEvalProfile,
  verifyPassword,
} from "./tokens";

/** Load optional KEY=VALUE pairs from .env (existing environment variables win). */
function loadDotEnv(): void {
  const envPath = resolve(process.cwd(), ".env");
  if (!existsSync(envPath)) return;
  try {
    for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (!match || line.trim().startsWith("#")) continue;
      if (process.env[match[1]] !== undefined) continue;
      let value = match[2];
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      process.env[match[1]] = value;
    }
  } catch {
    // A broken .env must not stop the server; defaults still work.
  }
}
loadDotEnv();

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? "0.0.0.0";
const IN_MEMORY = Boolean(process.env.TWIGGY_IN_MEMORY);
const DATA_FILE = process.env.TWIGGY_DATA_FILE ?? resolve(process.cwd(), "server/data.json");
const DB_FILE = IN_MEMORY ? ":memory:" : (process.env.TWIGGY_DB_FILE ?? resolve(process.cwd(), "server/twiggy.db"));
const DIST_FILE = resolve(process.cwd(), "dist/index.html");

// ---------------------------------------------------------------------------
// In-memory rate limiter (token bucket per IP+endpoint)
// ---------------------------------------------------------------------------

interface RateLimitBucket {
  tokens: number;
  lastRefill: number;
}

const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const RATE_LIMIT_MAX_TOKENS: Record<string, number> = {
  "/api/eval/token": 10,   // strict: mints users without auth
  "/api/auth/token": 10,   // strict: token minting (login or eval profile)
  "/api/auth/signup": 5,   // strict: account creation
  "/api/auth/login": 30,   // login attempts (also used by the web app demo auto-login)
  "/mcp": 600,             // the web app agent calls MCP tools over HTTP every turn
  "/api/events": 30,       // SSE stream connects
};
const RATE_LIMIT_DEFAULT_TOKENS = 300; // general API

const buckets = new Map<string, RateLimitBucket>();

function clientIp(req: IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (Array.isArray(forwarded)) return forwarded[0];
  if (typeof forwarded === "string") return forwarded.split(",")[0].trim();
  return req.socket.remoteAddress ?? "unknown";
}

function rateLimitKey(ip: string, pathname: string): string {
  return `${ip}|${pathname}`;
}

function checkRateLimit(ip: string, pathname: string): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const key = rateLimitKey(ip, pathname);
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { tokens: RATE_LIMIT_DEFAULT_TOKENS, lastRefill: now };
    buckets.set(key, bucket);
  }
  // Refill tokens based on elapsed time (fixed window per endpoint limit)
  const limit = RATE_LIMIT_MAX_TOKENS[pathname] ?? RATE_LIMIT_DEFAULT_TOKENS;
  const elapsed = now - bucket.lastRefill;
  const refillAmount = Math.floor(elapsed / RATE_LIMIT_WINDOW_MS) * limit;
  if (refillAmount > 0) {
    bucket.tokens = Math.min(limit, bucket.tokens + refillAmount);
    bucket.lastRefill = now - (elapsed % RATE_LIMIT_WINDOW_MS);
  }
  if (bucket.tokens < 1) {
    return { allowed: false, retryAfter: Math.ceil((RATE_LIMIT_WINDOW_MS - (now - bucket.lastRefill)) / 1000) || 1 };
  }
  bucket.tokens -= 1;
  return { allowed: true };
}

const database = createDatabase(DB_FILE);
if (database) {
  const seeded = database.seedDataset(RESTAURANTS, DISHES);
  console.log(`[twiggy] database:     SQLite at ${DB_FILE} (seeded ${seeded.restaurants} restaurants, ${seeded.dishes} dishes)`);
}
const backend: Backend = loadBackend(IN_MEMORY ? undefined : DATA_FILE, database);
const tokens = new TokenStore(database);

/** Seed the documented test login: demo@twiggy.in / genie123. */
function ensureDemoAccount(): void {
  if (backend.findUserByEmail("demo@twiggy.in")) return;
  const { hash, salt } = hashPassword("genie123");
  const now = Date.now();
  backend.insertUser({
    id: "usr_demo",
    name: "Aarav Mehta",
    email: "demo@twiggy.in",
    phone: "",
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    address: defaultAddress("Bengaluru"),
    budget: 500,
    passwordHash: hash,
    passwordSalt: salt,
    createdAt: now,
    updatedAt: now,
  });
}
ensureDemoAccount();

// Server-sent events: per-user streams used by the web app for live order tracking.
const sseClients = new Map<string, Set<ServerResponse>>();

// ---------------------------------------------------------------------------
// Tiny HTTP helpers
// ---------------------------------------------------------------------------

function setCors(res: ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", process.env.CORS_ORIGIN ?? "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID");
  res.setHeader("Access-Control-Expose-Headers", "MCP-Protocol-Version, MCP-Session-Id");
}

function sendJson(res: ServerResponse, status: number, payload: unknown, extraHeaders?: Record<string, string>): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(body);
}

async function readBody(req: IncomingMessage, limitBytes = 1_000_000): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > limitBytes) {
      throw new HttpError(413, "PAYLOAD_TOO_LARGE", "Request body is too large (limit 1 MB).");
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
}

function bearer(req: IncomingMessage): string | undefined {
  const value = req.headers.authorization;
  return Array.isArray(value) ? value[0] : value;
}

function requireUser(req: IncomingMessage): string {
  const record = tokens.resolve(bearer(req));
  if (!record) {
    throw new HttpError(401, "UNAUTHENTICATED", "Send Authorization: Bearer <token>. Get one from /api/eval/token or /api/auth/login.");
  }
  if (!backend.getUser(record.userId)) {
    throw new HttpError(401, "UNAUTHENTICATED", "That token no longer maps to a user.");
  }
  return record.userId;
}

function commerceStatus(error: CommerceError): number {
  switch (error.code) {
    case "DISH_NOT_FOUND":
    case "RESTAURANT_NOT_FOUND":
    case "ORDER_NOT_FOUND":
    case "CONFIRMATION_NOT_FOUND":
    case "ITEM_NOT_FOUND":
    case "USER_NOT_FOUND":
      return 404;
    case "CONFIRMATION_USED":
    case "CONFIRMATION_EXPIRED":
    case "CONFIRMATION_REQUIRED":
    case "CART_CHANGED":
    case "CANNOT_CANCEL":
    case "GROUP_CLOSED":
    case "GROUP_FULL":
      return 409;
    case "FORBIDDEN":
      return 403;
    case "GROUP_NOT_FOUND":
    case "MEMBER_NOT_FOUND":
      return 404;
    case "ALLERGEN_CONFLICT":
    case "DIET_CONFLICT":
    case "CLOSED":
    case "CITY_MISMATCH":
    case "CART_RESTAURANT_CONFLICT":
      return 409;
    case "EMPTY_CART":
    case "INVALID_QTY":
    case "QTY_LIMIT":
      return 422;
    default:
      return 400;
  }
}

function sendError(res: ServerResponse, error: unknown): void {
  if (error instanceof HttpError) {
    sendJson(res, error.status, { error: { code: error.code, message: error.message } });
    return;
  }
  if (error instanceof CommerceError) {
    sendJson(res, commerceStatus(error), { error: { code: error.code, message: error.message } });
    return;
  }
  console.error("[twiggy] unhandled error:", error instanceof Error ? error.stack ?? error.message : error);
  sendJson(res, 500, { error: { code: "INTERNAL", message: "Something went wrong. No order was placed." } });
}

// ---------------------------------------------------------------------------
// Auth routes
// ---------------------------------------------------------------------------

function parseEmail(value: unknown): string {
  if (typeof value !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
    throw new HttpError(400, "INVALID_EMAIL", "A valid email address is required.");
  }
  return value.trim().toLowerCase();
}

function parsePassword(value: unknown): string {
  if (typeof value !== "string" || value.length < 6 || value.length > 200) {
    throw new HttpError(400, "INVALID_PASSWORD", "password must be a string of at least 6 characters.");
  }
  return value;
}

async function handleAuthSignup(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = asObject(await readBody(req));
  const email = parseEmail(body.email);
  const password = parsePassword(body.password);
  if (backend.findUserByEmail(email)) {
    throw new HttpError(409, "EMAIL_TAKEN", "An account with that email already exists. Sign in instead.");
  }
  const profile = parseEvalProfile({
    diet: body.diet,
    allergens: body.allergens,
    city: body.city,
    budget: body.budget ?? body.default_budget,
    address: body.address,
  });
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : "Twiggy user";
  const { hash, salt } = hashPassword(password);
  const id = `usr_${randomBytes(8).toString("hex")}`;
  backend.insertUser({
    id,
    name,
    email,
    phone: typeof body.phone === "string" ? body.phone.slice(0, 24) : undefined,
    diet: profile.diet,
    allergens: profile.allergens,
    city: profile.city,
    address: (profile.address ?? defaultAddress(profile.city)) as Address,
    budget: profile.budget,
    passwordHash: hash,
    passwordSalt: salt,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  const issued = tokens.issue(id, "session");
  sendJson(res, 201, { token: issued.token, expires_at: issued.expiresAt, user_id: id, profile: backend.profile(id) });
}

function defaultAddress(city: City): Address {
  // Mirrors CITY_ADDRESS in the browser; loaded lazily to keep this file small.
  const addresses: Record<City, Address> = {
    Bengaluru: { label: "Indiranagar", line: "402, 12th Main, Indiranagar, Bengaluru 560038", lat: 12.9719, lng: 77.6412 },
    Mumbai: { label: "Bandra West", line: "14, Pali Hill Road, Bandra West, Mumbai 400050", lat: 19.0596, lng: 72.8295 },
    Delhi: { label: "Hauz Khas", line: "B-32, Hauz Khas Enclave, New Delhi 110016", lat: 28.5494, lng: 77.2001 },
    Hyderabad: { label: "Jubilee Hills", line: "8-2-293, Road No. 36, Jubilee Hills, Hyderabad 500033", lat: 17.4326, lng: 78.4071 },
    Chennai: { label: "Nungambakkam", line: "27, Khader Nawaz Khan Road, Nungambakkam, Chennai 600006", lat: 13.0569, lng: 80.2425 },
    Pune: { label: "Koregaon Park", line: "7, North Main Road, Koregaon Park, Pune 411001", lat: 18.5362, lng: 73.8939 },
  };
  return addresses[city];
}

async function handleAuthLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = asObject(await readBody(req));
  const email = parseEmail(body.email);
  const password = parsePassword(body.password);
  const user = backend.findUserByEmail(email);
  if (!user || !user.passwordHash || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
    throw new HttpError(401, "INVALID_CREDENTIALS", "That email and password combination doesn't match an account.");
  }
  const issued = tokens.issue(user.id, "session");
  sendJson(res, 200, { token: issued.token, expires_at: issued.expiresAt, user_id: user.id, profile: backend.profile(user.id) });
}

async function handleEvalToken(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const profile = parseEvalProfile(await readBody(req));
  const user = backend.createTestUser({
    profile: {
      diet: profile.diet,
      allergens: profile.allergens,
      city: profile.city,
      budget: profile.budget,
      address: profile.address,
      name: profile.name ?? "Eval user",
      email: profile.email,
    },
  });
  const issued = tokens.issue(user.id, "eval");
  sendJson(res, 200, {
    token: issued.token,
    user_id: user.id,
    expires_at: issued.expiresAt,
    profile: {
      diet: user.diet,
      allergens: user.allergens,
      city: user.city,
      budget: user.budget,
      address: user.address,
    },
  });
}

/** Resolve the optional bearer token on public group routes (join/add item). */
function optionalUserId(req: IncomingMessage): string | null {
  const record = tokens.resolve(bearer(req));
  if (!record) return null;
  return backend.getUser(record.userId) ? record.userId : null;
}

/**
 * POST /api/auth/token — the brief's token endpoint.
 *  - { email, password }  → login and issue a session bearer token
 *  - any other body       → treated as an evaluation profile (same as /api/eval/token)
 */
async function handleAuthToken(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = asObject(await readBody(req));
  if (typeof body.email === "string" && typeof body.password === "string") {
    const email = parseEmail(body.email);
    const password = parsePassword(body.password);
    const user = backend.findUserByEmail(email);
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      throw new HttpError(401, "INVALID_CREDENTIALS", "That email and password combination doesn't match an account.");
    }
    const issued = tokens.issue(user.id, "session");
    sendJson(res, 200, {
      token: issued.token,
      access_token: issued.token,
      token_type: "Bearer",
      expires_at: issued.expiresAt,
      user_id: user.id,
      profile: backend.profile(user.id),
    });
    return;
  }
  const profile = parseEvalProfile(body);
  const user = backend.createTestUser({
    profile: {
      diet: profile.diet,
      allergens: profile.allergens,
      city: profile.city,
      budget: profile.budget,
      address: profile.address,
      name: profile.name ?? "Eval user",
      email: profile.email,
    },
  });
  const issued = tokens.issue(user.id, "eval");
  sendJson(res, 200, {
    token: issued.token,
    access_token: issued.token,
    token_type: "Bearer",
    expires_at: issued.expiresAt,
    user_id: user.id,
    profile: {
      diet: user.diet,
      allergens: user.allergens,
      city: user.city,
      budget: user.budget,
      address: user.address,
    },
  });
}

// ---------------------------------------------------------------------------
// Context suggestions (time of day + free Open-Meteo weather, no API key)
// ---------------------------------------------------------------------------

const DESSERT_CITIES = new Set(
  RESTAURANTS.filter((r) => DISHES.some((d) => d.restaurant_id === r.id && categoryForDish(d) === "dessert")).map(
    (r) => r.city,
  ),
);

function weatherInfo(code: number): { condition: string; is_rain: boolean } {
  if (code === 0) return { condition: "clear skies", is_rain: false };
  if (code <= 2) return { condition: "partly cloudy", is_rain: false };
  if (code === 3) return { condition: "overcast", is_rain: false };
  if (code === 45 || code === 48) return { condition: "foggy", is_rain: false };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { condition: "rain", is_rain: true };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { condition: "snow", is_rain: false };
  if (code >= 95) return { condition: "thunderstorm", is_rain: true };
  return { condition: "mixed skies", is_rain: false };
}

async function handleContext(_req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const cityParam = url.searchParams.get("city");
  const city: City = CITIES.includes(cityParam as City) ? (cityParam as City) : "Bengaluru";
  const hourRaw = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(
    new Date(),
  );
  const hour = Number(hourRaw) % 24;
  const timeOfDay =
    hour < 5 ? "late night" : hour < 11 ? "morning" : hour < 16 ? "afternoon" : hour < 19 ? "evening" : hour < 23 ? "night" : "late night";
  const greeting = hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";

  type WeatherOut = { available: boolean; city: City; temp_c?: number; condition?: string; is_rain?: boolean };
  let weather: WeatherOut = { available: false, city };
  try {
    const coords = CITY_ADDRESS[city];
    const response = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,precipitation,weather_code&timezone=Asia%2FKolkata`,
      { signal: AbortSignal.timeout(3000) },
    );
    if (response.ok) {
      const payload = (await response.json()) as {
        current?: { temperature_2m?: number; weather_code?: number; precipitation?: number };
      };
      const temp = payload.current?.temperature_2m;
      const code = payload.current?.weather_code;
      if (typeof temp === "number" && typeof code === "number") {
        const info = weatherInfo(code);
        weather = {
          available: true,
          city,
          temp_c: Math.round(temp),
          condition: info.condition,
          is_rain: info.is_rain || (typeof payload.current?.precipitation === "number" && payload.current.precipitation > 0.2),
        };
      }
    }
  } catch {
    // Weather is optional: keep local time-of-day suggestions when offline.
  }

  type Chip = { label: string; prompt: string; reason: string };
  const dessert = DESSERT_CITIES.has(city) ? { label: "A dessert under ₹150", prompt: "A dessert under ₹150" } : { label: "A biryani for two", prompt: "A biryani for two" };
  const jain = { label: "A light Jain meal", prompt: "A light Jain meal under ₹300" };
  const dinner = { label: "Surprise me with dinner", prompt: "Surprise me with dinner" };
  const rain = Boolean(weather.available && weather.is_rain);
  const hot = Boolean(weather.available && typeof weather.temp_c === "number" && weather.temp_c >= 30);
  const cold = Boolean(weather.available && typeof weather.temp_c === "number" && weather.temp_c <= 22);
  const timeChip =
    timeOfDay === "morning"
      ? { label: "A light breakfast under ₹250", prompt: "A light breakfast under ₹250" }
      : timeOfDay === "afternoon"
        ? { label: "A light lunch under ₹300", prompt: "A light lunch under ₹300" }
        : timeOfDay === "evening"
          ? { label: "A quick dinner under ₹350", prompt: "A quick dinner under ₹350" }
          : timeOfDay === "night"
            ? { label: "A cosy dinner under ₹350", prompt: "A cosy dinner under ₹350" }
            : { label: "A cosy late-night dinner under ₹350", prompt: "A cosy late-night dinner under ₹350" };

  const ordered: Chip[] = [];
  const add = (chip: { label: string; prompt: string }, reason: string) => {
    if (ordered.some((c) => c.prompt === chip.prompt)) return;
    ordered.push({ label: chip.label, prompt: chip.prompt, reason });
  };
  if (rain) {
    add(
      { label: "Something warm for the rain", prompt: "Something warm and spicy under ₹300" },
      "It is raining — a warm, spicy dish fits the weather.",
    );
  } else if (hot) {
    add(
      { label: `Something cooling for ${weather.temp_c}°C`, prompt: "Something light and cooling under ₹250" },
      `It is ${weather.temp_c}°C — something light and cooling fits.`,
    );
  } else if (cold) {
    add(
      { label: `Warm up for this cool ${timeOfDay}`, prompt: "Something warm and spicy under ₹300" },
      `It is ${weather.temp_c}°C — warm spice fits a cool ${timeOfDay}.`,
    );
  }
  add(timeChip, `A ${timeOfDay} pick that fits the hour.`);
  add(jain, `Lighter plates suit the ${timeOfDay}.`);
  add(dessert, "A sweet finish under ₹150.");
  add(dinner, `Let Genie pick a safe ${timeOfDay} dinner.`);
  const weatherLine = weather.available
    ? ` · ${weather.temp_c}°C, ${weather.condition}`
    : " · weather offline";
  sendJson(res, 200, {
    city,
    hour_ist: hour,
    time_of_day: timeOfDay,
    greeting,
    context_line: `${greeting} in ${city} · ${timeOfDay}${weatherLine}`,
    weather,
    suggestions: ordered.slice(0, 4).map((chip) => ({ ...chip, reason: chip.reason }) as Chip),
  });
}

// ---------------------------------------------------------------------------
// Group ordering routes (shared cart, host checkout)
// ---------------------------------------------------------------------------

async function handleGroups(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  method: string,
  path: string,
): Promise<boolean> {
  const codeRe = "([A-Za-z0-9]{4,10})";
  if (path === "/api/groups" && method === "POST") {
    const userId = requireUser(req);
    const body = asObject(await readBody(req));
    if (body.action !== undefined && body.action !== "create") {
      throw new HttpError(400, "INVALID_ACTION", "Use { action: 'create', restaurant_id } to start a group.");
    }
    const restaurantId =
      typeof body.restaurant_id === "string"
        ? body.restaurant_id
        : typeof body.restaurantId === "string"
          ? body.restaurantId
          : "";
    sendJson(res, 201, backend.createGroup(userId, restaurantId));
    return true;
  }
  if (path === "/api/groups/join" && method === "POST") {
    const body = asObject(await readBody(req));
    const code = typeof body.code === "string" ? body.code : "";
    const name = typeof body.name === "string" ? body.name : "";
    sendJson(res, 200, backend.joinGroup(code, name, optionalUserId(req)));
    return true;
  }
  if (new RegExp(`^/api/groups/${codeRe}$`).test(path) && method === "GET") {
    const match = new RegExp(`^/api/groups/${codeRe}$`).exec(path)!;
    sendJson(res, 200, { group: backend.getGroup(match[1]) });
    return true;
  }
  if (new RegExp(`^/api/groups/${codeRe}/items$`).test(path) && method === "POST") {
    const match = new RegExp(`^/api/groups/${codeRe}/items$`).exec(path)!;
    const body = asObject(await readBody(req));
    const memberId = typeof body.memberId === "string" ? body.memberId : typeof body.member_id === "string" ? body.member_id : "";
    const dishId = typeof body.dish_id === "string" ? body.dish_id : typeof body.dishId === "string" ? body.dishId : "";
    const qty = Number(body.quantity ?? body.qty ?? 1);
    sendJson(res, 200, { group: backend.addGroupItem(match[1], memberId, dishId, qty) });
    return true;
  }
  if (new RegExp(`^/api/groups/${codeRe}/items/[A-Za-z0-9_]+$`).test(path) && method === "DELETE") {
    const match = new RegExp(`^/api/groups/${codeRe}/items/([A-Za-z0-9_]+)$`).exec(path)!;
    const memberId = url.searchParams.get("memberId") ?? "";
    sendJson(res, 200, { group: backend.removeGroupItem(match[1], match[2], memberId) });
    return true;
  }
  if (new RegExp(`^/api/groups/${codeRe}/checkout$`).test(path) && method === "POST") {
    const match = new RegExp(`^/api/groups/${codeRe}/checkout$`).exec(path)!;
    const userId = requireUser(req);
    const body = asObject(await readBody(req));
    sendJson(res, 201, backend.checkoutGroup(match[1], userId, { confirm: body.confirm === true }));
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Server-sent events: live order tracking per user
// ---------------------------------------------------------------------------

function handleEvents(req: IncomingMessage, res: ServerResponse, url: URL): void {
  const queryToken = url.searchParams.get("token");
  const record = queryToken ? tokens.resolve(`Bearer ${queryToken}`) : tokens.resolve(bearer(req));
  if (!record || !backend.getUser(record.userId)) {
    sendJson(res, 401, { error: { code: "UNAUTHENTICATED", message: "Connect with a valid bearer token or ?token= to follow order updates." } });
    return;
  }
  const userId = record.userId;
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write(`retry: 3000\nevent: connected\ndata: ${JSON.stringify({ ok: true, user_id: userId })}\n\n`);
  let set = sseClients.get(userId);
  if (!set) {
    set = new Set();
    sseClients.set(userId, set);
  }
  set.add(res);
  const heartbeat = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      // connection closed
    }
  }, 15_000);
  heartbeat.unref?.();
  const cleanup = () => {
    clearInterval(heartbeat);
    const current = sseClients.get(userId);
    if (current) {
      current.delete(res);
      if (!current.size) sseClients.delete(userId);
    }
  };
  req.on("close", cleanup);
  res.on("error", cleanup);
}

function broadcastOrderEvent(userId: string, order: Order, status: OrderStatus, at: number): void {
  const clients = sseClients.get(userId);
  if (!clients || !clients.size) return;
  const payload = `event: order_update\ndata: ${JSON.stringify({ type: "order_update", order_id: order.id, status, at })}\n\n`;
  for (const client of [...clients]) {
    try {
      client.write(payload);
    } catch {
      clients.delete(client);
    }
  }
}

function orderUpdateMessage(order: Order, status: OrderStatus, at: number): ChatMessage {
  const items = order.items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.name}`).join(", ");
  let text: string;
  let cards: ChatMessage["cards"];
  switch (status) {
    case "ACCEPTED":
      text = `${order.restaurant_name} has accepted ${order.id} and is getting started on your ${items}.`;
      break;
    case "PREPARING":
      text = `Your ${items} is on the stove now. I'll keep watch and ping you the moment it leaves the kitchen.`;
      break;
    case "OUT_FOR_DELIVERY":
      text = `On the way — your order from ${order.restaurant_name} has been picked up. Expected around ${new Date(order.deliver_by).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}.`;
      break;
    case "DELIVERED":
      text = `Delivered — order ${order.id} from ${order.restaurant_name} is at your door. Hope every bite hit the spot. Want the usual again?`;
      cards = [{ type: "quick_replies", replies: [{ label: "Order that again", action: { kind: "reorder", order_id: order.id } }] }];
      break;
    default:
      text = `${order.id}: ${status}`;
  }
  return {
    id: `upd_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    role: "assistant",
    text,
    created_at: at,
    kind: "order_update",
    order_id: order.id,
    cards,
  };
}

async function handlePatchMe(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const userId = requireUser(req);
  const body = asObject(await readBody(req));
  const user = backend.getUser(userId);
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "That token no longer maps to a user.");
  const merged = parseEvalProfile({
    diet: body.diet ?? user.diet,
    allergens: body.allergens ?? user.allergens,
    city: body.city ?? user.city,
    budget: body.budget ?? body.default_budget ?? user.budget,
    address: body.address,
  });
  const result = backend.updateProfile(userId, {
    name: typeof body.name === "string" ? body.name : undefined,
    email: body.email !== undefined ? parseEmail(body.email) : undefined,
    phone: typeof body.phone === "string" ? body.phone : undefined,
    diet: merged.diet,
    allergens: merged.allergens,
    city: merged.city,
    budget: merged.budget,
    address: merged.address,
  });
  sendJson(res, 200, { profile: backend.profile(userId), removed_from_cart: result.removedDishNames, city_changed: result.cityChanged });
}

// ---------------------------------------------------------------------------
// Commerce routes
// ---------------------------------------------------------------------------

function queryNumber(url: URL, key: string): number | undefined {
  const raw = url.searchParams.get(key);
  if (raw === null || raw === "") return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new HttpError(400, "BAD_QUERY", `${key} must be a number.`);
  return value;
}

function queryBoolean(url: URL, key: string): boolean | undefined {
  const raw = url.searchParams.get(key);
  if (raw === null || raw === "") return undefined;
  if (["true", "1", "yes"].includes(raw.toLowerCase())) return true;
  if (["false", "0", "no"].includes(raw.toLowerCase())) return false;
  throw new HttpError(400, "BAD_QUERY", `${key} must be true or false.`);
}

/** First non-empty alias of a numeric filter (e.g. max_price / price). */
function queryNumberAny(url: URL, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = queryNumber(url, key);
    if (value !== undefined) return value;
  }
  return undefined;
}

/** First non-empty alias of a boolean filter (e.g. veg / vegetarian). */
function queryBooleanAny(url: URL, keys: string[]): boolean | undefined {
  for (const key of keys) {
    const value = queryBoolean(url, key);
    if (value !== undefined) return value;
  }
  return undefined;
}

async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const method = (req.method ?? "GET").toUpperCase();
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (path === "/api/health" && method === "GET") {
    sendJson(res, 200, {
      ok: true,
      service: "twiggy-genie",
      tools: MCP_TOOL_NAMES,
      mcp_endpoint: "/mcp",
      users: Object.keys(backend.data.users).length,
      database: database ? { engine: "sqlite", counts: database.tableCounts() } : { engine: "json-file" },
      time: new Date().toISOString(),
    });
    return;
  }

  if (path === "/api/eval/token" && method === "POST") {
    await handleEvalToken(req, res);
    return;
  }
  if (path === "/api/auth/token" && method === "POST") {
    await handleAuthToken(req, res);
    return;
  }
  if (path === "/api/auth/signup" && method === "POST") {
    await handleAuthSignup(req, res);
    return;
  }
  if (path === "/api/auth/login" && method === "POST") {
    await handleAuthLogin(req, res);
    return;
  }
  if (path === "/api/context" && method === "GET") {
    await handleContext(req, res, url);
    return;
  }
  if (path === "/api/events" && method === "GET") {
    handleEvents(req, res, url);
    return;
  }
  if (await handleGroups(req, res, url, method, path)) {
    return;
  }

  const userId = requireUser(req);

  if (path === "/api/me") {
    if (method === "GET") {
      sendJson(res, 200, { profile: backend.profile(userId) });
      return;
    }
    if (method === "PATCH") {
      await handlePatchMe(req, res);
      return;
    }
  }

  // Chat transcript and agent state, persisted per user so the web app and the
  // MCP server share one conversation history (and multi-turn memory).
  if (path === "/api/chat") {
    if (method === "GET") {
      sendJson(res, 200, { messages: backend.getChat(userId) });
      return;
    }
    if (method === "POST") {
      const body = asObject(await readBody(req));
      const message = (body.message ?? body) as ChatMessage;
      if (!message || typeof message !== "object" || typeof message.text !== "string" || !message.id) {
        throw new HttpError(400, "INVALID_MESSAGE", "Send { message: { id, role, text, ... } }.");
      }
      const existing = backend.getChat(userId);
      if (!existing.some((m) => m.id === message.id)) backend.appendMessage(userId, message);
      sendJson(res, 200, { ok: true });
      return;
    }
    if (method === "DELETE") {
      backend.clearChat(userId);
      sendJson(res, 200, { ok: true, messages: [] });
      return;
    }
  }

  if (path === "/api/agent") {
    if (method === "GET") {
      sendJson(res, 200, { agent: backend.getAgent(userId) });
      return;
    }
    if (method === "PUT" || method === "POST") {
      const body = asObject(await readBody(req));
      const agent = (body.agent && typeof body.agent === "object" ? body.agent : body) as Record<string, unknown>;
      backend.saveAgent(userId, agent);
      sendJson(res, 200, { ok: true, agent: backend.getAgent(userId) });
      return;
    }
  }

  if (path === "/api/restaurants" && method === "GET") {
    const sort = url.searchParams.get("sort");
    const result = backend.searchRestaurants(userId, {
      city: (url.searchParams.get("city") as City | null) ?? undefined,
      query: url.searchParams.get("query") ?? undefined,
      cuisine: url.searchParams.get("cuisine") ?? undefined,
      veg: queryBooleanAny(url, ["veg", "vegetarian", "veg_only"]),
      nonveg: queryBooleanAny(url, ["nonveg", "non_veg", "non-vegetarian", "nonvegetarian"]),
      jain: queryBoolean(url, "jain"),
      max_price: queryNumberAny(url, ["max_price", "price", "maxPrice"]),
      min_rating: queryNumberAny(url, ["min_rating", "rating", "minRating"]),
      max_eta_minutes: queryNumberAny(url, ["max_eta_minutes", "max_eta", "eta", "maxEta"]),
      max_distance_km: queryNumberAny(url, ["max_distance_km", "max_distance", "distance", "maxDistance"]),
      open_now: queryBoolean(url, "open_now"),
      sort: sort === "rating" || sort === "eta" || sort === "price" ? sort : undefined,
      limit: queryNumber(url, "limit"),
    });
    sendJson(res, 200, result);
    return;
  }

  const menuMatch = /^\/api\/restaurants\/(R\d{3})\/menu$/.exec(path);
  if (menuMatch && method === "GET") {
    sendJson(res, 200, backend.getMenu(userId, menuMatch[1]));
    return;
  }

  const availabilityMatch = /^\/api\/restaurants\/(R\d{3})\/availability$/.exec(path);
  if (availabilityMatch && method === "GET") {
    sendJson(res, 200, backend.getRestaurantAvailability(userId, availabilityMatch[1]));
    return;
  }

  if (path === "/api/cart") {
    if (method === "GET") {
      sendJson(res, 200, backend.getCartView(userId));
      return;
    }
    if (method === "POST") {
      const body = asObject(await readBody(req));
      const dishId = typeof body.dish_id === "string" ? body.dish_id : typeof body.dishId === "string" ? body.dishId : null;
      if (!dishId) throw new HttpError(400, "INVALID_BODY", "dish_id is required.");
      const rawQty = body.quantity ?? body.qty ?? 1;
      const quantity = Number(rawQty);
      if (!Number.isInteger(quantity)) throw new HttpError(400, "INVALID_QTY", "quantity must be a whole number.");
      const mode = body.mode === "set" || body.mode === "remove" ? body.mode : "add";
      const allowReplace = body.allow_replace === true || body.allowReplace === true;
      sendJson(res, 200, backend.addToCart(userId, dishId, quantity, { mode, allow_replace: allowReplace }));
      return;
    }
    if (method === "DELETE") {
      sendJson(res, 200, backend.clearCart(userId));
      return;
    }
  }

  if (path === "/api/cart/items" && method === "POST") {
    const body = asObject(await readBody(req));
    if (typeof body.dish_id !== "string") throw new HttpError(400, "INVALID_BODY", "dish_id is required.");
    const mode = body.mode === "set" || body.mode === "remove" ? body.mode : "add";
    const quantity = body.quantity === undefined ? 1 : Number(body.quantity);
    if (!Number.isInteger(quantity)) throw new HttpError(400, "INVALID_QTY", "quantity must be a whole number.");
    const allowReplace = body.allow_replace === true;
    sendJson(res, 200, backend.addToCart(userId, body.dish_id, quantity, { mode, allow_replace: allowReplace }));
    return;
  }

  if ((path === "/api/preview" || path === "/api/orders/preview") && method === "POST") {
    sendJson(res, 200, backend.previewOrder(userId));
    return;
  }

  if (path === "/api/orders") {
    if (method === "GET") {
      backend.advanceOrders();
      sendJson(res, 200, { orders: backend.getOrders(userId) });
      return;
    }
    if (method === "POST") {
      const body = asObject(await readBody(req));
      if (typeof body.confirmation_id !== "string" || !body.confirmation_id) {
        throw new HttpError(400, "INVALID_BODY", "confirmation_id is required. Call POST /api/preview first.");
      }
      const order = backend.placeOrder(userId, body.confirmation_id);
      sendJson(res, 201, { order });
      return;
    }
  }

  const orderMatch = /^\/api\/orders\/([A-Za-z0-9-]+)$/.exec(path);
  if (orderMatch && method === "GET") {
    backend.advanceOrders();
    const order = backend.getOrder(userId, orderMatch[1]);
    if (!order) throw new HttpError(404, "ORDER_NOT_FOUND", "Order not found for this user.");
    sendJson(res, 200, { order });
    return;
  }

  const cancelMatch = /^\/api\/orders\/([A-Za-z0-9-]+)\/cancel$/.exec(path);
  if (cancelMatch && method === "POST") {
    const result = backend.cancelOrder(userId, cancelMatch[1]);
    sendJson(res, 200, { ok: true, order: result.order, refund_note: result.refund_note });
    return;
  }

  throw new HttpError(404, "NOT_FOUND", `No route for ${method} ${path}.`);
}

// ---------------------------------------------------------------------------
// MCP endpoint (Streamable HTTP, stateless, bearer-authenticated per user)
// ---------------------------------------------------------------------------

async function handleMcp(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if ((req.method ?? "GET").toUpperCase() !== "POST") {
    sendJson(
      res,
      405,
      { jsonrpc: "2.0", error: { code: -32000, message: "This Stateless MCP endpoint accepts POST requests only." }, id: null },
      { Allow: "POST" },
    );
    return;
  }
  const record = tokens.resolve(bearer(req));
  if (!record || !backend.getUser(record.userId)) {
    sendJson(
      res,
      401,
      { jsonrpc: "2.0", error: { code: -32001, message: "Missing or invalid bearer token. POST /api/eval/token to get one." }, id: null },
      { "WWW-Authenticate": 'Bearer realm="twiggy-genie"' },
    );
    return;
  }
  const body = await readBody(req);
  const mcp = buildMcpServer(backend, record.userId);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close().catch(() => undefined);
    void mcp.close().catch(() => undefined);
  });
  try {
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (error) {
    console.error("[twiggy mcp] transport error:", error instanceof Error ? error.message : error);
    if (!res.headersSent) {
      sendJson(res, 500, { jsonrpc: "2.0", error: { code: -32603, message: "Internal MCP transport error." }, id: null });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}

// ---------------------------------------------------------------------------
// Static single-file app + HTTP server
// ---------------------------------------------------------------------------

let indexHtml: string | null = null;
try {
  if (existsSync(DIST_FILE)) indexHtml = readFileSync(DIST_FILE, "utf8");
} catch {
  indexHtml = null;
}

const server = createServer((req, res) => {
  setCors(res);
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const path = url.pathname;

  // Rate limiting (skip preflight and health)
  if ((req.method ?? "GET").toUpperCase() !== "OPTIONS" && path !== "/api/health") {
    const ip = clientIp(req);
    const rl = checkRateLimit(ip, path);
    if (!rl.allowed) {
      res.writeHead(429, {
        "Content-Type": "application/json; charset=utf-8",
        "Retry-After": String(rl.retryAfter ?? 1),
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ error: { code: "RATE_LIMITED", message: "Too many requests. Try again later." } }));
      return;
    }
  }

  void (async () => {
    try {
      if (path === "/mcp") {
        await handleMcp(req, res);
        return;
      }
      if (path === "/api" || path.startsWith("/api/")) {
        await handleApi(req, res, url);
        return;
      }
      if ((req.method ?? "GET").toUpperCase() === "GET") {
        if (path === "/favicon.ico" || path === "/favicon.svg") {
          res.writeHead(204);
          res.end();
          return;
        }
        // Restaurant cover photos built into dist/food (unique per kitchen).
        const photoMatch = /^\/food\/(restaurants\/[a-z0-9-]+\.jpg)$/.exec(path);
        if (photoMatch) {
          const file = resolve(process.cwd(), "dist", "food", photoMatch[1]);
          if (existsSync(file)) {
            res.writeHead(200, {
              "Content-Type": "image/jpeg",
              "Cache-Control": "public, max-age=31536000, immutable",
            });
            res.end(readFileSync(file));
            return;
          }
          sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Photo not found." } });
          return;
        }
        if (indexHtml) {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
          res.end(indexHtml);
          return;
        }
        sendJson(res, 200, {
          service: "twiggy-genie",
          message: "API + MCP server is running. Build the web app with `npm run build` and restart to serve it here.",
          mcp_endpoint: "/mcp",
          test_token: "POST /api/eval/token",
        });
        return;
      }
      sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Not found." } });
    } catch (error) {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      sendError(res, error);
    }
  })();
});

// Demo-speed order simulator (matches the browser simulator and the eval harness).
// Each status transition is written into the user's chat and pushed over SSE so the
// web app, an MCP client and the chat transcript all see the same live state.
const ticker = setInterval(() => {
  try {
    const changes = backend.advanceOrders(Date.now());
    for (const change of changes) {
      const order = backend.getOrders(change.userId).find((o) => o.id === change.orderId);
      if (!order) continue;
      backend.appendMessage(change.userId, orderUpdateMessage(order, change.status, change.at));
      broadcastOrderEvent(change.userId, order, change.status, change.at);
    }
  } catch (error) {
    console.error("[twiggy] order simulator error:", error instanceof Error ? error.message : error);
  }
}, 1000);
ticker.unref?.();

const tokenJanitor = setInterval(() => tokens.purgeExpired(), 10 * 60 * 1000);
tokenJanitor.unref?.();

server.listen(PORT, HOST, () => {
  console.log(`[twiggy] Genie server listening on http://${HOST}:${PORT}`);
  console.log(`[twiggy] MCP endpoint: http://${HOST}:${PORT}/mcp (Streamable HTTP, bearer token per user)`);
  console.log(`[twiggy] Test token:   POST http://${HOST}:${PORT}/api/eval/token  {"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}`);
  console.log(`[twiggy] store:        ${database ? `SQLite ${DB_FILE}` : `JSON ${IN_MEMORY ? "(memory only)" : DATA_FILE}`}`);
  console.log(`[twiggy] demo login:   demo@twiggy.in / genie123`);
  console.log(`[twiggy] web app:      ${indexHtml ? `serving ${DIST_FILE}` : "dist/index.html not built yet"}`);
  console.log(`[twiggy] tools:        ${MCP_TOOL_NAMES.join(", ")}`);
});

function shutdown() {
  clearInterval(ticker);
  clearInterval(tokenJanitor);
  for (const clients of sseClients.values()) {
    for (const client of clients) {
      try {
        client.end();
      } catch {
        // already closed
      }
    }
  }
  sseClients.clear();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// exported for tests that want to import routes without listening
export { backend, tokens, server };

// keep type-only imports referenced for documentation
void (undefined as unknown as Allergen);
void (undefined as unknown as Diet);
void CITIES;

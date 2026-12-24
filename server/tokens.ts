/**
 * Bearer-token store and password hashing for the Twiggy Genie server.
 *
 * Two kinds of bearer tokens share one namespace:
 *  - session tokens: created by /api/auth/signup and /api/auth/login
 *  - eval tokens:    created by /api/eval/token (fresh ephemeral user per call)
 *
 * Only a SHA-256 hash of each token is kept in memory, never the raw value.
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { Backend } from "../src/core/backend";
import { ALLERGENS, CITIES, normalizeAllergen, normalizeDiet } from "../src/core/catalog";
import type { Address, Allergen, City, Diet, PersistedData } from "../src/core/types";
import type { TwiggyDatabase } from "./db";

export interface TokenRecord {
  userId: string;
  kind: "session" | "eval";
  createdAt: number;
  expiresAt: number;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EVAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export class TokenStore {
  private tokens = new Map<string, TokenRecord>();
  private db: TwiggyDatabase | null;

  constructor(db: TwiggyDatabase | null = null) {
    this.db = db;
  }

  issue(userId: string, kind: TokenRecord["kind"]): { token: string; expiresAt: number } {
    const token = randomBytes(24).toString("base64url");
    const now = Date.now();
    const expiresAt = now + (kind === "eval" ? EVAL_TTL_MS : SESSION_TTL_MS);
    const hash = sha256(token);
    const record: TokenRecord = { userId, kind, createdAt: now, expiresAt };
    if (this.db) this.db.insertToken(hash, record);
    else this.tokens.set(hash, record);
    return { token, expiresAt };
  }

  /** Resolves an Authorization header value ("Bearer <token>") to a live record. */
  resolve(header: string | undefined): TokenRecord | null {
    if (!header) return null;
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (!match) return null;
    const hash = sha256(match[1].trim());
    const record = this.db ? this.db.findToken(hash) : this.tokens.get(hash);
    if (!record) return null;
    if (record.expiresAt <= Date.now()) {
      if (this.db) this.db.deleteToken(hash);
      else this.tokens.delete(hash);
      return null;
    }
    return record;
  }

  /** Test/diagnostic hook: expiry sweep. */
  purgeExpired(): number {
    if (this.db) return this.db.purgeTokens();
    const now = Date.now();
    let removed = 0;
    for (const [hash, record] of this.tokens) {
      if (record.expiresAt <= now) {
        this.tokens.delete(hash);
        removed += 1;
      }
    }
    return removed;
  }
}

// ---------------------------------------------------------------------------
// Passwords (scrypt, constant-time compare)
// ---------------------------------------------------------------------------

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return { hash, salt };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!salt || !expectedHash) return false;
  try {
    const actual = scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHash, "hex");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Persistence (JSON file, atomic rename, debounced writes)
// ---------------------------------------------------------------------------

export function loadBackend(file: string | undefined, db: TwiggyDatabase | null = null): Backend {
  if (db) {
    let data: Partial<PersistedData> | null = null;
    try {
      data = db.loadState();
    } catch (error) {
      console.error("[twiggy] failed to load SQLite state:", error instanceof Error ? error.message : error);
      data = null;
    }
    let timer: NodeJS.Timeout | null = null;
    let pending: PersistedData | null = null;
    const persist = (next: PersistedData) => {
      pending = next;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        try {
          if (pending) db.saveState(pending);
        } catch (error) {
          console.error("[twiggy] failed to persist SQLite state:", error instanceof Error ? error.message : error);
        }
      }, 40);
      timer.unref?.();
    };
    return new Backend(data, persist);
  }
  let data: Partial<PersistedData> | null = null;
  if (file && existsSync(file)) {
    try {
      data = JSON.parse(readFileSync(file, "utf8")) as Partial<PersistedData>;
    } catch {
      data = null;
    }
  }
  let timer: NodeJS.Timeout | null = null;
  const persist = (next: PersistedData) => {
    if (!file) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        mkdirSync(dirname(file), { recursive: true });
        const temp = `${file}.${process.pid}.tmp`;
        writeFileSync(temp, JSON.stringify(next));
        renameSync(temp, file);
      } catch (error) {
        console.error("[twiggy] failed to persist data:", error instanceof Error ? error.message : error);
      }
    }, 120);
    timer.unref?.();
  };
  return new Backend(data, persist);
}

// ---------------------------------------------------------------------------
// Request validation helpers (no external validator needed for the HTTP API)
// ---------------------------------------------------------------------------

export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "BAD_REQUEST", "Send a JSON object in the request body.");
  }
  return value as Record<string, unknown>;
}

export interface EvalProfile {
  name?: string;
  email?: string;
  diet: Diet;
  allergens: Allergen[];
  city: City;
  budget: number;
  address?: Address;
}

/**
 * The /api/eval/token body is the profile itself: { diet, allergens, city, budget }.
 * A nested { profile: {...} } shape is accepted too, for convenience.
 */
export function parseEvalProfile(input: unknown): EvalProfile {
  const body = asObject(input);
  const source = body.profile && typeof body.profile === "object" && !Array.isArray(body.profile)
    ? (body.profile as Record<string, unknown>)
    : body;

  let diet: Diet = "nonveg";
  if (source.diet !== undefined && source.diet !== null) {
    const normalised = normalizeDiet(source.diet);
    if (!normalised) {
      throw new HttpError(400, "INVALID_DIET", "diet must be one of: veg, jain, eggetarian, nonveg (aliases such as vegetarian are accepted).");
    }
    diet = normalised;
  }

  const allergens: Allergen[] = [];
  if (source.allergens !== undefined) {
    if (!Array.isArray(source.allergens)) {
      throw new HttpError(400, "INVALID_ALLERGENS", "allergens must be an array of strings.");
    }
    for (const raw of source.allergens) {
      if (typeof raw !== "string") throw new HttpError(400, "INVALID_ALLERGENS", "Each allergen must be a string.");
      const lean = raw.toLowerCase().trim().replace(/-/g, "_").replace(/\s+/g, "_");
      const normalised = ["nuts", "nut", "treenut"].includes(lean) ? "tree_nut" : normalizeAllergen(raw);
      if (!normalised) {
        throw new HttpError(400, "INVALID_ALLERGENS", `Unknown allergen "${raw}". Known: ${ALLERGENS.join(", ")}.`);
      }
      if (!allergens.includes(normalised)) allergens.push(normalised);
    }
  }

  let city: City = "Bengaluru";
  if (source.city !== undefined && source.city !== null && source.city !== "") {
    if (typeof source.city !== "string" || !CITIES.includes(source.city as City)) {
      throw new HttpError(400, "INVALID_CITY", `city must be one of: ${CITIES.join(", ")}.`);
    }
    city = source.city as City;
  }

  let budget = 500;
  const budgetInput = source.budget ?? source.default_budget;
  if (budgetInput !== undefined && budgetInput !== null) {
    const numeric = typeof budgetInput === "string" ? Number(budgetInput) : budgetInput;
    if (typeof numeric !== "number" || !Number.isFinite(numeric) || numeric < 50 || numeric > 100000) {
      throw new HttpError(400, "INVALID_BUDGET", "budget must be a number between 50 and 100000 (rupees).");
    }
    budget = Math.round(numeric);
  }

  let address: Address | undefined;
  if (source.address && typeof source.address === "object" && !Array.isArray(source.address)) {
    const a = source.address as Record<string, unknown>;
    if (typeof a.lat === "number" && typeof a.lng === "number" && typeof a.line === "string") {
      address = {
        label: typeof a.label === "string" ? a.label : "Pinned location",
        line: a.line,
        lat: a.lat,
        lng: a.lng,
      };
    }
  }

  const profile: EvalProfile = { diet, allergens, city, budget, address };
  if (typeof source.name === "string" && source.name.trim()) profile.name = source.name.trim();
  if (typeof source.email === "string" && source.email.trim()) profile.email = source.email.trim();
  return profile;
}

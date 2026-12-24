/**
 * SQLite persistence for the Twiggy server using Node's built-in `node:sqlite`
 * (Node 22.5+, recommended 22.13+). No native module or external database is needed.
 *
 * Tables
 *  - restaurants, dishes : the supplied 120-restaurant / 3,000-dish dataset, seeded on boot
 *  - users               : accounts (scrypt password hash + salt), one row per user
 *  - api_tokens          : SHA-256 hashes of bearer tokens (session + eval), per-user scoped
 *  - state_items         : carts, orders, chats, agents, confirmations and group carts (JSON)
 *
 * If `node:sqlite` is not available (for example on Node 20) `createDatabase` returns
 * null and the server falls back to the JSON file store in tokens.ts.
 */
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  AgentState,
  Cart,
  ChatMessage,
  Confirmation,
  Dish,
  GroupCart,
  Order,
  PersistedData,
  Restaurant,
  UserRecord,
} from "../src/core/types";

type SqliteDb = {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: unknown[]): unknown;
    get(...params: unknown[]): Record<string, unknown> | undefined;
    all(...params: unknown[]): Array<Record<string, unknown>>;
  };
};

let DatabaseSyncCtor: (new (file: string) => SqliteDb) | null | undefined;

function loadSqlite(): (new (file: string) => SqliteDb) | null {
  if (DatabaseSyncCtor !== undefined) return DatabaseSyncCtor;
  try {
    const require = createRequire(import.meta.url);
    const mod = require("node:sqlite") as { DatabaseSync?: new (file: string) => SqliteDb };
    DatabaseSyncCtor = mod.DatabaseSync ?? null;
  } catch {
    DatabaseSyncCtor = null;
  }
  return DatabaseSyncCtor;
}

export interface StoredToken {
  userId: string;
  kind: "session" | "eval";
  createdAt: number;
  expiresAt: number;
}

export class TwiggyDatabase {
  readonly file: string;
  private db: SqliteDb;

  constructor(file: string) {
    this.file = file;
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    const Ctor = loadSqlite();
    if (!Ctor) throw new Error("node:sqlite is not available in this Node version.");
    this.db = new Ctor(file);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS restaurants (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        city TEXT NOT NULL,
        cuisine TEXT NOT NULL,
        description TEXT NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        rating REAL NOT NULL,
        open_hours TEXT NOT NULL,
        is_open INTEGER NOT NULL,
        price_band INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS dishes (
        id TEXT PRIMARY KEY,
        restaurant_id TEXT NOT NULL,
        name TEXT NOT NULL,
        veg_type TEXT NOT NULL,
        jain_friendly INTEGER NOT NULL,
        spice_level INTEGER NOT NULL,
        allergens TEXT NOT NULL,
        price INTEGER NOT NULL,
        prep_minutes INTEGER NOT NULL,
        rating REAL NOT NULL
      );
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        phone TEXT,
        diet TEXT NOT NULL,
        allergens TEXT NOT NULL,
        city TEXT NOT NULL,
        address TEXT NOT NULL,
        budget INTEGER NOT NULL,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS api_tokens (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS state_items (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (kind, id)
      );
    `);
  }

  /** Seed the supplied dataset into SQLite. Idempotent: re-seeds only when counts differ. */
  seedDataset(restaurants: Restaurant[], dishes: Dish[]): { restaurants: number; dishes: number } {
    const seed = this.db
      .prepare("SELECT data FROM state_items WHERE kind = 'meta' AND id = 'dataset_seed'")
      .get();
    const currentRestaurants = Number(
      (this.db.prepare("SELECT COUNT(*) AS n FROM restaurants").get() as { n?: number })?.n ?? 0,
    );
    const currentDishes = Number(
      (this.db.prepare("SELECT COUNT(*) AS n FROM dishes").get() as { n?: number })?.n ?? 0,
    );
    if (seed && currentRestaurants === restaurants.length && currentDishes === dishes.length) {
      return { restaurants: currentRestaurants, dishes: currentDishes };
    }
    this.db.exec("BEGIN");
    try {
      this.db.exec("DELETE FROM restaurants; DELETE FROM dishes;");
      const insertRestaurant = this.db.prepare(
        `INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const r of restaurants) {
        insertRestaurant.run(
          r.id,
          r.name,
          r.city,
          r.cuisine,
          r.description,
          r.lat,
          r.lng,
          r.rating,
          r.open_hours,
          r.is_open ? 1 : 0,
          r.price_band,
        );
      }
      const insertDish = this.db.prepare(
        `INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const d of dishes) {
        insertDish.run(
          d.id,
          d.restaurant_id,
          d.name,
          d.veg_type,
          d.jain_friendly ? 1 : 0,
          d.spice_level,
          JSON.stringify(d.allergens),
          d.price,
          d.prep_minutes,
          d.rating,
        );
      }
      this.db
        .prepare("INSERT OR REPLACE INTO state_items (kind, id, data) VALUES ('meta', 'dataset_seed', ?)")
        .run(JSON.stringify({ at: Date.now(), restaurants: restaurants.length, dishes: dishes.length }));
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return { restaurants: restaurants.length, dishes: dishes.length };
  }

  // ------------------------------ state -----------------------------------

  loadState(): Partial<PersistedData> {
    const data: Partial<PersistedData> = {
      users: {},
      carts: {},
      orders: {},
      chats: {},
      agents: {},
      confirmations: {},
      groups: {},
    };
    for (const row of this.db.prepare("SELECT * FROM users").all()) {
      const allergens = safeJson<unknown[]>(String(row.allergens), []);
      const address = safeJson<Record<string, unknown>>(String(row.address), {});
      const user: UserRecord = {
        id: String(row.id),
        name: String(row.name),
        email: String(row.email),
        phone: row.phone ? String(row.phone) : undefined,
        diet: String(row.diet) as UserRecord["diet"],
        allergens: allergens as UserRecord["allergens"],
        city: String(row.city) as UserRecord["city"],
        address: address as unknown as UserRecord["address"],
        budget: Number(row.budget),
        passwordHash: String(row.password_hash),
        passwordSalt: String(row.password_salt),
        createdAt: Number(row.created_at),
        updatedAt: Number(row.updated_at),
      };
      data.users![user.id] = user;
    }
    for (const row of this.db.prepare("SELECT kind, id, data FROM state_items WHERE kind != 'meta'").all()) {
      const kind = String(row.kind);
      const id = String(row.id);
      const value = safeJson<unknown>(String(row.data), null);
      if (value === null) continue;
      if (kind === "cart") data.carts![id] = value as Cart;
      else if (kind === "orders") data.orders![id] = value as Order[];
      else if (kind === "chat") data.chats![id] = value as ChatMessage[];
      else if (kind === "agent") data.agents![id] = value as AgentState;
      else if (kind === "confirmation") data.confirmations![id] = value as Confirmation;
      else if (kind === "group") data.groups![id] = value as GroupCart;
    }
    return data;
  }

  saveState(data: PersistedData): void {
    this.db.exec("BEGIN");
    try {
      this.db.exec("DELETE FROM users;");
      this.db.exec("DELETE FROM state_items WHERE kind != 'meta';");
      const insertUser = this.db.prepare(
        `INSERT INTO users (id, name, email, phone, diet, allergens, city, address, budget, password_hash, password_salt, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const user of Object.values(data.users)) {
        insertUser.run(
          user.id,
          user.name,
          user.email,
          user.phone ?? null,
          user.diet,
          JSON.stringify(user.allergens),
          user.city,
          JSON.stringify(user.address),
          user.budget,
          user.passwordHash,
          user.passwordSalt,
          user.createdAt,
          user.updatedAt,
        );
      }
      const insertState = this.db.prepare("INSERT INTO state_items (kind, id, data) VALUES (?, ?, ?)");
      for (const [id, cart] of Object.entries(data.carts)) insertState.run("cart", id, JSON.stringify(cart));
      for (const [id, orders] of Object.entries(data.orders)) insertState.run("orders", id, JSON.stringify(orders));
      for (const [id, chat] of Object.entries(data.chats)) insertState.run("chat", id, JSON.stringify(chat));
      for (const [id, agent] of Object.entries(data.agents)) insertState.run("agent", id, JSON.stringify(agent));
      for (const [id, confirmation] of Object.entries(data.confirmations)) {
        insertState.run("confirmation", id, JSON.stringify(confirmation));
      }
      for (const [id, group] of Object.entries(data.groups ?? {})) insertState.run("group", id, JSON.stringify(group));
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  // ------------------------------ tokens ----------------------------------

  insertToken(tokenHash: string, record: StoredToken): void {
    this.db
      .prepare(
        "INSERT OR REPLACE INTO api_tokens (token_hash, user_id, kind, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(tokenHash, record.userId, record.kind, record.createdAt, record.expiresAt);
  }

  findToken(tokenHash: string): StoredToken | null {
    const row = this.db
      .prepare("SELECT user_id, kind, created_at, expires_at FROM api_tokens WHERE token_hash = ?")
      .get(tokenHash);
    if (!row) return null;
    if (Number(row.expires_at) <= Date.now()) {
      this.deleteToken(tokenHash);
      return null;
    }
    return {
      userId: String(row.user_id),
      kind: String(row.kind) as StoredToken["kind"],
      createdAt: Number(row.created_at),
      expiresAt: Number(row.expires_at),
    };
  }

  deleteToken(tokenHash: string): void {
    this.db.prepare("DELETE FROM api_tokens WHERE token_hash = ?").run(tokenHash);
  }

  purgeTokens(now = Date.now()): number {
    const before = Number(
      (this.db.prepare("SELECT COUNT(*) AS n FROM api_tokens WHERE expires_at <= ?").get(now) as { n?: number })?.n ?? 0,
    );
    this.db.prepare("DELETE FROM api_tokens WHERE expires_at <= ?").run(now);
    return before;
  }

  tableCounts(): { restaurants: number; dishes: number; users: number; tokens: number } {
    const count = (table: string) =>
      Number((this.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n?: number })?.n ?? 0);
    return {
      restaurants: count("restaurants"),
      dishes: count("dishes"),
      users: count("users"),
      tokens: count("api_tokens"),
    };
  }
}

function safeJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Opens the SQLite store. `file` may be ":memory:". Returns null when node:sqlite is
 * unavailable so callers can fall back to the JSON file store.
 */
export function createDatabase(file: string): TwiggyDatabase | null {
  try {
    return new TwiggyDatabase(file);
  } catch (error) {
    console.warn(
      `[twiggy] SQLite unavailable (${error instanceof Error ? error.message : String(error)}); using JSON file store.`,
    );
    return null;
  }
}

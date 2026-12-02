import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import * as schema from "./schema";
import { openJournalDatabase } from "./bootstrap";

export const dataDir = (): string => process.env.JOURNAL_DATA_DIR ?? join(process.cwd(), "data");

const createDb = (userId: string) => {
  const userKey = createHash("sha256").update(userId).digest("hex");
  // Keep the legacy single-user database intact for local password sessions.
  const dir = userId === "local" ? dataDir() : join(dataDir(), "users", userKey);
  mkdirSync(dir, { recursive: true });
  return drizzle(openJournalDatabase(join(dir, "journal.db")), { schema });
};

type JournalDb = ReturnType<typeof createDb>;
const globalForDb = globalThis as unknown as {
  __journalDbs?: Map<string, JournalDb>;
  __journalUserStorage?: AsyncLocalStorage<string>;
};
const databases =
  globalForDb.__journalDbs ?? (globalForDb.__journalDbs = new Map<string, JournalDb>());
const userStorage =
  globalForDb.__journalUserStorage ??
  (globalForDb.__journalUserStorage = new AsyncLocalStorage<string>());

const databaseFor = (userId: string): JournalDb => {
  const normalized = userId.trim() || "local";
  let database = databases.get(normalized);
  if (!database) {
    database = createDb(normalized);
    databases.set(normalized, database);
  }
  return database;
};

/** Run a request inside the authenticated user's isolated journal database. */
export const withJournalUser = <T>(userId: string, callback: () => T): T =>
  userStorage.run(userId, callback);

/** Resolve db calls against the current request's per-user SQLite database. */
export const db: JournalDb = new Proxy({} as JournalDb, {
  get(_target, property) {
    const scopedDb = databaseFor(userStorage.getStore() ?? "local");
    const value = Reflect.get(scopedDb, property, scopedDb);
    return typeof value === "function" ? value.bind(scopedDb) : value;
  },
});

export * from "./schema";

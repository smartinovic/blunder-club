import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

type DB = ReturnType<typeof drizzle<typeof schema>>;

let _db: DB | null = null;

function getDb(): DB {
  if (!_db) {
    const url =
      process.env.DATABASE_URL ??
      process.env.POSTGRES_URL ??
      process.env.NEON_DATABASE_URL;
    if (!url) {
      throw new Error("No database URL configured (DATABASE_URL / POSTGRES_URL)");
    }
    // Serverless-friendly: one connection per instance, no prepared statements
    // (required for transaction-mode pooling).
    const client = postgres(url, { max: 1, prepare: false });
    _db = drizzle(client, { schema });
  }
  return _db;
}

// Lazy proxy so importing this module never requires env vars (e.g. at build).
// Methods are bound to the real drizzle instance — returning them unbound
// works only by accident of drizzle internals and could break on upgrade.
export const db: DB = new Proxy({} as DB, {
  get(_, prop) {
    const real = getDb();
    const value = real[prop as keyof DB];
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(real) : value;
  },
});

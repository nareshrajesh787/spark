import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { logSafely } from "../auth/log";
import * as schema from "./schema";

/** Any Postgres-backed Drizzle database: Neon in the app, PGlite in tests. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

let db: Db | undefined;

/**
 * The app database. `DATABASE_URL` is read on first call, so builds and tests
 * that never touch the database don't need it.
 *
 * Uses Neon's WebSocket pool (Node's built-in `WebSocket`), so
 * `db.transaction` works here as it does against PGlite.
 */
export function getDb(): Db {
  if (!db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    const pool = new Pool({ connectionString: url });
    // An unhandled "error" from a dropped idle connection would end the process.
    pool.on("error", (error: Error) =>
      logSafely("error", "Database pool", error),
    );
    db = drizzle(pool, { schema });
  }
  return db;
}

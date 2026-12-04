// Stands in for `src/db/client.ts` in the end-to-end harness: PGlite on disk.
import "../guard";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

// On `globalThis`: only one PGlite may hold the folder, across module reloads.
const shared = globalThis as unknown as { harnessDb?: Db };

export function getDb(): Db {
  const folder = process.env.HARNESS_DB;
  if (!folder) throw new Error("HARNESS_DB is not set");
  shared.harnessDb ??= drizzle(new PGlite(folder), { schema });
  return shared.harnessDb;
}

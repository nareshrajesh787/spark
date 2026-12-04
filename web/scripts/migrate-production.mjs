// Runs before `next build`. A production build on Vercel applies the migrations
// in `drizzle/` to the production database; every other build does nothing.
// A failure stops the build, so the old deployment stays up. Drizzle applies
// the pending migrations in one transaction and skips those already applied.
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

// Waiting for a lock holds up every query that arrives behind the migration, so
// give up and fail the build instead. A pooled connection may not keep this.
const LOCK_TIMEOUT = "set lock_timeout = '5s'";

/** The Neon database at `url`, with the driver the app uses. */
export async function openNeon(url) {
  const { Pool } = await import("@neondatabase/serverless");
  const { drizzle } = await import("drizzle-orm/neon-serverless");
  const { migrate } = await import("drizzle-orm/neon-serverless/migrator");
  const pool = new Pool({
    connectionString: url,
    // Neon may have to wake up, but a build shouldn't hang on it.
    connectionTimeoutMillis: 30_000,
    // Run on each new connection before it is used.
    verify: (client, done) => {
      client.query(LOCK_TIMEOUT).then(() => done(), done);
    },
  });
  // The failing query reports the problem. Unhandled, this would print it raw.
  pool.on("error", () => {});
  return {
    migrate: (folder) => migrate(drizzle(pool), { migrationsFolder: folder }),
    close: () => pool.end(),
  };
}

/**
 * What can safely be said about a failure. Build logs must not show a
 * connection string, and driver errors may quote one, so only the database
 * server's own message is repeated. Other errors are named, not quoted.
 */
function describeFailure(error, url) {
  // Drizzle wraps the server's error in one that quotes the query.
  const server = [error?.cause, error].find((e) => e?.severity);
  if (server) {
    const message = String(server.message)
      .replaceAll(url, "[connection string]")
      .replace(/postgres(ql)?:\/\/\S+/gi, "[connection string]");
    return `${server.code} ${message}`;
  }
  let name = "unknown error";
  if (error instanceof Error) {
    const code = error.cause?.code ?? error.code;
    name = typeof code === "string" ? `${error.name} ${code}` : error.name;
  }
  return `${name}; check that the database is reachable and the connection string is valid.`;
}

export async function migrateProduction({
  env,
  open = openNeon,
  log = console.log,
}) {
  if (env.VERCEL_ENV !== "production") {
    log("Production migration: skipped, this is not a production build.");
    return "skipped";
  }
  // Migrations want a direct connection, not the pooler.
  const url = env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "Production migration failed: set DATABASE_URL_UNPOOLED or DATABASE_URL " +
        "for the production environment.",
    );
  }
  let connection;
  try {
    connection = await open(url);
    await connection.migrate(migrationsFolder);
  } catch (error) {
    // No `cause`: Node would print it, whatever it quotes.
    throw new Error(
      `Production migration failed: ${describeFailure(error, url)}`,
    );
  } finally {
    // A failure to hang up changes nothing about the migration.
    await connection?.close().catch(() => {});
  }
  log("Production migration: the database is up to date.");
  return "migrated";
}

// Node names a module by its real path, but `argv` keeps any symbolic link.
const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  try {
    await migrateProduction({ env: process.env });
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

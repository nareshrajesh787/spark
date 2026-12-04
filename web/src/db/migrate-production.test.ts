// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import { migrate as neonMigrate } from "drizzle-orm/neon-serverless/migrator";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  migrateProduction,
  openNeon,
} from "../../scripts/migrate-production.mjs";

vi.mock("drizzle-orm/neon-serverless/migrator", () => ({ migrate: vi.fn() }));

const web = fileURLToPath(new URL("../..", import.meta.url));
const URL_WITH_SECRET =
  "postgresql://owner:s3cretpw@db.example.test/spark?sslmode=require";

const fakeOpen = (migrateImpl: () => Promise<void> = async () => {}) => {
  const connection = {
    migrate: vi.fn(migrateImpl),
    close: vi.fn(async () => {}),
  };
  return {
    connection,
    open: vi.fn<(url: string) => Promise<typeof connection>>(
      async () => connection,
    ),
  };
};

const failure = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => undefined,
    (reason: unknown) => reason as Error,
  );
  expect(error).toBeInstanceOf(Error);
  return error!;
};

afterEach(() => {
  vi.mocked(neonMigrate).mockReset();
});

describe("migrateProduction", () => {
  it.each([undefined, "", "preview", "development"])(
    "never connects when VERCEL_ENV is %j",
    async (VERCEL_ENV) => {
      const { open } = fakeOpen();
      const result = await migrateProduction({
        env: { VERCEL_ENV, DATABASE_URL: URL_WITH_SECRET },
        open,
        log: () => {},
      });
      expect(result).toBe("skipped");
      expect(open).not.toHaveBeenCalled();
    },
  );

  it.each([
    [{ DATABASE_URL_UNPOOLED: "direct", DATABASE_URL: "pooled" }, "direct"],
    [{ DATABASE_URL: "pooled" }, "pooled"],
    [{ DATABASE_URL_UNPOOLED: "", DATABASE_URL: "pooled" }, "pooled"],
  ])("connects with the unpooled URL first: %j", async (urls, expected) => {
    const { open, connection } = fakeOpen();
    const result = await migrateProduction({
      env: { VERCEL_ENV: "production", ...urls },
      open,
      log: () => {},
    });
    expect(result).toBe("migrated");
    expect(open).toHaveBeenCalledWith(expected);
    expect(connection.migrate).toHaveBeenCalledWith(`${web}drizzle`);
    expect(connection.close).toHaveBeenCalled();
  });

  it("fails in production when no database is configured", async () => {
    const { open } = fakeOpen();
    const error = await failure(
      migrateProduction({ env: { VERCEL_ENV: "production" }, open }),
    );
    expect(error.message).toMatch(/DATABASE_URL_UNPOOLED.*DATABASE_URL/);
    expect(open).not.toHaveBeenCalled();
  });

  it("applies every migration to an empty database, and can run again", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    const open = async () => ({
      migrate: (migrationsFolder: string) => migrate(db, { migrationsFolder }),
      close: async () => {},
    });
    const env = { VERCEL_ENV: "production", DATABASE_URL: "pglite" };

    await migrateProduction({ env, open, log: () => {} });
    await migrateProduction({ env, open, log: () => {} });

    const { entries } = JSON.parse(
      readFileSync(`${web}drizzle/meta/_journal.json`, "utf8"),
    ) as { entries: unknown[] };
    const applied = await db.execute(
      sql`select count(*)::int as n from drizzle.__drizzle_migrations`,
    );
    expect(applied.rows).toEqual([{ n: entries.length }]);
    await client.close();
  });

  it("reports the database's own complaint, without the failed query's wrapper", async () => {
    const server = Object.assign(new Error('relation "talks" already exists'), {
      severity: "ERROR",
      code: "42P07",
    });
    const { open, connection } = fakeOpen(async () => {
      throw new Error(`Failed query: CREATE TABLE ${URL_WITH_SECRET}`, {
        cause: server,
      });
    });
    const error = await failure(
      migrateProduction({
        env: { VERCEL_ENV: "production", DATABASE_URL: URL_WITH_SECRET },
        open,
      }),
    );
    expect(error.message).toContain("Production migration failed");
    expect(error.message).toContain('42P07 relation "talks" already exists');
    expect(error.message).not.toContain("s3cretpw");
    expect(error.cause).toBeUndefined();
    expect(connection.close).toHaveBeenCalled();
  });

  it("strips connection strings from the database's complaint", async () => {
    const { open } = fakeOpen(async () => {
      throw Object.assign(new Error(`bad option in ${URL_WITH_SECRET}`), {
        severity: "FATAL",
        code: "22023",
      });
    });
    const error = await failure(
      migrateProduction({
        env: { VERCEL_ENV: "production", DATABASE_URL: URL_WITH_SECRET },
        open,
      }),
    );
    expect(error.message).toContain("bad option in [connection string]");
    expect(error.message).not.toContain("s3cretpw");
  });

  it.each([
    [
      Object.assign(new TypeError(`Invalid URL: ${URL_WITH_SECRET}`), {
        code: "ERR_INVALID_URL",
        input: URL_WITH_SECRET,
      }),
      "TypeError ERR_INVALID_URL",
    ],
    [`socket closed ${URL_WITH_SECRET}`, "unknown error"],
  ])(
    "names other failures without repeating their text",
    async (thrown, named) => {
      const open = async () => {
        throw thrown;
      };
      const error = await failure(
        migrateProduction({
          env: { VERCEL_ENV: "production", DATABASE_URL: URL_WITH_SECRET },
          open,
        }),
      );
      expect(error.message).toContain(named);
      expect(error.message).toContain("check that the database is reachable");
      expect(error.message).not.toContain("s3cretpw");
      expect(error.message).not.toContain("db.example.test");
    },
  );

  it("keeps the migration's failure when closing fails too", async () => {
    const { open, connection } = fakeOpen(async () => {
      throw new RangeError("first");
    });
    connection.close.mockRejectedValue(new Error(URL_WITH_SECRET));
    const error = await failure(
      migrateProduction({
        env: { VERCEL_ENV: "production", DATABASE_URL: URL_WITH_SECRET },
        open,
      }),
    );
    expect(error.message).toContain("RangeError");
    expect(error.message).not.toContain("s3cretpw");
  });
});

describe("openNeon", () => {
  it("migrates through a Neon pool for the given URL, and ends it", async () => {
    const end = vi.spyOn(Pool.prototype, "end");
    const connection = await openNeon(URL_WITH_SECRET);
    await connection.migrate("folder");
    await connection.close();

    const [db, config] = vi.mocked(neonMigrate).mock.calls[0]!;
    const { $client } = db as unknown as { $client: Pool };
    expect($client).toBeInstanceOf(Pool);
    expect($client.options.connectionString).toBe(URL_WITH_SECRET);
    expect(config).toEqual({ migrationsFolder: "folder" });
    expect(end).toHaveBeenCalled();
    end.mockRestore();
  });
});

describe("the migrating connection", () => {
  type Verify = (
    client: { query: (text: string) => Promise<unknown> },
    done: (error?: unknown) => void,
  ) => void;

  /** What the pool does to each connection before handing it out. */
  async function prepare(query: (text: string) => Promise<unknown>) {
    const connection = await openNeon(URL_WITH_SECRET);
    await connection.migrate("folder");
    const [db] = vi.mocked(neonMigrate).mock.calls[0]!;
    const { verify } = (db as unknown as { $client: Pool }).$client
      .options as unknown as { verify: Verify };
    try {
      await new Promise<void>((resolve, reject) =>
        verify({ query }, (error) => (error ? reject(error) : resolve())),
      );
    } finally {
      await connection.close();
    }
  }

  // A migration queued behind a lock holds up every query queued behind it.
  it("gives up on a lock after a few seconds", async () => {
    const postgres = new PGlite();

    await prepare((text) => postgres.query(text));

    expect((await postgres.query("show lock_timeout")).rows).toEqual([
      { lock_timeout: "5s" },
    ]);
    await postgres.close();
  });

  it("is not used if the limit can't be set", async () => {
    await expect(
      prepare(async () => {
        throw new Error("refused");
      }),
    ).rejects.toThrow("refused");
  });
});

describe("the build", () => {
  // Only these variables, so nothing from the shell can point it at a database.
  const run = (
    env: Record<string, string>,
    script = "scripts/migrate-production.mjs",
  ) =>
    spawnSync(process.execPath, [script], {
      cwd: web,
      env: {
        PATH: process.env.PATH ?? "",
        ...env,
      } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 60_000,
    });

  it("migrates before next build", () => {
    const { scripts } = JSON.parse(
      readFileSync(`${web}package.json`, "utf8"),
    ) as { scripts: Record<string, string> };
    expect(scripts.build).toBe(
      "node scripts/migrate-production.mjs && next build",
    );
  });

  it("goes on outside production", () => {
    const result = run({
      VERCEL_ENV: "preview",
      DATABASE_URL: URL_WITH_SECRET,
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("skipped");
  });

  // Skipping the step silently would deploy code ahead of its tables.
  it("runs when reached through a symbolic link", () => {
    const dir = mkdtempSync(`${tmpdir()}/spark-migrate-`);
    try {
      symlinkSync(web, `${dir}/web`);
      const result = run(
        { VERCEL_ENV: "production" },
        `${dir}/web/scripts/migrate-production.mjs`,
      );
      expect(result.status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("stops in production without a database", () => {
    const result = run({ VERCEL_ENV: "production" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DATABASE_URL_UNPOOLED");
  });

  it("stops without printing the URL when the database can't be reached", () => {
    // Nothing listens here.
    const result = run({
      VERCEL_ENV: "production",
      DATABASE_URL: "postgresql://owner:s3cretpw@127.0.0.1:1/spark",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Production migration failed");
    expect(result.stdout + result.stderr).not.toMatch(/s3cretpw|postgresql:/);
  });
});

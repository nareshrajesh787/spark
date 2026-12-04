import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  // Only `migrate` and `studio` connect; `generate` works without a URL.
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});

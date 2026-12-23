// `pnpm funnel`: prints how far accounts get, from the database at
// `DATABASE_URL`. Reads only. Deleted takes and accounts are not counted.
import { getDb } from "../src/db/client";
import { funnelCounts } from "../src/funnel/counts";

const LABELS = {
  accounts: "Accounts",
  firstTalk: "Made a first talk",
  firstTake: "Recorded a first take",
  firstReport: "Got a first report",
  secondTake: "Recorded a second take",
  ratedHelpful: "Fixes rated helpful",
  ratedNotRight: "Fixes rated not right",
};

if (!process.env.DATABASE_URL) {
  console.error("Set DATABASE_URL to the database to count.");
  process.exit(1);
}

try {
  const counts = await funnelCounts(getDb());
  for (const [key, label] of Object.entries(LABELS)) {
    console.log(`${label.padEnd(26)}${counts[key as keyof typeof LABELS]}`);
  }
  // The pool would keep the process open.
  process.exit(0);
} catch (error) {
  // The name only: a driver error can quote the connection string.
  console.error(
    `Counting failed: ${error instanceof Error ? error.name : "unknown error"}`,
  );
  process.exit(1);
}

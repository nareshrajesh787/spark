// How far accounts get, counted from the database. Relative imports only, so
// the script can load it. Nothing about anyone: numbers only.
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { analyses, fixRatings, takes, talks, user } from "../db/schema";

export async function funnelCounts(db: Db) {
  const count = async (query: SQL) => {
    const result = (await db.execute(query)) as unknown as {
      rows: { n: number | string }[];
    };
    return Number(result.rows[0]!.n);
  };
  const rated = (rating: string) =>
    count(
      sql`select count(*) as n from ${fixRatings} where ${fixRatings.rating} = ${rating}`,
    );
  return {
    accounts: await count(sql`select count(*) as n from ${user}`),
    firstTalk: await count(
      sql`select count(distinct ${talks.userId}) as n from ${talks}`,
    ),
    firstTake: await count(
      sql`select count(distinct ${takes.userId}) as n from ${takes} where ${takes.kind} <> 'opening'`,
    ),
    firstReport: await count(
      sql`select count(distinct ${analyses.userId}) as n from ${analyses} inner join ${takes} on ${takes.id} = ${analyses.takeId} where ${analyses.status} = 'done' and ${takes.kind} <> 'opening'`,
    ),
    secondTake: await count(
      sql`select count(*) as n from (select 1 from ${takes} where ${takes.kind} <> 'opening' group by ${takes.userId} having count(*) > 1) as twice`,
    ),
    ratedHelpful: await rated("helpful"),
    ratedNotRight: await rated("not-right"),
  };
}

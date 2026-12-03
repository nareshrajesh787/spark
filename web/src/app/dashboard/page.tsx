import type { Metadata } from "next";
import { requireUser } from "@/auth/session";
import { getDb } from "@/db/client";
import { listTalks } from "@/talks/repo";
import { TalkList } from "@/talks/TalkList";

export const metadata: Metadata = { title: "Dashboard · Spark" };

export default async function DashboardPage() {
  const user = await requireUser();
  const talks = await listTalks(getDb(), user.id);

  return (
    <main className="flex flex-col">
      <TalkList talks={talks} />
    </main>
  );
}

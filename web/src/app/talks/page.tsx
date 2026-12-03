import type { Metadata } from "next";
import { requireUser } from "@/auth/session";
import { loadDashboard } from "@/dashboard/repo";
import { TalksTable } from "@/dashboard/TalksTable";
import { getDb } from "@/db/client";
import { TalkList } from "@/talks/TalkList";

export const metadata: Metadata = { title: "Your talks · Spark" };

export default async function TalksPage() {
  const user = await requireUser();
  const { talks } = await loadDashboard(getDb(), user.id);

  return (
    <main className="flex flex-col">
      <div className="lg:hidden">
        <TalkList talks={talks} />
      </div>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-8 py-6 max-lg:hidden">
        <h1 className="text-3xl">Your talks</h1>
        {talks.length === 0 ? (
          <TalksTable talks={talks} />
        ) : (
          <div className="rounded-lg bg-surf p-5">
            <TalksTable talks={talks} />
          </div>
        )}
      </div>
    </main>
  );
}

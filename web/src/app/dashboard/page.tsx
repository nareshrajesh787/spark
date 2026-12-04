import type { Metadata } from "next";
import { requireUser } from "@/auth/session";
import { Dashboard } from "@/dashboard/Dashboard";
import { loadDashboard } from "@/dashboard/repo";
import { getDb } from "@/db/client";
import { TalkList } from "@/talks/TalkList";

export const metadata: Metadata = { title: "Dashboard · Spark" };

export default async function DashboardPage() {
  const user = await requireUser();
  const { talks, recent, week } = await loadDashboard(getDb(), user.id);

  // Both layouts are sent; the window's width shows one.
  return (
    <main className="flex flex-col">
      <div className="lg:hidden">
        <TalkList talks={talks} />
      </div>
      <div className="mx-auto w-full max-w-6xl px-8 py-6 max-lg:hidden">
        <Dashboard talks={talks} recent={recent} week={week} />
      </div>
    </main>
  );
}

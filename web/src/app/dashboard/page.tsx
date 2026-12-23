import type { Metadata } from "next";
import { analysisEnabled } from "@/analysis/enabled";
import { requireUser } from "@/auth/session";
import { Dashboard } from "@/dashboard/Dashboard";
import { loadDashboard } from "@/dashboard/repo";
import { getDb } from "@/db/client";
import { PracticeCard } from "@/practice/PracticeCard";
import { loadHabit } from "@/practice/repo";
import { computeProfile } from "@/profile/profile";
import { ProfileCard } from "@/profile/ProfileView";
import { loadPoints } from "@/profile/repo";
import { TalkList } from "@/talks/TalkList";

export const metadata: Metadata = { title: "Dashboard · Spark" };

export default async function DashboardPage() {
  const user = await requireUser();
  const db = getDb();
  const [{ talks, recent, week }, points, records] = await Promise.all([
    loadDashboard(db, user.id),
    loadPoints(db, user.id),
    loadHabit(db, user.id),
  ]);
  const profile = computeProfile(points);
  // One element for each layout: a shared one would repeat its markup's ids.
  const card = () => (
    <ProfileCard
      profile={profile}
      analysisEnabled={analysisEnabled(process.env)}
    />
  );

  // Both layouts are sent; the window's width shows one.
  return (
    <main className="flex flex-col">
      <div className="lg:hidden">
        <TalkList
          talks={talks}
          lead={<PracticeCard points={points} records={records} />}
        >
          {card()}
        </TalkList>
      </div>
      <div className="mx-auto w-full max-w-6xl px-8 py-6 max-lg:hidden">
        <Dashboard talks={talks} recent={recent} week={week}>
          <div className="grid items-start gap-4 xl:grid-cols-[22rem_minmax(0,1fr)]">
            <PracticeCard points={points} records={records} />
            {card()}
          </div>
        </Dashboard>
      </div>
    </main>
  );
}

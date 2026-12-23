import type { Metadata } from "next";
import { analysisEnabled } from "@/analysis/enabled";
import { requireUser } from "@/auth/session";
import { BackLink } from "@/components/ui/BackLink";
import { getDb } from "@/db/client";
import { computeProfile } from "@/profile/profile";
import { ProfileView } from "@/profile/ProfileView";
import { loadPoints } from "@/profile/repo";
import { PageHeading } from "@/talks/PageHeading";

export const metadata: Metadata = { title: "Your profile · Spark" };

export default async function ProgressPage() {
  const user = await requireUser();
  const points = await loadPoints(getDb(), user.id);

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col px-gutter pt-3 pb-10 lg:px-8 lg:py-6">
      <div className="lg:hidden">
        <BackLink href="/dashboard" label="Home" />
      </div>
      <PageHeading>Your speaker profile</PageHeading>
      <ProfileView
        profile={computeProfile(points)}
        analysisEnabled={analysisEnabled(process.env)}
      />
    </main>
  );
}

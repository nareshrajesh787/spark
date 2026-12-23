"use client";

// The first visit: Spark listens first, then says one thing to work on.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  VerifyEmailNotice,
  type UnverifiedEmail,
} from "@/account/VerifyEmailNotice";
import { FeedbackPanel } from "@/app/talks/[id]/analysis/FeedbackPanel";
import { useAnalyses } from "@/app/talks/[id]/analysis/use-analyses";
import { SessionPrivacyNote } from "@/app/talks/[id]/PrivacyNote";
import { TakeRecorder, type Allowance } from "@/app/talks/[id]/TakeRecorder";
import type { TakeSummary } from "@/app/talks/[id]/TakesList";
import { BackGuardProvider } from "@/components/shell/back-guard";
import { GuardedLink, NavGuardProvider } from "@/components/shell/nav-guard";
import { useIsDesktop } from "@/components/shell/use-is-desktop";
import { buttonClasses } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Wordmark } from "@/components/ui/Wordmark";
import { WELCOME } from "@/practice/library";
import {
  AREA_LABELS,
  computeProfile,
  FOCUS_HINTS,
  type Point,
} from "@/profile/profile";
import { useToday } from "@/talks/use-today";

type Props = {
  userId: string;
  analysisOn: boolean;
  consented: boolean;
  allowance?: Allowance;
  unverified?: UnverifiedEmail;
  points: Point[];
  /** The first take, once there is one. */
  take: TakeSummary | null;
};

export function WelcomeScreen(props: Props) {
  return (
    <NavGuardProvider>
      <BackGuardProvider>
        <Welcome {...props} />
      </BackGuardProvider>
    </NavGuardProvider>
  );
}

const QUIET_LINK =
  "inline-flex min-h-control-sm items-center self-start rounded-md text-sm font-semibold underline underline-offset-4";

function Welcome({ take, ...props }: Props) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  /** Set once the window's width is known, which the recorder depends on. */
  const ready = useToday() !== null;
  const [agreed, setAgreed] = useState(props.consented);
  const [micLive, setMicLive] = useState(false);

  if (take) return <Heard {...props} take={take} silenced={micLive} />;

  const narrow = ready && !isDesktop;
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col outline-none lg:grid lg:max-w-5xl lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:content-center lg:items-center lg:gap-10 lg:px-8 lg:py-6">
      {/* A narrow window's recording screen says all this itself. */}
      <div
        className={cx(
          "flex flex-col gap-4 max-lg:px-gutter max-lg:pt-6",
          narrow && "hidden",
        )}
      >
        <Wordmark />
        <h1 className="text-4xl">Let’s hear you</h1>
        <p className="max-w-prose text-lg">
          Talk for about a minute. Spark listens, then gives you one thing to
          work on.
        </p>
        {props.unverified && <VerifyEmailNotice {...props.unverified} />}
        <GuardedLink href="/dashboard" className={QUIET_LINK}>
          Skip for now
        </GuardedLink>
      </div>
      {ready && (
        <TakeRecorder
          inline={isDesktop}
          userId={props.userId}
          talk={{ id: null, title: WELCOME.title, timeLimitMaxSec: null }}
          session={{
            promptId: WELCOME.id,
            prompt: WELCOME.prompt,
            goal: WELCOME.goal,
            speakSec: WELCOME.speakSec,
            leaveLabel: "Skip for now",
            note: (
              <SessionPrivacyNote
                analysis={props.analysisOn}
                className="max-w-sm text-muted"
              />
            ),
          }}
          takeName="First take"
          first={false}
          allowance={props.allowance}
          agreed={agreed}
          onAgreed={() => setAgreed(true)}
          onEngagedChange={() => {}}
          onMicChange={setMicLive}
          revealKey={0}
          onLeave={() => router.push("/dashboard")}
          onSaved={() => router.refresh()}
        />
      )}
    </main>
  );
}

/** After the first take: what was heard, and where to go next. */
function Heard({
  analysisOn,
  unverified,
  points,
  take,
  silenced,
}: Omit<Props, "take"> & { take: TakeSummary; silenced: boolean }) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const heading = useRef<HTMLHeadingElement>(null);
  const { entries, statusOf, refresh } = useAnalyses(
    [take],
    analysisOn ? [take.id] : [],
  );
  const done = analysisOn && statusOf(take) === "done";
  const focus = computeProfile(points)?.focus[0];

  useEffect(() => {
    heading.current?.focus();
  }, []);
  // The profile is worked out on the server, which now has this take in it.
  const refreshed = useRef(false);
  useEffect(() => {
    if (!done || focus || refreshed.current) return;
    refreshed.current = true;
    router.refresh();
  }, [done, focus, router]);

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-gutter pt-6 pb-10 outline-none lg:max-w-5xl lg:px-8">
      <header className="flex flex-col gap-2">
        <Wordmark />
        <h1 ref={heading} tabIndex={-1} className="rounded-sm text-3xl">
          That’s your first take
        </h1>
        <p className="max-w-prose">
          {analysisOn
            ? "Hearing yourself start is the hard part, and it’s done."
            : "It’s saved, and you can listen back on the practice page."}
        </p>
      </header>
      {unverified && <VerifyEmailNotice {...unverified} />}
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          {analysisOn ? (
            <FeedbackPanel
              session
              take={take}
              name="your first take"
              entry={entries[take.id]}
              narrow={!isDesktop}
              hidden={false}
              silenced={silenced}
              onRefresh={() => refresh(take.id)}
            />
          ) : null}
        </div>
        <div className="flex flex-col gap-4">
          {done && focus && (
            <p className="rounded-lg bg-surf p-5">
              <strong className="block font-display text-xl">
                Start with: {AREA_LABELS[focus]}
              </strong>
              {FOCUS_HINTS[focus]}
            </p>
          )}
          <section
            aria-label="What next"
            data-surface="block"
            className="flex flex-col gap-3 rounded-xl bg-block p-6 text-onblock"
          >
            <h2 className="text-2xl">What next?</h2>
            <GuardedLink
              href="/practice"
              className={buttonClasses({ size: "lg" })}
            >
              Today’s practice
            </GuardedLink>
            <GuardedLink
              href="/talks/new"
              className={buttonClasses({ size: "lg", variant: "ghost" })}
            >
              I have a talk coming up
            </GuardedLink>
          </section>
          <GuardedLink href="/dashboard" className={QUIET_LINK}>
            Go to your home page
          </GuardedLink>
        </div>
      </div>
    </main>
  );
}

// A speaker's profile: levels on the shared scale, never a total.
import { useId } from "react";
import Link from "next/link";
import { LEVEL_LABELS } from "@/analysis/rubrics";
import { Change } from "@/app/talks/[id]/analysis/Levels";
import { buttonClasses } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import {
  AREA_LABELS,
  FOCUS_HINTS,
  type AreaState,
  type Profile,
  type Trend,
} from "./profile";

const TREND_TEXT: Record<Trend, string> = {
  up: "Up lately",
  same: "Holding steady",
  down: "Down lately",
};

/** What an empty profile says, which depends on whether feedback is on. */
const empty = (analysisEnabled: boolean) =>
  analysisEnabled
    ? "Your profile appears after your first take has had feedback: a level for each part of speaking, and the one thing to work on next."
    : "Feedback is turned off right now, so there is no profile to show yet. You can still record takes.";

const LINK =
  "inline-flex min-h-control-sm items-center self-start rounded-md text-sm font-semibold underline underline-offset-4";

function Area({ area: { key, level, trend } }: { area: AreaState }) {
  const nameId = useId();
  return (
    <li aria-labelledby={nameId} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p id={nameId} className="font-semibold">
          {AREA_LABELS[key]}
        </p>
        <p className="flex items-baseline gap-2">
          <span className="font-display text-lg font-extrabold">
            {LEVEL_LABELS[level - 1]}
          </span>{" "}
          <span className="text-xs text-muted">Level {level} of 5</span>
        </p>
      </div>
      <div aria-hidden="true" className="grid grid-cols-5 gap-1">
        {LEVEL_LABELS.map((label, i) => (
          <span
            key={label}
            className={cx("h-3 rounded-sm", i < level ? "bg-ink" : "bg-line")}
          />
        ))}
      </div>
      {trend && <Change direction={trend} text={TREND_TEXT[trend]} />}
    </li>
  );
}

function Group({ title, areas }: { title: string; areas: AreaState[] }) {
  const id = useId();
  if (areas.length === 0) return null;
  return (
    <section
      aria-labelledby={id}
      className="flex min-w-0 flex-col gap-4 rounded-lg bg-surf p-5"
    >
      <h2 id={id} className="text-xl">
        {title}
      </h2>
      <ul className="flex flex-col gap-5">
        {areas.map((area) => (
          <Area key={area.key} area={area} />
        ))}
      </ul>
    </section>
  );
}

function Focus({ profile: { focus } }: { profile: Profile }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      data-surface="block"
      className="flex flex-col gap-4 rounded-xl bg-block p-6 text-onblock"
    >
      <h2 id={id} className="text-xl text-coral">
        Work on next
      </h2>
      {focus.length === 0 ? (
        <p className="text-lg">
          Nothing stands out. Keep practising to stay sharp.
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {focus.map((key) => (
            <li key={key} className="flex flex-col gap-1">
              <p className="font-display text-2xl font-extrabold">
                {AREA_LABELS[key]}
              </p>
              <p className="max-w-prose">{FOCUS_HINTS[key]}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The whole profile. */
export function ProfileView({
  profile,
  analysisEnabled,
}: {
  profile: Profile | null;
  analysisEnabled: boolean;
}) {
  if (!profile) {
    return (
      <div className="flex flex-col items-start gap-4 rounded-lg border-2 border-dashed border-line p-5">
        <p className="max-w-prose">{empty(analysisEnabled)}</p>
        <Link href="/talks/new" className={buttonClasses({ size: "lg" })}>
          New talk
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <Focus profile={profile} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Group title="Where you are" areas={profile.dimensions} />
        <Group title="Delivery skills" areas={profile.skills} />
      </div>
    </div>
  );
}

/**
 * The profile in brief, for the home screen, which holds one for each width: so
 * no ids. On a wide screen the levels sit beside the focus.
 */
export function ProfileCard({
  profile,
  analysisEnabled,
}: {
  profile: Profile | null;
  analysisEnabled: boolean;
}) {
  return (
    <section
      aria-label="Speaker profile"
      className="flex min-w-0 flex-col gap-3 rounded-lg bg-surf p-5 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-8"
    >
      <h2 className="text-xl">Speaker profile</h2>
      {!profile ? (
        <p className="max-w-prose text-muted">{empty(analysisEnabled)}</p>
      ) : (
        <>
          {profile.focus.length > 0 && (
            <p>
              <span className="text-sm text-muted">Work on next: </span>
              <strong>
                {profile.focus.map((key) => AREA_LABELS[key]).join(" and ")}
              </strong>
            </p>
          )}
          <dl className="flex flex-wrap gap-x-8 gap-y-2 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:self-center">
            {profile.dimensions.map(({ key, level }) => (
              <div key={key} className="flex flex-col-reverse">
                <dt className="text-sm text-muted">{AREA_LABELS[key]}</dt>
                <dd className="font-display text-xl font-extrabold">
                  {LEVEL_LABELS[level - 1]}
                </dd>
              </div>
            ))}
          </dl>
          <Link href="/progress" className={LINK}>
            See your profile
          </Link>
        </>
      )}
    </section>
  );
}

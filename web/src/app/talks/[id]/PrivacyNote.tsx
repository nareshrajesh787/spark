import { cx } from "@/components/ui/cx";

/** Said plainly before anything is sent. Claims nothing about retention. */
export const SENT_FOR_FEEDBACK =
  "For feedback, a take’s audio goes to AssemblyAI to be written down. The words, with your talk’s details, audience, goals and script, go to Google to be judged. So does what you ask the coach, and your talk when you ask for likely questions. Neither trains AI on them.";

const SAID = {
  off: "Your recordings are private to you and never used to train AI. You can delete them anytime.",
  /** Analysis is on and this account has not used it yet. */
  new: `Your recordings are private to you. When you save a take, its audio goes to AssemblyAI to be written down. The words, with your talk’s details, audience, goals and script, go to Google to be judged. So does what you ask the coach, and your talk when you ask for likely questions. Neither trains AI on them. You can delete takes anytime.`,
  used: "Your recordings are private to you and never used to train AI. For feedback, audio goes to AssemblyAI; your talk’s text and coach messages go to Google. You can delete takes anytime.",
};

export type PrivacyAnalysis = keyof typeof SAID;

export function PrivacyNote({
  analysis = "off",
  className,
}: {
  analysis?: PrivacyAnalysis;
  className?: string;
}) {
  return <p className={cx("text-xs", className)}>{SAID[analysis]}</p>;
}

/** The same for a practice session, which has no talk to send. */
export const SESSION_SENT =
  "For feedback, a session’s audio goes to AssemblyAI to be written down. The words, with what you were asked to do, go to Google. Neither trains AI on them.";

export function SessionPrivacyNote({
  analysis,
  className,
}: {
  analysis: boolean;
  className?: string;
}) {
  return (
    <p className={cx("text-xs", className)}>
      Your recordings are private to you and you can delete them anytime.{" "}
      {analysis ? SESSION_SENT : "They are never used to train AI."}
    </p>
  );
}

/** The same for an attempt at a talk's opening, whose script isn't sent. */
export const OPENING_SENT =
  "For feedback, an attempt’s audio goes to AssemblyAI to be written down. The words, with your talk’s details, audience and goals, go to Google. Neither trains AI on them.";

export function OpeningPrivacyNote({
  analysis,
  className,
}: {
  analysis: boolean;
  className?: string;
}) {
  return (
    <p className={cx("text-xs", className)}>
      Your recordings are private to you and you can delete them anytime.{" "}
      {analysis ? OPENING_SENT : "They are never used to train AI."}
    </p>
  );
}

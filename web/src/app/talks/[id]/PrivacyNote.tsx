import { cx } from "@/components/ui/cx";

/** Said plainly before anything is sent. Claims nothing about retention. */
export const SENT_FOR_FEEDBACK =
  "For feedback, a take’s audio goes to AssemblyAI to be written down. The words, with your talk’s details and script, go to Google to be judged. Neither trains AI on them.";

const SAID = {
  off: "Your recordings are private to you and never used to train AI. You can delete them anytime.",
  /** Analysis is on and this account has not used it yet. */
  new: `Your recordings are private to you. When you save a take, its audio goes to AssemblyAI to be written down. The words, with your talk’s details and script, go to Google to be judged. Neither trains AI on them. You can delete takes anytime.`,
  used: "Your recordings are private to you and never used to train AI. For feedback, audio goes to AssemblyAI and text to Google. You can delete takes anytime.",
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

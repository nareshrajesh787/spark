// DRAFT: not reviewed by a lawyer. Change `CONSENT_VERSION` with any change of
// substance.
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { DAILY_ANALYSES, MONTHLY_AUDIO_MINUTES } from "@/analysis/allowance";
import { Contact, LegalPage, Section } from "@/legal/LegalPage";

export const metadata: Metadata = { title: "Terms · Spark" };

export default async function TermsPage() {
  // Read the environment per request, not once at build time.
  await connection();

  return (
    <LegalPage title="Terms">
      <p>
        These are the rules for using Spark. Using it means you accept them.
      </p>

      <Section title="Who can use it">
        <p>You must be 18 or older, and the account must be yours.</p>
      </Section>

      <Section title="Your recordings">
        <p>
          What you record and write stays yours. You allow Spark, and the
          companies named on the{" "}
          <Link href="/privacy" className="underline underline-offset-4">
            privacy page
          </Link>
          , to store and process it to give you the service.
        </p>
        <p>
          Record only yourself, or people who have agreed to it. Do not upload
          anything unlawful or anything you have no right to use.
        </p>
      </Section>

      <Section title="The AI coach">
        <p>
          The feedback comes from AI, which can be wrong. It is not a substitute
          for a human coach or teacher, and it is not medical, speech therapy,
          mental health or legal advice.
        </p>
      </Section>

      <Section title="Limits and changes">
        <p>
          Feedback is limited for each account, at present to {DAILY_ANALYSES}{" "}
          takes a day and {MONTHLY_AUDIO_MINUTES} minutes of audio a month, and
          Spark as a whole has a monthly budget. Spark is a small project,
          offered as it is: it may be unavailable, change or stop, and it makes
          no promise about how a talk will go. Keep your own copy of anything
          you can’t afford to lose.
        </p>
        <p>
          Don’t try to get round the limits, reach other people’s data or
          disrupt the service. Accounts that do may be closed.
        </p>
      </Section>

      <Section title="Leaving">
        <p>You can delete your account in Settings at any time.</p>
      </Section>

      <Contact />
    </LegalPage>
  );
}

// The frame of the privacy and terms pages.
import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/ui/Wordmark";
import { CONSENT_VERSION } from "@/consent/version";

const LINK =
  "inline-flex min-h-control-sm items-center rounded-md font-semibold underline underline-offset-4";

const updated = new Date(`${CONSENT_VERSION}T00:00:00Z`).toLocaleDateString(
  "en-US",
  { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" },
);

export function LegalPage({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-gutter py-6">
      <header>
        <Link href="/" className="inline-flex min-h-control-sm items-center">
          <Wordmark />
        </Link>
      </header>
      <main className="flex flex-col gap-6">
        <div>
          <h1 className="text-3xl">{title}</h1>
          <p className="mt-2 text-sm text-muted">Last updated {updated}</p>
        </div>
        {children}
      </main>
      <footer className="flex flex-wrap gap-x-5 border-t-2 border-line pt-4">
        <Link href="/privacy" className={LINK}>
          Privacy
        </Link>
        <Link href="/terms" className={LINK}>
          Terms
        </Link>
      </footer>
    </div>
  );
}

export function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-2 [&_ul]:pl-5">
      <h2 className="text-xl">{title}</h2>
      {children}
    </section>
  );
}

/** How to reach whoever runs this copy of Spark: `CONTACT_EMAIL`. */
export function Contact() {
  const email = process.env.CONTACT_EMAIL?.trim();
  return (
    <Section title="Contact">
      {email ? (
        <p>
          Write to{" "}
          <a href={`mailto:${email}`} className={LINK}>
            {email}
          </a>
          .
        </p>
      ) : (
        <p>Contact details are coming.</p>
      )}
    </Section>
  );
}

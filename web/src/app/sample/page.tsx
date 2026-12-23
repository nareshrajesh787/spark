import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/ui/Wordmark";
import { SignUpButton } from "@/landing/SignUpButton";
import { SampleReport } from "@/sample/SampleReport";
import { sample } from "@/sample/report";

const TITLE = "Sample report · Spark";
const DESCRIPTION =
  "See what Spark tells you after a take, on a made-up talk. No account needed.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/sample" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "/sample",
    siteName: "Spark",
    type: "website",
  },
};

const PAGE = "mx-auto w-full max-w-6xl px-4 sm:px-gutter lg:px-8";

/** A finished report to read before signing up. Built once and served as is. */
export default function SamplePage() {
  const { talk } = sample;
  return (
    <>
      <a
        href="#main"
        className="fixed top-3 left-3 z-50 inline-flex min-h-control-sm -translate-y-24 items-center rounded-md bg-block px-4 font-semibold text-onblock focus:translate-y-0"
      >
        Skip to main content
      </a>
      <header
        className={`${PAGE} flex flex-wrap items-center justify-between gap-x-4 py-4`}
      >
        <Link
          href="/"
          className="inline-flex min-h-control-sm items-center rounded-md"
        >
          <Wordmark />
        </Link>
        <Link
          href="/sign-in"
          className="inline-flex min-h-control-sm items-center rounded-md border-2 border-current px-4 font-semibold hover:bg-current/10"
        >
          Sign in
        </Link>
      </header>

      <main
        id="main"
        tabIndex={-1}
        className={`${PAGE} flex flex-col gap-6 pb-16 outline-none`}
      >
        <div className="flex flex-col items-start gap-4 rounded-xl border-2 border-dashed border-control p-5 sm:p-6">
          <h1 className="text-3xl">Sample report</h1>
          <p className="max-w-prose">
            A made-up talk and speaker, so there is no recording to play. On
            your own takes, each time below plays that moment back.
          </p>
          <SignUpButton />
        </div>

        <div>
          <h2 className="text-2xl wrap-anywhere">{talk.title}</h2>
          <p className="mt-1 text-muted">
            A 45-second talk to town councillors. Goal: slow down.
          </p>
        </div>

        <SampleReport />

        <section
          aria-labelledby="yours-heading"
          className="flex flex-col items-start gap-4 pt-10"
        >
          <h2 id="yours-heading" className="text-3xl">
            Now hear yours.
          </h2>
          <p className="max-w-prose">
            A 30 to 60 second take is enough to start.
          </p>
          <SignUpButton />
        </section>
      </main>

      <footer
        className={`${PAGE} flex flex-wrap gap-x-5 border-t-2 border-line py-4`}
      >
        <Link
          href="/privacy"
          className="inline-flex min-h-control-sm items-center rounded-md font-semibold underline underline-offset-4"
        >
          Privacy policy
        </Link>
        <Link
          href="/terms"
          className="inline-flex min-h-control-sm items-center rounded-md font-semibold underline underline-offset-4"
        >
          Terms
        </Link>
      </footer>
    </>
  );
}

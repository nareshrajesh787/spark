import type { Metadata } from "next";
import Link from "next/link";
import { Bloom } from "@/components/ui/Bloom";
import { Wordmark } from "@/components/ui/Wordmark";
import { HowItWorks } from "@/landing/HowItWorks";
import { MarkedTake } from "@/landing/MarkedTake";
import { Privacy } from "@/landing/Privacy";
import { SignUpButton } from "@/landing/SignUpButton";
import { Uses } from "@/landing/Uses";
import "@/landing/landing.css";

const TITLE = "Spark · AI speaking coach";
const DESCRIPTION =
  "Record your talk. Spark marks the filler, the rushed line and the pause that worked, then tells you what to fix first.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "/",
    siteName: "Spark",
    type: "website",
  },
};

const REPOSITORY = "https://github.com/nareshrajesh787/spark";
const PAGE = "mx-auto w-full max-w-7xl px-4 sm:px-gutter lg:px-14";
const LINK =
  "inline-flex min-h-control-sm items-center rounded-md px-2 font-semibold underline-offset-4 hover:underline";

/**
 * The front door, for signed-out visitors: `proxy.ts` sends anyone with a
 * session on to their dashboard, so this can be built once and served as is.
 */
export default function Home() {
  return (
    <>
      <a
        href="#main"
        className="fixed top-3 left-3 z-50 inline-flex min-h-control-sm -translate-y-24 items-center rounded-md bg-block px-4 font-semibold text-onblock focus:translate-y-0"
      >
        Skip to main content
      </a>
      <header className={PAGE}>
        <nav
          aria-label="Main"
          className="flex flex-wrap items-center gap-x-4 py-4 sm:gap-x-5 lg:py-6"
        >
          <Link
            href="/"
            className="mr-auto inline-flex min-h-control-sm items-center rounded-md"
          >
            <Wordmark />
          </Link>
          {/* A row of their own where the first one is full. */}
          <div className="-mx-2 flex gap-x-2 max-sm:order-last max-sm:w-[calc(100%+1rem)] sm:mx-0 sm:gap-x-5">
            <a href="#how-it-works" className={LINK}>
              How it works
            </a>
            <a href="#privacy" className={LINK}>
              Privacy
            </a>
          </div>
          <Link
            href="/sign-in"
            className="inline-flex min-h-control-sm items-center rounded-md border-2 border-current px-4 font-semibold hover:bg-current/10"
          >
            Sign in
          </Link>
        </nav>
      </header>

      <main id="main" tabIndex={-1} className="outline-none">
        <div className={`${PAGE} flex flex-col gap-8 pt-6 lg:gap-9 lg:pt-4`}>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-end lg:gap-12">
            <h1 className="max-w-[9.5em] text-hero">
              Hear what your audience hears.
            </h1>
            <div className="flex flex-col items-start gap-5 lg:pb-1">
              <p className="max-w-md text-xl leading-snug">{DESCRIPTION}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <SignUpButton />
                <Link
                  href="/sample"
                  className="inline-flex min-h-control-sm items-center rounded-md font-semibold underline underline-offset-4"
                >
                  See a sample report
                </Link>
              </div>
            </div>
          </div>
          <MarkedTake />
        </div>

        <div
          className={`${PAGE} flex flex-col gap-24 py-24 lg:gap-36 lg:py-36`}
        >
          <HowItWorks />
          <Uses />
          <Privacy />
          <section
            aria-labelledby="close-heading"
            className="grid items-center gap-8 md:grid-cols-2 md:gap-12"
          >
            <div className="mx-auto aspect-square w-full max-w-md md:order-last lg:max-w-lg">
              <Bloom level={1} />
            </div>
            <div className="flex flex-col items-start gap-7">
              <h2 id="close-heading" className="max-w-[9em] text-hero">
                Say it out loud before it counts.
              </h2>
              <SignUpButton />
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t-2 border-line">
        <div
          className={`${PAGE} flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-6`}
        >
          <Wordmark />
          <div className="-mx-2 flex flex-wrap gap-x-2 sm:gap-x-5">
            <Link href="/privacy" className={LINK}>
              Privacy policy
            </Link>
            <Link href="/terms" className={LINK}>
              Terms
            </Link>
            <a href={REPOSITORY} className={LINK}>
              Spark on GitHub
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}

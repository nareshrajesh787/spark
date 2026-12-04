import { Badge } from "@/components/ui/Badge";

/** What Spark is for: talk preparation today, daily practice later. */
export function Uses() {
  return (
    <section aria-labelledby="uses-heading" className="flex flex-col gap-10">
      <h2 id="uses-heading" className="max-w-[14em] text-section">
        Start with the talk on your calendar
      </h2>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <article
          aria-labelledby="prep-heading"
          data-surface="block"
          className="flex flex-col gap-6 rounded-xl bg-block p-7 text-onblock sm:p-10"
        >
          <h3 id="prep-heading" className="text-3xl">
            Talk preparation
          </h3>
          <p className="max-w-prose text-lg">
            For a presentation, pitch, competition speech, interview or toast
            that’s coming up.
          </p>
          <ul className="grid gap-5 sm:grid-cols-3">
            {[
              ["A countdown", "to the day, once you give your talk a date."],
              [
                "Your script",
                "beside the recorder on a computer, ready to edit.",
              ],
              [
                "Every take",
                "kept, so you can set two side by side on a computer.",
              ],
            ].map(([lead, rest]) => (
              <li key={lead} className="border-t-4 border-coral pt-3">
                <b className="block font-display text-xl">{lead}</b> {rest}
              </li>
            ))}
          </ul>
        </article>
        <article
          aria-labelledby="practice-heading"
          className="flex flex-col items-start gap-4 rounded-xl border-2 border-dashed border-control p-7 sm:p-10"
        >
          <Badge>Coming soon</Badge>
          <h3 id="practice-heading" className="text-3xl">
            Everyday practice
          </h3>
          <p className="max-w-prose text-lg">
            Short speaking sessions to build the habit between talks.
          </p>
          <p className="text-muted">
            This part is not built yet. Today, Spark is for preparing talks.
          </p>
        </article>
      </div>
    </section>
  );
}

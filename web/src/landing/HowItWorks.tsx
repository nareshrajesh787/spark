// The three steps, each with a small piece of the app drawn beside its words.
// The drawings are examples, so assistive technology skips them.

const STEPS = [
  {
    title: "Set up your talk",
    body: "Say what it is, who it’s for and how long you have. Add your script and goals if you have them.",
    picture: <TalkSheet />,
  },
  {
    title: "Record a take",
    body: "Record in your browser or upload audio, up to 20 minutes. Listen back before you save it.",
    picture: <Recorder />,
  },
  {
    title: "Fix what matters first",
    body: "Each take comes back with your next fixes, tied to moments you can replay, and what to keep. Pace, fillers, pauses, timing and script coverage sit underneath.",
    picture: <Fix />,
  },
];

export function HowItWorks() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-heading"
      className="flex scroll-mt-6 flex-col gap-10"
    >
      <h2 id="how-heading" className="text-section">
        How it works
      </h2>
      <ol className="grid gap-12 md:grid-cols-3 md:gap-8">
        {STEPS.map(({ title, body, picture }, i) => (
          // The number, words and picture line up across the three columns.
          <li
            key={title}
            className="grid content-start gap-4 md:row-span-3 md:grid-rows-subgrid"
          >
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="grid size-12 shrink-0 place-items-center rounded-full bg-block font-display text-xl font-extrabold text-onblock"
              >
                {i + 1}
              </span>
              <h3 className="text-xl">{title}</h3>
            </div>
            <p className="max-w-prose text-muted">{body}</p>
            <div aria-hidden="true" className="max-w-sm self-end">
              {picture}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function TalkSheet() {
  return (
    <dl className="flex h-40 flex-col justify-center gap-2 rounded-lg bg-surf px-5">
      {[
        ["Talk", "Quarterly planning"],
        ["Audience", "Leadership team"],
        ["Time limit", "5:00"],
      ].map(([term, value]) => (
        <div
          key={term}
          className="flex items-baseline justify-between gap-3 border-b-2 border-line pb-2 last:border-0 last:pb-0"
        >
          <dt className="text-sm text-muted">{term}</dt>
          <dd className="font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Recorder() {
  return (
    <div className="flex h-40 items-center justify-center gap-6 rounded-lg bg-block px-5 text-onblock">
      <span className="font-display text-4xl font-extrabold tabular-nums">
        0:42
      </span>
      <span className="grid size-16 place-items-center rounded-full bg-coral">
        <span className="size-5 rounded-sm bg-oncoral" />
      </span>
    </div>
  );
}

function Fix() {
  return (
    <div className="flex h-40 flex-col justify-center gap-1.5 rounded-lg bg-coral px-5 text-oncoral">
      <p className="text-sm font-semibold">Your next fix</p>
      <p className="font-display text-xl font-extrabold">Open on your point</p>
      <p className="text-sm">
        Your audience decides in the first line whether to listen.
      </p>
    </div>
  );
}

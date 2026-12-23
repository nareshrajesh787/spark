const FACTS = [
  ["Private", "Your recordings are private to you."],
  ["Deletable", "Delete any take, any talk or your whole account."],
  ["Not training data", "Your recordings are never used to train AI."],
  [
    "Who processes them",
    "To produce feedback, your audio is processed by AssemblyAI and the text of your talk, its audience and goals, and your messages to the coach by Google.",
  ],
  ["Adults only", "Spark is for people 18 and over."],
];

export function Privacy() {
  return (
    <section
      id="privacy"
      aria-labelledby="privacy-heading"
      className="grid scroll-mt-6 gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-16"
    >
      <h2 id="privacy-heading" className="max-w-[9em] text-section">
        Your recordings stay yours
      </h2>
      <dl className="rounded-xl bg-surf px-6 py-2 sm:px-10 sm:py-4">
        {FACTS.map(([term, fact]) => (
          <div
            key={term}
            className="grid gap-1 border-b-2 border-line py-5 last:border-0 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-baseline sm:gap-6"
          >
            <dt className="font-display text-xl font-extrabold">{term}</dt>
            <dd className="text-lg">{fact}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

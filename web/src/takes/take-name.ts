/** What a talk take is called, by its place among them, from zero. */
export const takeName = (index: number) =>
  index === 0 ? "Baseline" : `Take ${index + 1}`;

/** What an answer to a predicted question is called, likewise. */
export const practiceName = (index: number) =>
  index === 0 ? "Practice answer" : `Practice answer ${index + 1}`;

/**
 * The name of each of a talk's takes, given oldest first. Practice answers are
 * numbered apart, so they leave the talk takes' numbers alone.
 */
export function takeNames(takes: readonly { practice?: boolean }[]) {
  let talk = 0;
  let practice = 0;
  return takes.map((take) =>
    take.practice ? practiceName(practice++) : takeName(talk++),
  );
}

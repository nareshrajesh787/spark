/** What a take is called, by its place in order of recording, from zero. */
export const takeName = (index: number) =>
  index === 0 ? "Baseline" : `Take ${index + 1}`;

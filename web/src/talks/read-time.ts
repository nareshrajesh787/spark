/** An unhurried speaking pace. */
const WORDS_PER_MINUTE = 140;

export const wordCount = (script: string) =>
  script.split(/\s+/).filter(Boolean).length;

/** How long that many words take to say aloud, in whole seconds. */
export const readTimeSeconds = (words: number) =>
  Math.round((words / WORDS_PER_MINUTE) * 60);

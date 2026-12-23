// Safe to import from client code.

/** What a talk still lacks before questions can be guessed. */
export function missingForQuestions(talk: {
  script: string;
  description: string;
  audience: string;
}): ("material" | "audience")[] {
  return [
    ...(talk.script.trim() || talk.description.trim()
      ? []
      : ["material" as const]),
    ...(talk.audience.trim() ? [] : ["audience" as const]),
  ];
}

// The talk setup form, read the same way in the browser and on the server.
import { talkInputSchema, type TalkInput } from "./schema";
import { parseClock } from "./time";

/** The fields that can be wrong, in the order they appear on the form. */
export const TALK_FIELDS = [
  "title",
  "description",
  "type",
  "audience",
  "script",
  "otherGoal",
  "timeMin",
  "timeMax",
  "talkDate",
] as const;

export type TalkField = (typeof TALK_FIELDS)[number];

/** Ready to show, by field. */
export type TalkFieldErrors = Partial<Record<TalkField, string>>;

export type ParsedTalkForm =
  { ok: true; input: TalkInput } | { ok: false; errors: TalkFieldErrors };

const MESSAGES: Record<TalkField, string> = {
  title: "Keep the title to 120 characters or fewer.",
  description: "Keep this to 2,000 characters or fewer.",
  type: "Choose a talk type.",
  audience: "Keep this to 500 characters or fewer.",
  script: "Keep the script to 50,000 characters or fewer.",
  otherGoal: "Keep each goal to 200 characters or fewer.",
  timeMin: "Enter a time as minutes:seconds, like 5:30.",
  timeMax: "Enter a time as minutes:seconds, like 5:30.",
  talkDate: "Enter a date from 1900 onwards.",
};

/** Which form field a schema problem belongs to. */
const FIELD_BY_KEY: Record<string, TalkField> = {
  title: "title",
  description: "description",
  type: "type",
  audience: "audience",
  script: "script",
  goals: "otherGoal",
  timeLimitMinSec: "timeMin",
  timeLimitMaxSec: "timeMax",
  talkDate: "talkDate",
};

export function parseTalkForm(data: FormData): ParsedTalkForm {
  const errors: TalkFieldErrors = {};
  const read = (name: string) => {
    const value = data.get(name);
    // Textareas are submitted with CRLF line ends, which would count double.
    return typeof value === "string" ? value.replace(/\r\n/g, "\n") : "";
  };

  const time = (field: "timeMin" | "timeMax") => {
    const written = read(field).trim();
    if (!written) return null;
    const seconds = parseClock(written);
    if (seconds === null) errors[field] = MESSAGES[field];
    else if (seconds === 0) errors[field] = "Enter a time longer than 0:00.";
    else return seconds;
    return null;
  };
  const timeLimitMinSec = time("timeMin");
  const timeLimitMaxSec = time("timeMax");
  // Checked here too: the schema only compares once everything else passes.
  if (
    timeLimitMinSec !== null &&
    timeLimitMaxSec !== null &&
    timeLimitMaxSec < timeLimitMinSec
  ) {
    errors.timeMax = "The maximum time can’t be less than the minimum.";
  }

  const title = read("title").trim();
  if (!title) errors.title = "Give your talk a title.";

  const goals = [
    ...data.getAll("goal").filter((goal) => typeof goal === "string"),
    read("otherGoal").trim(),
  ].filter(Boolean);

  const parsed = talkInputSchema.safeParse({
    title,
    description: read("description"),
    type: read("type") || undefined,
    audience: read("audience"),
    script: read("script"),
    goals,
    timeLimitMinSec,
    timeLimitMaxSec,
    talkDate: read("talkDate") || null,
    // A checkbox is only sent when ticked.
    hasQa: data.has("hasQa"),
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = FIELD_BY_KEY[String(issue.path[0])];
      if (field) errors[field] ??= MESSAGES[field];
    }
  }

  if (!parsed.success || Object.keys(errors).length > 0) {
    // In form order, so the first one is the first on screen.
    return {
      ok: false,
      errors: Object.fromEntries(
        TALK_FIELDS.filter((field) => errors[field]).map((field) => [
          field,
          errors[field],
        ]),
      ),
    };
  }
  return { ok: true, input: parsed.data };
}

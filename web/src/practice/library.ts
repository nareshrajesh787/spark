// The prompts and drills, written by hand. Safe to import from client code.
// An id is stored with each session, so never change or reuse one.
import type { FocusKey } from "@/profile/profile";

export const FORMATS = ["impromptu", "prepared", "drill"] as const;
export type Format = (typeof FORMATS)[number];

export const FORMAT_LABELS: Record<Format, string> = {
  impromptu: "Impromptu",
  prepared: "Prepared topic",
  drill: "Drill",
};

export type Prompt = {
  id: string;
  format: Format;
  /** The topic's name, or the drill's. */
  title: string;
  /** What to speak about. */
  prompt: string;
  /** What this session is for; the judge and coach are told it. */
  goal: string;
  prepSec: number;
  speakSec: number;
  /** False for a drill of delivery alone, whose content isn't judged. */
  content: boolean;
  /** Finishing on time is the point, so it is measured against `speakSec`. */
  timed?: boolean;
  /** The area a drill works on. */
  area?: FocusKey;
};

const impromptu = (id: string, title: string, prompt: string): Prompt => ({
  id: `impromptu-${id}`,
  format: "impromptu",
  title,
  prompt,
  goal: "Find one point quickly, support it and finish cleanly.",
  prepSec: 15,
  speakSec: 60,
  content: true,
});

const prepared = (id: string, title: string, prompt: string): Prompt => ({
  id: `prepared-${id}`,
  format: "prepared",
  title,
  prompt,
  goal: "Take a clear position and support it with two reasons or examples.",
  prepSec: 60,
  speakSec: 90,
  content: true,
});

type Drill = Pick<Prompt, "title" | "goal" | "content" | "timed"> & {
  speakSec?: number;
  prepSec?: number;
};

const drills = (
  area: FocusKey,
  drill: Drill,
  prompts: [id: string, prompt: string][],
): Prompt[] =>
  prompts.map(([id, prompt]) => ({
    prepSec: 15,
    speakSec: 60,
    ...drill,
    id: `drill-${area}-${id}`,
    format: "drill",
    area,
    prompt,
  }));

export const LIBRARY: readonly Prompt[] = [
  impromptu(
    "small-habit",
    "A small habit",
    "A small habit that changed your day for the better.",
  ),
  impromptu(
    "advice",
    "Advice",
    "The best advice you ignored, and what happened.",
  ),
  impromptu(
    "overrated",
    "Overrated",
    "Something most people love that you think is overrated.",
  ),
  impromptu("learned", "Lately learned", "Something you learned this month."),
  impromptu(
    "place",
    "A place",
    "A place you would take a visitor, and why there.",
  ),
  impromptu("rule", "One rule", "A rule you would add to everyday life."),
  impromptu("tool", "A tool", "An object you would hate to lose."),
  impromptu(
    "changed-mind",
    "Changing your mind",
    "Something you changed your mind about.",
  ),
  impromptu(
    "free-day",
    "A free day",
    "How you would spend an unexpected free day.",
  ),
  impromptu(
    "teach",
    "Teach it",
    "A skill you could teach a stranger in a minute.",
  ),
  impromptu(
    "thanks",
    "Credit due",
    "Someone who deserves more credit, and for what.",
  ),
  impromptu(
    "first-job",
    "First time",
    "The first time you did something you now do easily.",
  ),
  impromptu("meal", "A meal", "A meal worth remembering."),
  impromptu("quiet", "Quiet", "Whether people need more quiet in their day."),
  prepared(
    "remote",
    "Where work happens",
    "Should teams that can work from home be required to come in?",
  ),
  prepared(
    "phones",
    "Phones in class",
    "Should phones be kept out of classrooms?",
  ),
  prepared(
    "transit",
    "Free transit",
    "Should public transport be free in cities?",
  ),
  prepared(
    "week",
    "A shorter week",
    "Would a four-day working week do more good than harm?",
  ),
  prepared(
    "volunteer",
    "Service",
    "Should everyone give some time to their community?",
  ),
  prepared(
    "failure",
    "Failure",
    "Is failure as useful a teacher as people say?",
  ),
  prepared(
    "ai-homework",
    "Help with homework",
    "How should schools treat AI help with homework?",
  ),
  prepared(
    "cars",
    "Car-free centres",
    "Should city centres be closed to private cars?",
  ),
  prepared(
    "specialise",
    "Depth or breadth",
    "Is it better to specialise early or to try many things?",
  ),
  prepared("voting", "Voting", "Should voting be compulsory?"),
  ...drills(
    "fillers",
    {
      title: "Pause instead of filler",
      goal: "Replace every um, uh and like with a short silence.",
      content: false,
    },
    [
      ["morning", "Walk a listener through your morning, step by step."],
      ["recommend", "Recommend something you enjoyed and say why."],
      ["explain", "Explain how you make something you make often."],
    ],
  ),
  ...drills(
    "pausing",
    {
      title: "Let each point land",
      goal: "Stop for a full beat after every sentence, and never in the middle of one.",
      content: false,
    },
    [
      ["three", "Name three things that matter to you, one at a time."],
      ["story", "Tell a short story with a turn in it."],
    ],
  ),
  ...drills(
    "pace",
    {
      title: "Slow down for key points",
      goal: "Keep a steady, unhurried pace and slow right down on the sentence that matters most.",
      content: false,
    },
    [
      [
        "decision",
        "Describe a decision you made and the one thing that settled it.",
      ],
      [
        "warning",
        "Give someone new to your work or study one important warning.",
      ],
    ],
  ),
  ...drills(
    "paceVariation",
    {
      title: "Change gear",
      goal: "Move briskly through the background and slowly through the point.",
      content: false,
    },
    [
      ["journey", "Describe a journey that had one memorable moment."],
      ["match", "Retell the most exciting thing you watched lately."],
    ],
  ),
  ...drills(
    "pitch",
    {
      title: "Read aloud with variety",
      goal: "Read the passage so that your pitch rises and falls with its meaning.",
      content: false,
      prepSec: 30,
    },
    [
      [
        "tide",
        "Read aloud: “At six the harbour was empty. Then, all at once, it wasn’t. Boats! Dozens of them, riding in on the tide, their crews shouting across the water. Had anyone expected this? Not one of us. My grandmother only smiled. She had seen it before, she said, a long time ago, and she had been waiting ever since. So we stood together on the cold stones and counted them in, one by one, until the light was gone.”",
      ],
      [
        "key",
        "Read aloud: “Who leaves a key under a stone for thirty years? My uncle did. Nobody believed him. The house had been sold twice, the garden dug up, the old wall knocked down. Still, he walked straight to the corner, knelt, and turned over one flat grey stone. Silence. Then he laughed, loud and delighted, and held it up for all of us to see: rusted, bent, and exactly where he said it would be.”",
      ],
    ],
  ),
  ...drills(
    "energy",
    {
      title: "Finish every sentence",
      goal: "Carry your voice at full strength through the last word of each sentence.",
      content: false,
    },
    [
      ["toast", "Raise a toast to someone who helped you."],
      ["invite", "Invite a room to something you think they should try."],
    ],
  ),
  ...drills(
    "timing",
    {
      title: "Land on the minute",
      timed: true,
      goal: "Speak for the whole minute and finish your last sentence as it ends.",
      content: false,
    },
    [
      ["update", "Give a one-minute update on something you are working on."],
      ["welcome", "Welcome a newcomer to a place you know well."],
    ],
  ),
  ...drills(
    "organization",
    {
      title: "Point, reason, example, point",
      goal: "State your point, give one reason, give one example, then state the point again.",
      content: true,
    },
    [
      ["habit", "One habit more people should have."],
      ["skill", "The most useful skill school rarely teaches."],
      ["city", "One change that would improve where you live."],
    ],
  ),
  ...drills(
    "content",
    {
      title: "Open strong in 15 seconds",
      goal: "Give three different openings of about 15 seconds each, with a full pause between them. Each should hook the listener and make the point clear at once.",
      content: true,
      speakSec: 45,
      prepSec: 30,
    },
    [
      ["sleep", "Open a talk about why sleep is worth protecting, three ways."],
      ["idea", "Open a pitch for an idea you care about, three ways."],
      [
        "story",
        "Open a talk about a mistake that taught you something, three ways.",
      ],
    ],
  ),
];

/** The first thing a new account is asked. Never a day's pick. */
export const WELCOME: Prompt = {
  id: "welcome",
  format: "impromptu",
  title: "Let’s hear you",
  prompt: "Tell me about something you care about.",
  goal: "Say what it is and why it matters to you. A minute is plenty; 30 seconds is enough.",
  prepSec: 0,
  speakSec: 60,
  content: true,
};

const byId = new Map([...LIBRARY, WELCOME].map((entry) => [entry.id, entry]));

export const findPrompt = (id: string): Prompt | null => byId.get(id) ?? null;

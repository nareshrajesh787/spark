export type Word = {
  text: string;
  startMs: number;
  endMs: number;
  confidence: number;
};
export type Transcript = {
  words: Word[];
  language: string;
  providerJobId: string;
};
export type Span = { startMs: number; endMs: number };
export type Pause = Span & { placement: "between-sentences" | "mid-phrase" };
export type Filler = Span & { text: string };
export type Measures = {
  durationMs: number;
  wordCount: number;
  speakingWpm: number;
  articulationWpm: number;
  paceWindows: (Span & { wpm: number })[];
  pauses: Pause[];
  fillers: Filler[];
  fillersPerMinute: number;
  timeLimit: "under" | "within" | "over" | null;
  overByMs: number;
};
export type ScriptSection = {
  index: number;
  text: string;
  covered: number;
  span: Span | null;
};
export type Alignment = { sections: ScriptSection[]; coverage: number };
export type Acoustics = {
  durationMs: number;
  pitch: {
    medianHz: number;
    rangeSemitones: number;
    windows: (Span & { medianHz: number | null })[];
  };
  loudness: {
    meanDb: number;
    rangeDb: number;
    windows: (Span & { db: number })[];
    trailingOff: Span[];
  };
};

// What judging and coaching produce. Relative imports only: the database schema
// uses these, and drizzle-kit loads it directly.
import type { Dimension, Level } from "./rubrics";
import type { Span } from "./types";

export type DimensionJudgment = {
  name: Dimension;
  level: Level;
  evidence: string;
  moments: Span[];
};

export type Judgment = {
  rubricVersion: string;
  dimensions: DimensionJudgment[];
};

export type Coaching = {
  fixes: { title: string; why: string; how: string; moment: Span }[];
  strengths: { text: string; moment: Span }[];
  otherIssues: string[];
};

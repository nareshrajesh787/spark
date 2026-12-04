// What the browser is told about a take's analysis. Types only from the server.
import type { AnalysisView } from "@/analysis/repo";

export type { AnalysisStatus } from "@/analysis/repo";

/** An `AnalysisView` as it arrives: the dates are ISO strings. */
export type AnalysisData = Omit<AnalysisView, "retryAfter" | "updatedAt"> & {
  retryAfter: string | null;
  updatedAt: string;
};

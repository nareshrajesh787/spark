"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TakeSummary } from "../TakesList";
import { isUnderWay } from "./format";
import type { AnalysisData, AnalysisStatus } from "./types";

const POLL_MS = 2_500;
const SLOWEST_POLL_MS = 30_000;
const ANSWER_MS = 15_000;

export type Entry = {
  /** Absent until it has been fetched; null for a take never analysed. */
  data?: AnalysisData | null;
  /** Why the last request brought nothing. */
  problem?: "signed-out" | "unreachable" | "gone";
};

/**
 * What is known of each take's analysis. Takes whose analysis is under way are
 * asked about until it ends, and open ones are asked about on opening.
 */
export function useAnalyses(takes: TakeSummary[], openIds: string[]) {
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  /** The newest request for each take; an older one's answer is dropped. */
  const turns = useRef(new Map<string, number>());

  /** False if Spark couldn't be reached. */
  const refresh = useCallback(async (takeId: string) => {
    const turn = (turns.current.get(takeId) ?? 0) + 1;
    turns.current.set(takeId, turn);
    let answer: Entry;
    try {
      const response = await fetch(`/api/takes/${takeId}/analysis`, {
        cache: "no-store",
        signal: AbortSignal.timeout(ANSWER_MS),
      });
      if (response.status === 401) answer = { problem: "signed-out" };
      else if (response.status === 404) answer = { problem: "gone" };
      else if (!response.ok) answer = { problem: "unreachable" };
      else answer = { data: (await response.json()).analysis };
    } catch {
      answer = { problem: "unreachable" };
    }
    if (turns.current.get(takeId) === turn) {
      setEntries((all) => ({
        ...all,
        // What was already known stays on screen through a problem.
        [takeId]: answer.problem ? { ...all[takeId], ...answer } : answer,
      }));
    }
    return answer.problem !== "unreachable";
  }, []);

  const statusOf = (take: TakeSummary): AnalysisStatus | null => {
    const data = entries[take.id]?.data;
    return data === undefined
      ? (take.analysis ?? null)
      : (data?.status ?? null);
  };

  const watched = takes
    .filter((take) => {
      const { data, problem } = entries[take.id] ?? {};
      return (
        isUnderWay(statusOf(take)) &&
        // A lost run waits to be started again.
        !data?.canRetry &&
        problem !== "signed-out" &&
        problem !== "gone"
      );
    })
    .map((take) => take.id)
    .join(",");

  useEffect(() => {
    if (!watched) return;
    let delay = POLL_MS;
    let over = false;
    let timer = setTimeout(ask, delay);
    async function ask() {
      if (!document.hidden) {
        const reached = await Promise.all(watched.split(",").map(refresh));
        delay = reached.every(Boolean)
          ? POLL_MS
          : Math.min(delay * 2, SLOWEST_POLL_MS);
      }
      if (!over) timer = setTimeout(ask, delay);
    }
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [watched, refresh]);

  const open = openIds.join(",");
  useEffect(() => {
    if (open) open.split(",").forEach((id) => void refresh(id));
  }, [open, refresh]);

  return { entries, statusOf, refresh };
}

// Sample rows and a fixed clock for the dashboard's tests.
import { vi } from "vitest";
import type { RecentTake, TalkRow } from "./summary";

/** Thursday 3 December 2026, mid-morning local time. */
export function freezeToday() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 3, 9, 30));
}

export const talkRow = (overrides: Partial<TalkRow> = {}): TalkRow => ({
  id: "talk-1",
  title: "Q3 product pitch",
  type: "pitch",
  audience: "Leadership team",
  talkDate: null,
  createdAt: "2026-11-20T10:00:00.000Z",
  timeLimitMaxSec: 300,
  takeCount: 0,
  lastDurationMs: null,
  ...overrides,
});

export const recentTake = (
  overrides: Partial<RecentTake> = {},
): RecentTake => ({
  id: "take-1",
  talkId: "talk-1",
  talkTitle: "Q3 product pitch",
  name: "Baseline",
  durationMs: 291_000,
  createdAt: new Date(2026, 11, 3, 9, 12).toISOString(),
  ...overrides,
});

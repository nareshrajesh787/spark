import { upload } from "@vercel/blob/client";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeRecording } from "@/recording/testing";
import { saveTake } from "@/takes/actions";
import { TalkScreen, type TalkSummary } from "./TalkScreen";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  unstable_rethrow: () => {},
}));
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }));
vi.mock("@/takes/actions", () => ({ saveTake: vi.fn(), removeTake: vi.fn() }));
vi.mock("@/talks/actions", () => ({ removeTalk: vi.fn() }));

const PRIVACY =
  "Your recordings are private to you and never used to train AI. You can delete them anytime.";

const talk: TalkSummary = {
  id: "talk-1",
  title: "Q3 product pitch",
  type: "pitch",
  audience: "Leadership team",
  description: "",
  script: "",
  goals: [],
  timeLimitMinSec: null,
  timeLimitMaxSec: 300,
  talkDate: "2026-12-11",
  hasQa: true,
};
const oneTake = [
  { id: "a", durationMs: 1000, createdAt: "2026-12-01T12:00:00Z" },
];

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const queryButton = (name: string | RegExp) =>
  screen.queryByRole("button", { name });
const click = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(button(name));
  });
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Whether leaving the page would be questioned. */
const guarded = () =>
  !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

const show = (takes = oneTake.slice(0, 0)) =>
  render(<TalkScreen userId="u1" talk={talk} takes={takes} />);

const record = async () => {
  await click("Record a take");
  await click("Start recording");
  await advance(2000);
  await click("Stop recording");
};

describe("TalkScreen", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T15:00:00Z"));
    installFakeRecording();
    router.refresh.mockReset();
    vi.mocked(upload)
      .mockReset()
      .mockResolvedValue({} as never);
    vi.mocked(saveTake)
      .mockReset()
      .mockResolvedValue({ ok: true, takeId: "x" });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows the talk with its countdown and a way to delete it", () => {
    show(oneTake);

    expect(
      screen.getByRole("heading", { level: 1, name: "Q3 product pitch" }),
    ).toBeVisible();
    expect(screen.getByText("in 9 days")).toBeVisible();
    expect(
      within(screen.getByRole("list", { name: "About this talk" })).getByText(
        "Leadership team",
      ),
    ).toBeVisible();
    expect(screen.getByText("Up to 5:00")).toBeVisible();
    expect(button("Delete talk")).toBeVisible();
    expect(screen.getByRole("link", { name: "Talks" })).toHaveAttribute(
      "href",
      "/talks",
    );
  });

  it("explains privacy above the first recording", async () => {
    show();
    const before = (element: HTMLElement) =>
      screen.getByText(PRIVACY).compareDocumentPosition(element) &
      Node.DOCUMENT_POSITION_FOLLOWING;

    expect(before(button("Record a take"))).toBeTruthy();
    await click("Record a take");
    expect(before(button("Start recording"))).toBeTruthy();
    expect(screen.getByText("Baseline")).toBeVisible();
  });

  it("opens the recording screen on the talk's title and leaves it again", async () => {
    show(oneTake);
    await click("Record a take");

    expect(
      screen.getByRole("heading", { level: 1, name: "Q3 product pitch" }),
    ).toHaveFocus();
    expect(screen.getByText("Take 2")).toBeVisible();
    expect(screen.getByText(/wrap up by 5:00/i)).toBeVisible();
    expect(screen.getByRole("timer")).toHaveTextContent("0:00 of 20:00");

    await click("Leave");
    expect(button("Record a take")).toHaveFocus();
  });

  it("warns before the page is left while recording or unsaved", async () => {
    show();
    await click("Record a take");
    expect(guarded()).toBe(false);
    await click("Start recording");
    expect(guarded()).toBe(true);
    await advance(2000);
    await click("Stop recording");
    expect(guarded()).toBe(true);
    await click("Save take");
    expect(guarded()).toBe(false);
  });

  it("saves the take, then shows the takes again", async () => {
    show();
    await record();
    await click("Save take");

    expect(upload).toHaveBeenCalledOnce();
    expect(saveTake).toHaveBeenCalledWith(
      expect.objectContaining({ talkId: "talk-1", durationMs: 2000 }),
    );
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Take saved.");
    expect(screen.getByRole("heading", { name: "Takes" })).toHaveFocus();
  });

  it("keeps the recording after a failed save and retries only the save", async () => {
    vi.mocked(saveTake).mockRejectedValueOnce(new Error("down"));
    show();
    await record();
    await click("Save take");

    expect(screen.getByRole("alert")).toHaveTextContent(/uploaded/i);
    expect(guarded()).toBe(true);
    await click("Try saving again");
    expect(upload).toHaveBeenCalledOnce();
    expect(saveTake).toHaveBeenCalledTimes(2);
    expect(router.refresh).toHaveBeenCalled();
  });

  it("can't start over while a take is being saved", async () => {
    vi.mocked(upload).mockReturnValue(new Promise(() => {}));
    show();
    await record();
    await click("Save take");

    expect(button("Record again")).toHaveAttribute("aria-disabled", "true");
    await click("Record again");
    expect(queryButton("Stop recording")).toBeNull();
    expect(queryButton("Discard and record")).toBeNull();
  });

  it("asks before replacing an unsaved take, and drops it on yes", async () => {
    show();
    await record();
    await advance(1000);
    await click("Record again");

    expect(button("Keep it")).toHaveFocus();
    await click("Keep it");
    expect(button("Save take")).toBeVisible();

    await click("Record again");
    await click("Discard and record");
    expect(button("Stop recording")).toHaveFocus();
    expect(queryButton("Save take")).toBeNull();
  });

  it("asks before leaving an unsaved take", async () => {
    show();
    await record();
    await click("Leave");

    expect(button("Stay here")).toHaveFocus();
    await click("Stay here");
    expect(button("Save take")).toBeVisible();

    await click("Leave");
    await click("Leave and discard");
    expect(button("Record a take")).toBeVisible();
    expect(guarded()).toBe(false);
    expect(upload).not.toHaveBeenCalled();
  });

  it("doesn't save a take left while uploading", async () => {
    let finish!: () => void;
    vi.mocked(upload).mockReturnValue(
      new Promise((resolve) => (finish = () => resolve({} as never))),
    );
    show();
    await record();
    await click("Save take");
    await click("Leave");
    await click("Leave and discard");
    await act(async () => finish());

    expect(saveTake).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });
});

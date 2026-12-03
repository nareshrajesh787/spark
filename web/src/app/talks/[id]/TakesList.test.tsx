import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeTake } from "@/takes/actions";
import { TakesList } from "./TakesList";

vi.mock("@/takes/actions", () => ({ removeTake: vi.fn() }));

const takes = [
  { id: "a", durationMs: 292_000, createdAt: "2026-11-24T12:00:00Z" },
  { id: "b", durationMs: 271_000, createdAt: "2026-11-27T12:00:00Z" },
  { id: "c", durationMs: 248_999, createdAt: "2026-12-02T12:00:00Z" },
];

const rows = () => screen.getAllByRole("listitem");
const button = (name: string) => screen.getByRole("button", { name });

describe("TakesList", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T15:00:00Z"));
    vi.mocked(removeTake).mockReset().mockResolvedValue({});
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("lists takes newest first, labelling the first Baseline", () => {
    render(<TakesList takes={takes} />);

    expect(rows().map((row) => row.textContent)).toEqual([
      expect.stringMatching(/Take 3.*Today.*4:08/),
      expect.stringMatching(/Take 2.*Nov 27.*4:31/),
      expect.stringMatching(/Baseline.*Nov 24.*4:52/),
    ]);
  });

  it("says what the first take will be when there are none", () => {
    render(<TakesList takes={[]} />);

    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByText(/first take is your baseline/i)).toBeVisible();
  });

  it("plays a take from the private audio route, one at a time", () => {
    const { container } = render(<TakesList takes={takes} />);
    expect(container.querySelector("audio")).toBeNull();

    fireEvent.click(button("Play Baseline"));
    expect(container.querySelector("audio")).toHaveAttribute(
      "src",
      "/api/takes/a/audio",
    );
    fireEvent.click(button("Play Take 2"));
    expect(container.querySelectorAll("audio")).toHaveLength(1);
    expect(container.querySelector("audio")).toHaveAttribute(
      "src",
      "/api/takes/b/audio",
    );
    fireEvent.click(button("Close Take 2 player"));
    expect(container.querySelector("audio")).toBeNull();
  });

  it("says when a recording can't be played", () => {
    const { container } = render(<TakesList takes={takes} />);
    fireEvent.click(button("Play Baseline"));
    fireEvent.error(container.querySelector("audio")!);

    expect(screen.getByRole("alert")).toHaveTextContent(/couldn’t play/i);
  });

  it("asks in the page before deleting, starting on the safe choice", () => {
    const confirm = vi.spyOn(window, "confirm");
    render(<TakesList takes={takes} />);
    fireEvent.click(button("Delete Take 2"));

    const group = screen.getByRole("group", { name: /delete take 2/i });
    expect(within(group).getByRole("button", { name: "Cancel" })).toHaveFocus();
    fireEvent.click(button("Cancel"));
    expect(button("Delete Take 2")).toHaveFocus();
    expect(removeTake).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("deletes once confirmed, then announces it", async () => {
    render(<TakesList takes={takes} />);
    fireEvent.click(button("Delete Take 2"));
    fireEvent.click(button("Yes, delete it"));

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Take 2 deleted."),
    );
    expect(removeTake).toHaveBeenCalledWith("b");
    expect(screen.getByRole("heading", { name: "Takes" })).toHaveFocus();
  });

  it.each([
    [
      "returned",
      () =>
        vi
          .mocked(removeTake)
          .mockResolvedValue({ error: "No luck. Try again." }),
    ],
    [
      "thrown",
      () => vi.mocked(removeTake).mockRejectedValue(new Error("offline")),
    ],
  ])("keeps the take and shows a %s failure", async (_kind, arrange) => {
    arrange();
    render(<TakesList takes={takes} />);
    fireEvent.click(button("Delete Take 2"));
    fireEvent.click(button("Yes, delete it"));

    expect(await screen.findByRole("alert")).toHaveTextContent(/try again/i);
    expect(button("Yes, delete it")).toBeEnabled();
  });
});

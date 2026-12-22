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

  it("does not offer a practice answer for comparing", () => {
    const answer = { ...takes[0]!, id: "q", practice: true };
    const view = render(
      <TakesList takes={[takes[0]!, answer]} onCompare={() => {}} />,
    );
    // One take of the talk is nothing to compare.
    expect(screen.queryByRole("button", { name: "Compare takes" })).toBeNull();

    view.rerender(
      <TakesList takes={[...takes.slice(0, 2), answer]} onCompare={() => {}} />,
    );
    fireEvent.click(button("Compare takes"));
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(
      screen.queryByRole("checkbox", { name: "Compare Practice answer" }),
    ).toBeNull();
  });

  it("names a practice answer as one, leaving takes numbered as before", () => {
    const answer = { ...takes[0]!, id: "q", practice: true };
    render(<TakesList takes={[answer, ...takes]} />);

    expect(rows().map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^Take 3/),
      expect.stringMatching(/^Take 2/),
      expect.stringMatching(/^Baseline/),
      expect.stringMatching(/^Practice answer/),
    ]);
    expect(button("Play Practice answer")).toBeVisible();
    expect(button("Delete Practice answer")).toBeVisible();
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

describe("TakesList comparing and silence", () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  });
  afterEach(() => vi.restoreAllMocks());

  const box = (name: string) =>
    screen.getByRole("checkbox", { name: `Compare ${name}` });
  const queryButton = (name: string) => screen.queryByRole("button", { name });

  it("offers comparing only with two takes and somewhere to show it", () => {
    const view = render(<TakesList takes={takes} />);
    expect(queryButton("Compare takes")).toBeNull();

    view.rerender(<TakesList takes={takes.slice(0, 1)} onCompare={() => {}} />);
    expect(queryButton("Compare takes")).toBeNull();

    view.rerender(<TakesList takes={takes.slice(0, 2)} onCompare={() => {}} />);
    expect(button("Compare takes")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("compares exactly two chosen takes, oldest first", () => {
    const onCompare = vi.fn();
    render(<TakesList takes={takes} onCompare={onCompare} />);
    fireEvent.click(button("Compare takes"));

    fireEvent.click(box("Take 3"));
    expect(screen.getByText("Choose two takes. 1 of 2 chosen.")).toBeVisible();
    fireEvent.click(button("Show comparison"));
    expect(onCompare).not.toHaveBeenCalled();
    expect(button("Show comparison")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(box("Baseline"));

    expect(box("Take 2")).toBeDisabled();
    fireEvent.click(button("Show comparison"));
    expect(onCompare).toHaveBeenCalledExactlyOnceWith(["a", "c"]);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("forgets the choice when comparing is cancelled", () => {
    render(<TakesList takes={takes} onCompare={() => {}} />);
    fireEvent.click(button("Compare takes"));
    fireEvent.click(box("Take 3"));

    fireEvent.click(button("Cancel comparing"));
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(button("Compare takes"));

    expect(box("Take 3")).not.toBeChecked();
  });

  it("closes the player when silenced and starts none until it ends", () => {
    const view = render(<TakesList takes={takes} />);
    fireEvent.click(button("Play Baseline"));

    view.rerender(<TakesList takes={takes} silenced />);
    expect(view.container.querySelector("audio")).toBeNull();
    expect(button("Play Baseline")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button("Play Baseline"));
    expect(view.container.querySelector("audio")).toBeNull();

    view.rerender(<TakesList takes={takes} />);
    expect(view.container.querySelector("audio")).toBeNull();
    fireEvent.click(button("Play Baseline"));
    expect(view.container.querySelector("audio")).not.toBeNull();
  });
});

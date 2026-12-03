import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { removeTalk } from "./actions";
import { DeleteTalkButton } from "./DeleteTalkButton";

vi.mock("./actions", () => ({ removeTalk: vi.fn() }));

const button = (name: string) => screen.getByRole("button", { name });
const open = () => fireEvent.click(button("Delete talk"));

describe("DeleteTalkButton", () => {
  beforeEach(() => {
    vi.mocked(removeTalk).mockReset().mockResolvedValue({});
    render(<DeleteTalkButton talkId="talk-1" />);
  });

  it("asks before deleting, starting on the safe choice", () => {
    open();

    expect(
      screen.getByRole("group", {
        name: /delete this talk and all its recordings/i,
      }),
    ).toBeVisible();
    expect(button("Cancel")).toHaveFocus();
    expect(removeTalk).not.toHaveBeenCalled();
  });

  it("cancels back to where it started", () => {
    open();
    fireEvent.click(button("Cancel"));

    expect(screen.queryByRole("group")).toBeNull();
    expect(button("Delete talk")).toHaveFocus();
    expect(removeTalk).not.toHaveBeenCalled();
  });

  it("deletes the talk once confirmed", async () => {
    open();
    fireEvent.click(button("Yes, delete it"));

    await waitFor(() => expect(removeTalk).toHaveBeenCalledOnce());
    const data = vi.mocked(removeTalk).mock.calls[0]![1];
    expect(data.get("talkId")).toBe("talk-1");
  });

  it("forgets an earlier failure after cancelling", async () => {
    vi.mocked(removeTalk).mockResolvedValue({ error: "No luck. Try again." });
    open();
    fireEvent.click(button("Yes, delete it"));
    await screen.findByRole("alert");
    await waitFor(() => expect(button("Cancel")).toBeEnabled());

    fireEvent.click(button("Cancel"));
    open();

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so when the action can't be reached", async () => {
    vi.mocked(removeTalk).mockRejectedValue(new TypeError("offline"));
    open();
    fireEvent.click(button("Yes, delete it"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn’t delete that talk. Try again.",
    );
    expect(button("Yes, delete it")).toBeEnabled();
  });

  it("shows why a deletion failed", async () => {
    vi.mocked(removeTalk).mockResolvedValue({ error: "No luck. Try again." });
    open();
    fireEvent.click(button("Yes, delete it"));

    expect(await screen.findByRole("alert")).toHaveTextContent("No luck.");
    expect(button("Yes, delete it")).toBeEnabled();
  });
});

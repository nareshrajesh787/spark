import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskCoach } from "./AskCoach";
import { MomentContext } from "./moments";

const toggle = vi.fn();
const SUGGESTION = "How do I practise “End on the ask”?";

type Chat = { role: "user" | "model"; text: string }[];
let saved: Chat;
/** Answers each POST. */
let reply: (init: RequestInit) => Response | Promise<Response>;

const fetched = vi.fn(async (url: string, init: RequestInit = {}) => {
  void url;
  if (init.method === "POST") return reply(init);
  if (init.method === "DELETE") return new Response(null, { status: 204 });
  return Response.json({ messages: saved });
});

const encoder = new TextEncoder();

/** A reply that says `first` and waits, until ended or stopped. */
function held(init: RequestInit, first: string) {
  let end = (rest: string) => void rest;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(first));
      end = (rest) => {
        controller.enqueue(encoder.encode(rest));
        controller.close();
      };
      init.signal?.addEventListener("abort", () =>
        controller.error(new DOMException("Stopped", "AbortError")),
      );
    },
  });
  return { response: new Response(body), end: (rest: string) => end(rest) };
}

async function open() {
  const view = render(
    <MomentContext value={{ playing: null, silenced: false, toggle }}>
      <AskCoach takeId="a" topFix="End on the ask" durationMs={60_000} />
    </MomentContext>,
  );
  fireEvent.click(screen.getByText("Ask the coach"));
  await screen.findByRole("textbox", { name: "Your question" });
  return view;
}

const type = (value: string) =>
  fireEvent.change(screen.getByRole("textbox"), { target: { value } });
const button = (name: string) => screen.getByRole("button", { name });
const posts = () => fetched.mock.calls.filter(([, i]) => i?.method === "POST");

beforeEach(() => {
  saved = [];
  reply = () => new Response("Say the number, then stop.");
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("AskCoach", () => {
  it("starts collapsed, asking for nothing", () => {
    render(<AskCoach takeId="a" topFix="x" durationMs={1000} />);

    expect(
      screen.getByText("Ask the coach").closest("details"),
    ).not.toHaveProperty("open", true);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("offers three questions from the top fix, and sends the one chosen", async () => {
    await open();
    const suggestions = screen
      .getByRole("list", { name: "Suggested questions" })
      .querySelectorAll("button");

    expect(suggestions).toHaveLength(3);
    for (const one of suggestions) {
      expect(one.textContent).toContain("End on the ask");
    }
    fireEvent.click(button(SUGGESTION));

    expect(
      await screen.findByText("Say the number, then stop.", { selector: "p" }),
    ).toBeTruthy();
    expect(JSON.parse(posts()[0]![1]!.body as string)).toEqual({
      message: SUGGESTION,
    });
    expect(posts()[0]![0]).toBe("/api/takes/a/chat");
  });

  it("shows the reply as it arrives and announces it once whole", async () => {
    let stream!: ReturnType<typeof held>;
    reply = (init) => (stream = held(init, "Say the ")).response;
    await open();
    type("How?");
    fireEvent.click(button("Ask"));

    expect(await screen.findByText("Say the")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(
      "The coach is replying.",
    );
    expect(button("Stop")).toBeTruthy();
    await act(async () => stream.end("number."));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Coach: Say the number.",
      ),
    );
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(screen.getByRole("textbox")).toHaveProperty("value", "");
  });

  it("stops on request, keeping what was said", async () => {
    reply = (init) => held(init, "Half an").response;
    await open();
    type("How?");
    fireEvent.click(button("Ask"));
    await screen.findByText("Half an");
    await act(async () => fireEvent.click(button("Stop")));

    expect(screen.getByText("Half an")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("turns cited times into play chips, only those within the take", async () => {
    saved = [
      { role: "user", text: "When? 0:01" },
      { role: "model", text: "At [0:40-0:52], then 0:05. Not 9:59." },
    ];
    await open();

    fireEvent.click(
      await screen.findByRole("button", { name: "Play 0:40 to 0:52" }),
    );
    expect(toggle).toHaveBeenCalledWith({ startMs: 40_000, endMs: 52_000 });
    expect(button("Play 0:05 to 0:10")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /9:59|0:01/ })).toBeNull();
    expect(screen.getByText(/Not 9:59\./)).toBeTruthy();
  });

  it.each([
    ["chat-daily-limit", /today’s 30 questions.*again after/],
    ["monthly-cap", /this month’s budget/],
  ])("says when to retry at the %s", async (code, words) => {
    reply = () =>
      Response.json(
        { code, retryAfter: "2999-01-01T00:00:00Z" },
        { status: 429 },
      );
    await open();
    type("How?");
    fireEvent.click(button("Ask"));

    expect((await screen.findByRole("alert")).textContent).toMatch(words);
    expect(screen.getByRole("textbox")).toHaveProperty("value", "How?");
  });

  it.each([
    [401, /signed out/],
    [500, /didn’t finish/],
  ])("keeps the question when answered %i", async (status, words) => {
    reply = () => new Response(null, { status });
    await open();
    type("How?");
    fireEvent.click(button("Ask"));

    expect((await screen.findByRole("alert")).textContent).toMatch(words);
    expect(screen.getByRole("textbox")).toHaveProperty("value", "How?");
  });

  it("drops a reply that broke off, and keeps the question", async () => {
    reply = () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            controller.error(new Error("broken"));
          },
        }),
      );
    await open();
    type("How?");
    fireEvent.click(button("Ask"));

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /didn’t finish/,
    );
    expect(screen.getByRole("textbox")).toHaveProperty("value", "How?");
  });

  it("limits the question's length and sends nothing blank", async () => {
    await open();

    expect(screen.getByRole("textbox")).toHaveProperty("maxLength", 500);
    type("   ");
    expect(button("Ask")).toHaveProperty("disabled", true);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(posts()).toEqual([]);
    type("How?");
    await act(async () =>
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" }),
    );
    expect(posts()).toHaveLength(1);
  });

  it("clears the chat", async () => {
    saved = [
      { role: "user", text: "Old question" },
      { role: "model", text: "Old answer" },
    ];
    await open();
    await act(async () => fireEvent.click(button("Clear chat")));

    expect(screen.queryByText("Old answer")).toBeNull();
    expect(fetched.mock.calls.at(-1)![1]).toMatchObject({ method: "DELETE" });
    expect(
      screen.getByRole("list", { name: "Suggested questions" }),
    ).toBeTruthy();
  });

  it("clears a question that was never answered", async () => {
    fetched.mockResolvedValueOnce(
      Response.json({ messages: [], unanswered: true }),
    );
    await open();
    await act(async () => fireEvent.click(button("Clear chat")));

    expect(fetched.mock.calls.at(-1)![1]).toMatchObject({ method: "DELETE" });
    expect(screen.queryByRole("button", { name: "Clear chat" })).toBeNull();
  });

  it("offers to load the chat again when that failed", async () => {
    fetched.mockRejectedValueOnce(new Error("offline"));
    render(<AskCoach takeId="a" topFix="x" durationMs={1000} />);
    fireEvent.click(screen.getByText("Ask the coach"));

    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn’t/);
    await act(async () => fireEvent.click(button("Try again")));
    expect(screen.getByRole("textbox")).toBeTruthy();
  });

  it("stops asking when it goes away", async () => {
    let signal: AbortSignal | undefined;
    reply = (init) => {
      signal = init.signal!;
      return held(init, "Half").response;
    };
    const view = await open();
    type("How?");
    fireEvent.click(button("Ask"));
    await screen.findByText("Half");
    view.unmount();

    expect(signal!.aborted).toBe(true);
  });
});

"use client";

// Follow-up questions about one take, answered as they stream in.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CHAT_MESSAGE_MAX, DAILY_CHAT_REPLIES } from "@/analysis/allowance";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Summary } from "@/components/ui/Summary";
import { cx } from "@/components/ui/cx";
import { when } from "./format";
import { MomentChip } from "./moments";

type Message = { role: "user" | "model"; text: string };

const SIGNED_OUT =
  "You’ve been signed out. Sign in in another tab, then try again.";
const UNFINISHED = "The answer didn’t finish. Try again.";

/** Questions to start from, about the first thing to fix. */
const suggestions = (topFix: string) => {
  const fix = `“${topFix.slice(0, 200)}”`;
  return [
    `How do I practise ${fix}?`,
    `Where did ${fix} matter most in this take?`,
    `What would ${fix} sound like done well?`,
  ];
};

function refusal(code: unknown, retryAfter: unknown): string {
  const at = new Date(String(retryAfter));
  if (code === "monthly-cap") {
    // Within a day: held only by work under way. Otherwise next month.
    const soon = at.getTime() - Date.now() < 24 * 60 * 60_000;
    return `Spark has used this month’s budget. Ask again ${soon ? `after ${when(at)}` : `from ${at.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}`}.`;
  }
  return `You’ve asked today’s ${DAILY_CHAT_REPLIES} questions. Ask again after ${when(at)}.`;
}

async function problem(response: Response): Promise<string> {
  if (response.status === 401) return SIGNED_OUT;
  if (response.status === 429) {
    const body = await response.json().catch(() => null);
    if (body) return refusal(body.code, body.retryAfter);
  }
  return UNFINISHED;
}

const CITED =
  /\[?\b(\d{1,3}):([0-5]\d)(?:\s*(?:-|–|—|to)\s*(\d{1,3}):([0-5]\d))?\b\]?/g;
/** What to play from a time cited alone. */
const ALONE_MS = 5_000;

/** A reply, with the times it cites as buttons that play them. */
function withChips(text: string, durationMs: number): ReactNode[] {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const found of text.matchAll(CITED)) {
    const [all, m, s, toM, toS] = found;
    const startMs = (Number(m) * 60 + Number(s)) * 1000;
    // Not a moment of this take: left as written.
    if (startMs >= durationMs) continue;
    const toMs = toM ? (Number(toM) * 60 + Number(toS)) * 1000 : 0;
    const endMs = Math.min(
      durationMs,
      toMs > startMs ? toMs : startMs + ALONE_MS,
    );
    parts.push(
      text.slice(from, found.index),
      <MomentChip
        key={found.index}
        moment={{ startMs, endMs }}
        className="mx-0.5 align-middle"
      />,
    );
    from = found.index + all.length;
  }
  parts.push(text.slice(from));
  return parts;
}

function Bubble({
  role,
  children,
}: {
  role: Message["role"];
  children: ReactNode;
}) {
  const own = role === "user";
  return (
    <li
      className={cx(
        "flex max-w-[92%] flex-col gap-1 rounded-lg px-4 py-3 wrap-anywhere",
        own ? "self-end border-2 border-control" : "self-start bg-bg",
      )}
    >
      <span className="text-xs font-semibold text-muted">
        {own ? "You" : "Coach"}
      </span>
      <p className="max-w-prose whitespace-pre-wrap">{children}</p>
    </li>
  );
}

export function AskCoach({
  takeId,
  topFix,
  durationMs,
}: {
  takeId: string;
  topFix: string;
  durationMs: number;
}) {
  const url = `/api/takes/${takeId}/chat`;
  /** Undefined until loaded. */
  const [messages, setMessages] = useState<Message[]>();
  const [unloaded, setUnloaded] = useState(false);
  /** A stored question with no reply, which is not shown. */
  const [unanswered, setUnanswered] = useState(false);
  const [draft, setDraft] = useState("");
  /** The question being answered, and the reply so far. */
  const [pending, setPending] = useState<{ question: string; reply: string }>();
  const [error, setError] = useState<string | null>(null);
  const [announced, setAnnounced] = useState("");
  const asking = useRef<AbortController | null>(null);
  const loading = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => asking.current?.abort(), []);

  async function load() {
    if (loading.current || messages) return;
    loading.current = true;
    setUnloaded(false);
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const stored = await response.json();
      setMessages(stored.messages);
      setUnanswered(!!stored.unanswered);
    } catch {
      setUnloaded(true);
    }
    loading.current = false;
  }

  async function ask(text: string) {
    const question = text.trim();
    if (!question || asking.current) return;
    const controller = new AbortController();
    asking.current = controller;
    let reply = "";
    setError(null);
    setDraft("");
    setPending({ question, reply });
    setAnnounced("The coach is replying.");
    input.current?.focus();

    const keep = () =>
      setMessages((before = []) => [
        ...before,
        { role: "user", text: question },
        { role: "model", text: reply },
      ]);
    // Back in the box to send again, unless something else was typed since.
    const giveBack = (why: string | null) => {
      setDraft((typed) => typed || question);
      setError(why);
      setAnnounced("");
    };

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: question }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        giveBack(await problem(response));
      } else {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          reply += decoder.decode(value, { stream: true });
          setPending({ question, reply });
        }
        if (!reply.trim()) giveBack(UNFINISHED);
        else {
          keep();
          setAnnounced(`Coach: ${reply}`);
        }
      }
    } catch {
      if (!controller.signal.aborted) giveBack(UNFINISHED);
      else if (reply.trim()) {
        keep();
        setAnnounced("Stopped.");
      } else giveBack(null);
    }
    asking.current = null;
    setPending(undefined);
  }

  async function clear() {
    setError(null);
    try {
      const response = await fetch(url, { method: "DELETE" });
      if (response.status === 401) return setError(SIGNED_OUT);
      if (!response.ok) throw new Error();
      setMessages([]);
      setUnanswered(false);
      setAnnounced("Chat cleared.");
      input.current?.focus();
    } catch {
      setError("We couldn’t clear the chat. Try again.");
    }
  }

  return (
    <details
      className="group rounded-lg bg-surf px-5"
      onToggle={(event) => {
        if (event.currentTarget.open) void load();
      }}
    >
      <Summary className="font-display text-xl font-extrabold">
        Ask the coach
      </Summary>
      <div className="flex flex-col gap-4 pb-5">
        <p role="status" aria-live="polite" className="sr-only">
          {announced}
        </p>

        {!messages && !unloaded && <p className="text-muted">Opening…</p>}
        {unloaded && (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="font-semibold text-danger">
              We couldn’t load your chat.
            </p>
            <Button variant="ghost" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        )}

        {messages && (
          <>
            {(messages.length > 0 || pending) && (
              <ol aria-label="Conversation" className="flex flex-col gap-3">
                {messages.map((message, index) => (
                  <Bubble key={index} role={message.role}>
                    {message.role === "model"
                      ? withChips(message.text, durationMs)
                      : message.text}
                  </Bubble>
                ))}
                {pending && (
                  <>
                    <Bubble role="user">{pending.question}</Bubble>
                    <Bubble role="model">
                      {pending.reply
                        ? withChips(pending.reply, durationMs)
                        : "Thinking…"}
                    </Bubble>
                  </>
                )}
              </ol>
            )}

            {messages.length === 0 && !pending && (
              <ul
                aria-label="Suggested questions"
                className="flex flex-col items-start gap-2"
              >
                {suggestions(topFix).map((suggestion) => (
                  <li key={suggestion}>
                    <button
                      type="button"
                      onClick={() => void ask(suggestion)}
                      className="min-h-control-sm cursor-pointer rounded-lg border-2 border-control px-4 py-2 text-left text-sm font-semibold wrap-anywhere ease-out hover:bg-current/10"
                    >
                      {suggestion}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {error && (
              <p role="alert" className="font-semibold text-danger">
                {error}
              </p>
            )}

            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void ask(draft);
              }}
            >
              <Field
                label="Your question"
                hint={`About your speaking in this take. ${draft.length} of ${CHAT_MESSAGE_MAX} characters.`}
              >
                <textarea
                  ref={input}
                  rows={2}
                  maxLength={CHAT_MESSAGE_MAX}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    // Escape here must not close the feedback over a draft.
                    if (event.key === "Escape" && (draft || pending)) {
                      event.stopPropagation();
                    }
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      void ask(draft);
                    }
                  }}
                />
              </Field>
              <div className="flex flex-wrap items-center justify-between gap-3">
                {pending ? (
                  // Keyed apart, so a click to stop can't also submit.
                  <Button
                    key="stop"
                    variant="ghost"
                    onClick={() => {
                      asking.current?.abort();
                      input.current?.focus();
                    }}
                  >
                    Stop
                  </Button>
                ) : (
                  <Button key="ask" type="submit" disabled={!draft.trim()}>
                    Ask
                  </Button>
                )}
                {(messages.length > 0 || unanswered) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!!pending}
                    onClick={() => void clear()}
                  >
                    Clear chat
                  </Button>
                )}
              </div>
            </form>
          </>
        )}
      </div>
    </details>
  );
}

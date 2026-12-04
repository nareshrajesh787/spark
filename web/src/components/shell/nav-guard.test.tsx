import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackLink } from "@/components/ui/BackLink";
import { setBackEntry } from "./back-entry";
import { GuardedLink, NavGuardProvider, useNavGuard } from "./nav-guard";
import { testRouter, WithRouter } from "./testing";

vi.mock("next/navigation", () => ({ useRouter: () => testRouter }));

const LOSE = "Leave without saving? This recording will be lost.";
const DISCARD = "Discard your script changes?";

function Holder({ held, question }: { held: boolean; question: string }) {
  useNavGuard(held, question);
  return null;
}

type State = {
  recorder?: boolean;
  editor?: boolean;
  recorderQuestion?: string;
  editorQuestion?: string;
};

const Screen = ({
  recorder = false,
  editor = false,
  recorderQuestion = LOSE,
  editorQuestion = DISCARD,
}: State) => (
  <WithRouter>
    <NavGuardProvider>
      <Holder held={recorder} question={recorderQuestion} />
      <Holder held={editor} question={editorQuestion} />
      <GuardedLink href="/settings">Settings</GuardedLink>
      <GuardedLink href={{ pathname: "/talks", query: { sort: "new" } }}>
        Sorted
      </GuardedLink>
      <GuardedLink href="/dashboard" replace scroll={false}>
        Swap
      </GuardedLink>
      <GuardedLink href="/talks/new" target="_blank">
        Elsewhere
      </GuardedLink>
    </NavGuardProvider>
  </WithRouter>
);

const link = (name = "Settings") => screen.getByRole("link", { name });
const question = () => screen.queryByRole("alertdialog");
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

/** Clicks, and says whether the app stopped the browser following the link. */
function clickKeepsDefault(element: Element, init: MouseEventInit) {
  const event = createEvent.click(element, init);
  let kept = false;
  const watch = (seen: Event) => {
    kept = !seen.defaultPrevented;
    // jsdom can't open a tab; don't let it try.
    seen.preventDefault();
  };
  window.addEventListener("click", watch);
  fireEvent(element, event);
  window.removeEventListener("click", watch);
  return kept;
}

describe("navigation guard", () => {
  beforeEach(() => {
    testRouter.push.mockReset();
    testRouter.replace.mockReset();
  });

  describe("with something held, a link to the page already open", () => {
    afterEach(() => window.history.replaceState(null, "", "/"));

    const open = (url: string) => {
      window.history.replaceState(null, "", url);
      render(
        <>
          <main>Page</main>
          <Screen recorder />
        </>,
      );
    };

    // Following it would fetch the page again, which can reload it.
    it.each([
      ["/settings", "Settings"],
      ["/talks?sort=new", "Sorted"],
    ])("goes nowhere and asks nothing at %s", (url, name) => {
      open(url);

      fireEvent.click(link(name));

      expect(testRouter.push).not.toHaveBeenCalled();
      expect(testRouter.replace).not.toHaveBeenCalled();
      expect(question()).toBeNull();
      expect(screen.getByRole("main")).toHaveFocus();
    });

    it.each([
      ["/settings?tab=privacy", "Settings"],
      ["/talks", "Sorted"],
    ])("is another page at %s, and is asked about", (url, name) => {
      open(url);

      fireEvent.click(link(name));

      expect(question()).toHaveAccessibleName(LOSE);
      expect(testRouter.push).not.toHaveBeenCalled();
    });
  });

  it("follows a link when nothing is held", () => {
    render(<Screen />);

    fireEvent.click(link());

    expect(testRouter.push).toHaveBeenCalledWith("/settings", { scroll: true });
    expect(question()).toBeNull();
  });

  it("asks the held question instead of navigating", () => {
    render(<Screen recorder />);

    fireEvent.click(link());

    expect(testRouter.push).not.toHaveBeenCalled();
    expect(question()).toHaveAccessibleName(LOSE);
    expect(screen.getByRole("button", { name: "Leave" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Stay here" })).toHaveFocus();
  });

  it("navigates after Leave", () => {
    render(<Screen recorder />);
    fireEvent.click(link());

    press("Leave");

    expect(testRouter.push).toHaveBeenCalledExactlyOnceWith("/settings", {
      scroll: true,
    });
    expect(question()).toBeNull();
  });

  it.each([
    ["Sorted", "push", "/talks?sort=new", true],
    ["Swap", "replace", "/dashboard", false],
  ] as const)("keeps how the %s link navigates", (name, how, href, scroll) => {
    render(<Screen recorder />);
    fireEvent.click(link(name));

    press("Leave");

    expect(testRouter[how]).toHaveBeenCalledExactlyOnceWith(href, { scroll });
  });

  it.each([
    ["Stay here", () => press("Stay here")],
    [
      "Escape",
      () =>
        fireEvent.keyDown(screen.getByRole("button", { name: "Stay here" }), {
          key: "Escape",
        }),
    ],
  ])("stays after %s, with focus back on the link", (_, stay) => {
    render(<Screen recorder />);
    fireEvent.click(link());

    stay();

    expect(question()).toBeNull();
    expect(link()).toHaveFocus();
    expect(testRouter.push).not.toHaveBeenCalled();
  });

  it("goes where the last link clicked points", () => {
    render(<Screen recorder />);
    fireEvent.click(link());
    link("Swap").focus();

    fireEvent.click(link("Swap"));

    expect(screen.getByRole("button", { name: "Stay here" })).toHaveFocus();
    press("Leave");
    expect(testRouter.replace).toHaveBeenCalledOnce();
    expect(testRouter.push).not.toHaveBeenCalled();
  });

  it("asks again when the same link is clicked again", () => {
    render(<Screen recorder />);
    fireEvent.click(link());
    link().focus();

    fireEvent.click(link());

    expect(screen.getByRole("button", { name: "Stay here" })).toHaveFocus();
  });

  it.each([
    ["Cmd", { metaKey: true }],
    ["Ctrl", { ctrlKey: true }],
    ["Shift", { shiftKey: true }],
  ])("leaves a %s click to the browser", (_, init) => {
    render(<Screen recorder />);

    expect(clickKeepsDefault(link(), init)).toBe(true);
    expect(question()).toBeNull();
    expect(testRouter.push).not.toHaveBeenCalled();
  });

  it("leaves a link that opens its own tab to the browser", () => {
    render(<Screen recorder />);

    expect(clickKeepsDefault(link("Elsewhere"), {})).toBe(true);
    expect(question()).toBeNull();
  });

  it("asks every held question, then the one still held", () => {
    const { rerender } = render(<Screen recorder editor />);

    fireEvent.click(link());
    expect(question()).toHaveAccessibleName(`${LOSE} ${DISCARD}`);
    rerender(<Screen recorder />);

    expect(question()).toHaveAccessibleName(LOSE);
    press("Leave");
    expect(testRouter.push).toHaveBeenCalledOnce();
  });

  it("asks whether to leave without saving once, naming all that would go", () => {
    const script = "Leave without saving? Your script changes will be lost.";
    const { rerender } = render(<Screen recorder editorQuestion={script} />);
    rerender(<Screen recorder editor editorQuestion={script} />);
    fireEvent.click(link());

    expect(question()).toHaveAccessibleName(
      `${LOSE} Your script changes will be lost.`,
    );
    // Whatever is left asks in full.
    rerender(<Screen editor editorQuestion={script} />);
    expect(question()).toHaveAccessibleName(script);
  });

  it("asks them in the order they were held, not where they sit", () => {
    const { rerender } = render(<Screen editor />);
    rerender(<Screen recorder editor />);

    fireEvent.click(link());

    expect(question()).toHaveAccessibleName(`${DISCARD} ${LOSE}`);
  });

  it("keeps a holder's place when only its wording changes", () => {
    const { rerender } = render(<Screen recorder />);
    rerender(<Screen recorder editor />);
    rerender(<Screen recorder editor recorderQuestion="Stop saving?" />);

    fireEvent.click(link());

    expect(question()).toHaveAccessibleName(`Stop saving? ${DISCARD}`);
  });

  it("drops the question once nothing is held, and does not bring it back", () => {
    const { rerender } = render(<Screen recorder />);
    fireEvent.click(link());

    rerender(<Screen />);
    expect(question()).toBeNull();
    rerender(<Screen recorder />);

    expect(question()).toBeNull();
    expect(testRouter.push).not.toHaveBeenCalled();
  });

  it("follows links again after the holder lets go", () => {
    const { rerender } = render(<Screen recorder />);
    rerender(<Screen />);

    fireEvent.click(link());

    expect(testRouter.push).toHaveBeenCalledOnce();
  });

  it("lets the link's own handler cancel, without asking", () => {
    render(
      <WithRouter>
        <NavGuardProvider>
          <Holder held question={LOSE} />
          <GuardedLink
            href="/settings"
            onNavigate={(event) => event.preventDefault()}
          >
            Settings
          </GuardedLink>
        </NavGuardProvider>
      </WithRouter>,
    );

    fireEvent.click(link());

    expect(question()).toBeNull();
    expect(testRouter.push).not.toHaveBeenCalled();
  });

  it("is an ordinary link outside a provider", () => {
    render(
      <WithRouter>
        <GuardedLink href="/settings">Settings</GuardedLink>
      </WithRouter>,
    );

    fireEvent.click(link());

    expect(testRouter.push).toHaveBeenCalledOnce();
  });

  it("refuses to pretend to guard without a provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => render(<Holder held={false} question={LOSE} />)).toThrow(
      "NavGuardProvider",
    );
    vi.restoreAllMocks();
  });

  it("replaces a spare history entry rather than stacking on it", () => {
    render(<Screen recorder />);
    setBackEntry(true);
    fireEvent.click(link());

    press("Leave");

    expect(testRouter.replace).toHaveBeenCalledExactlyOnceWith("/settings", {
      scroll: true,
    });
    expect(testRouter.push).not.toHaveBeenCalled();
    setBackEntry(false);
  });

  it("gives focus back to the link if the question closes under it", () => {
    const { rerender } = render(<Screen recorder />);
    fireEvent.click(link());

    rerender(<Screen />);

    expect(link()).toHaveFocus();
  });

  it("leaves focus alone if the question closes while elsewhere", () => {
    const { rerender } = render(<Screen recorder />);
    fireEvent.click(link());
    link("Swap").focus();

    rerender(<Screen />);

    expect(link("Swap")).toHaveFocus();
  });

  it("guards the back link", () => {
    render(
      <WithRouter>
        <NavGuardProvider>
          <Holder held question={LOSE} />
          <BackLink href="/talks" label="Talks" />
        </NavGuardProvider>
      </WithRouter>,
    );

    fireEvent.click(link("Talks"));

    expect(question()).toHaveAccessibleName(LOSE);
    expect(testRouter.push).not.toHaveBeenCalled();
  });
});

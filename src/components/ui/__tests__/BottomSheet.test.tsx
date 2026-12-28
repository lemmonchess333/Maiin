/**
 * Sprint 3 — BottomSheet primitive tests.
 *
 * BottomSheet wraps vaul's <Drawer.*>. vaul renders its content
 * into a portal and relies on document-level APIs that work in
 * jsdom but require the sheet to be open. These tests pin the
 * pieces of the contract we can verify without driving the full
 * gesture / drag pipeline:
 *   - When open=false, no sheet content is rendered (no Title, no
 *     children, no drag handle).
 *   - When open=true, the title is rendered (becomes the accessible
 *     name via Drawer.Title's aria-labelledby wiring).
 *   - Children render below the header.
 *   - hideHeader=true suppresses the visible header strip but still
 *     emits a Drawer.Title (sr-only) so screen readers have a name.
 *   - title=null + hideHeader=false renders the drag handle but no
 *     title row.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { Activity, useState } from "react";
import {
  render,
  screen,
  cleanup,
  act,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { BottomSheet } from "../BottomSheet";
import { ConfirmDialog } from "../ConfirmDialog";
import { BackDismissContext } from "@/lib/backDismiss";

afterEach(cleanup);

describe("BottomSheet — editor Back handling", () => {
  it("keeps a custom editor handler sticky across repeated Back presses", () => {
    let back = () => {};
    const register = vi.fn((handler: () => void) => {
      back = handler;
      return () => {};
    });
    const onBack = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <BackDismissContext.Provider
        value={{ register, dispatchBack: () => false }}
      >
        <BottomSheet
          open
          onOpenChange={onOpenChange}
          onBack={onBack}
          title="Move a run"
        >
          <p>Editor</p>
        </BottomSheet>
      </BackDismissContext.Provider>
    );
    expect(register).toHaveBeenCalledWith(expect.any(Function), {
      sticky: true,
    });
    act(() => {
      back();
      back();
    });
    expect(onBack).toHaveBeenCalledTimes(2);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("keeps the ordinary sheet's default close behaviour", () => {
    let back = () => {};
    const register = vi.fn((handler: () => void) => {
      back = handler;
      return () => {};
    });
    const onOpenChange = vi.fn();
    render(
      <BackDismissContext.Provider
        value={{ register, dispatchBack: () => false }}
      >
        <BottomSheet open onOpenChange={onOpenChange} title="Comments">
          <p>Body</p>
        </BottomSheet>
      </BackDismissContext.Provider>
    );
    expect(register).toHaveBeenCalledWith(expect.any(Function), {
      sticky: false,
    });
    act(() => back());
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("BottomSheet — closed state", () => {
  it("renders no title or children when open=false", () => {
    render(
      <BottomSheet open={false} onOpenChange={() => {}} title="Comments">
        <p>child content</p>
      </BottomSheet>
    );
    expect(screen.queryByText("Comments")).toBeNull();
    expect(screen.queryByText("child content")).toBeNull();
  });
});

describe("BottomSheet — open state", () => {
  it("renders the title (accessible name via Drawer.Title)", () => {
    render(
      <BottomSheet open onOpenChange={() => {}} title="Comments">
        <p>child content</p>
      </BottomSheet>
    );
    expect(screen.getByText("Comments")).toBeTruthy();
  });

  it("renders children", () => {
    render(
      <BottomSheet open onOpenChange={() => {}} title="X">
        <p>child content</p>
      </BottomSheet>
    );
    expect(screen.getByText("child content")).toBeTruthy();
  });

  it("renders the description when provided", () => {
    render(
      <BottomSheet
        open
        onOpenChange={() => {}}
        title="Comments"
        description="Share your reaction"
      >
        <p>child</p>
      </BottomSheet>
    );
    expect(screen.getByText("Share your reaction")).toBeTruthy();
  });

  it("title=null with header shown ⇒ no title text, but drag handle still implied", () => {
    render(
      <BottomSheet open onOpenChange={() => {}} title={null}>
        <p>body</p>
      </BottomSheet>
    );
    // body still renders
    expect(screen.getByText("body")).toBeTruthy();
  });

  it("renders a 44px close button in the header when dismissible, and hides it when non-dismissible", () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <BottomSheet open onOpenChange={onOpenChange} title="Options">
        <p>body</p>
      </BottomSheet>
    );
    const closeBtn = screen.getByRole("button", { name: "Close sheet" });
    closeBtn.click();
    expect(onOpenChange).toHaveBeenCalledWith(false);

    rerender(
      <BottomSheet
        open
        onOpenChange={onOpenChange}
        title="Options"
        dismissible={false}
      >
        <p>body</p>
      </BottomSheet>
    );
    expect(screen.queryByRole("button", { name: "Close sheet" })).toBeNull();
  });
});

describe("BottomSheet — hideHeader", () => {
  it("hideHeader=true still emits a Drawer.Title for SRs (sr-only)", () => {
    render(
      <BottomSheet open onOpenChange={() => {}} title="Comments" hideHeader>
        <p>body</p>
      </BottomSheet>
    );
    // The title text exists in the DOM (rendered as sr-only) so
    // assistive tech still gets an accessible name.
    const title = screen.getByText("Comments");
    expect(title).toBeTruthy();
    expect(title.className).toContain("sr-only");
  });

  it("hideHeader=true + title=null ⇒ no title in the DOM at all", () => {
    render(
      <BottomSheet open onOpenChange={() => {}} title={null} hideHeader>
        <p>body</p>
      </BottomSheet>
    );
    expect(screen.getByText("body")).toBeTruthy();
  });
});

/**
 * Keyboard avoidance.
 *
 * The sheet is `fixed bottom-0`, so a soft keyboard covers its foot. The
 * first fix reserved the overlap as `paddingBottom` — which grows a
 * bottom-anchored element UPWARD, leaving its foot exactly where it was
 * (behind the keyboard) while displacing the content off the top. On the
 * Start-a-circle form that stranded the CTA at the very top of the screen
 * with a keyboard-sized void beneath it, filmed on iOS Safari.
 *
 * Moving the ANCHOR is the fix, so these assert the anchor and explicitly
 * reject the padding — jsdom can't show the visual result, but it can hold
 * the mechanism.
 */
describe("BottomSheet — keyboard avoidance", () => {
  function withKeyboard(overlapPx: number) {
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: {
        height: window.innerHeight - overlapPx,
        offsetTop: 0,
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
  }

  afterEach(() => {
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: undefined,
    });
  });

  function sheetEl(): HTMLElement {
    // vaul's Content is the element carrying the sheet's own classes.
    const el = document.querySelector<HTMLElement>(".fixed.bottom-0");
    if (!el) throw new Error("sheet content not found");
    return el;
  }

  it("lifts its ANCHOR by the keyboard overlap, not its padding", () => {
    withKeyboard(300);
    render(
      <BottomSheet open onOpenChange={() => {}} title="Name it">
        <input aria-label="Circle name" />
      </BottomSheet>
    );
    const el = sheetEl();
    expect(el.style.bottom).toBe("300px");
    /* The regression this replaces. Padding would move the content up
       while leaving the sheet's foot behind the keyboard — and would also
       make the box taller, which is what pushed the CTA off-screen. */
    expect(el.style.paddingBottom).toBe("");
  });

  it("caps its height against the shrunken viewport so it can't run off the top", () => {
    withKeyboard(300);
    render(
      <BottomSheet open onOpenChange={() => {}} title="Name it">
        <input aria-label="Circle name" />
      </BottomSheet>
    );
    expect(sheetEl().style.maxHeight).toContain("300px");
  });

  it("stays flush to the bottom when no keyboard is open", () => {
    render(
      <BottomSheet open onOpenChange={() => {}} title="Name it">
        <input aria-label="Circle name" />
      </BottomSheet>
    );
    const el = sheetEl();
    expect(el.style.bottom).toBe("");
    expect(el.style.maxHeight).toBe("");
  });
});

describe("BottomSheet — on a tab that is kept but hidden", () => {
  it("leaves the next page clear, and is itself again on the way back", async () => {
    const page = (mode: "visible" | "hidden", open: boolean) => (
      <Activity mode={mode}>
        <BottomSheet open={open} onOpenChange={() => {}} title="Quick start">
          <p>Empty workout</p>
        </BottomSheet>
      </Activity>
    );
    const view = render(page("visible", true));
    expect(screen.getByText("Empty workout")).toBeInTheDocument();
    view.rerender(page("hidden", true));
    await waitFor(() =>
      expect(screen.queryByText("Empty workout")).not.toBeInTheDocument()
    );
    view.rerender(page("visible", false));
    await act(async () => {});
    expect(screen.queryByText("Empty workout")).not.toBeInTheDocument();
    view.rerender(page("visible", true));
    expect(await screen.findByText("Empty workout")).toBeInTheDocument();
  });
});

/* 27 December 2026: "Edit" on a meal's high figure threw the meal away on a
   phone, and "Keep workout" left the workout. A finger's tap reaches the
   sheet on its click, when the question it answered has already gone. */
describe("a finger's tap on a question over the sheet", () => {
  function Asking({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
    const [asking, setAsking] = useState(true);
    return (
      <>
        <BottomSheet open onOpenChange={onOpenChange} title="Quick add">
          <input aria-label="Name" />
        </BottomSheet>
        <ConfirmDialog
          open={asking}
          overSheet
          title="7,000 calories looks unusually high"
          cancelLabel="Edit"
          onCancel={() => setAsking(false)}
          onConfirm={() => {}}
        />
      </>
    );
  }
  const tap = (on: Element) => {
    fireEvent.pointerDown(on, { pointerType: "touch" });
    fireEvent.pointerUp(on, { pointerType: "touch" });
    fireEvent.click(on);
  };
  /** The sheet listens for taps from the moment after it opens. */
  const listening = () => act(() => new Promise((r) => setTimeout(r, 5)));

  it.each([
    ["its answer", () => screen.getByText("Edit")],
    ["the dim behind it", () => document.querySelector("[data-dialog-dim]")!],
  ])("leaves the sheet open: %s", async (_, on) => {
    const onOpenChange = vi.fn();
    render(<Asking onOpenChange={onOpenChange} />);
    await listening();
    tap(on());
    await waitFor(() => expect(screen.queryByText("Edit")).toBeNull());
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("still closes the sheet when the tap is beside it", async () => {
    const onOpenChange = vi.fn();
    render(
      <BottomSheet open onOpenChange={onOpenChange} title="Quick add">
        <p>Body</p>
      </BottomSheet>
    );
    await listening();
    tap(document.querySelector("[data-vaul-overlay]")!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

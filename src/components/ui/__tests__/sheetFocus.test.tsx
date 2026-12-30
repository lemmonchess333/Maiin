/**
 * Where focus goes as a sheet or a dialog opens and closes. VoiceOver and
 * the keyboard follow focus: left on the button behind a sheet, the sheet
 * was never read out and Tab went on through the page under it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState, type ReactNode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { BottomSheet } from "../BottomSheet";
import { Dialog } from "../Dialog";
import { ConfirmDialog } from "../ConfirmDialog";

const pressed = { isActive: false };
beforeEach(() => {
  pressed.isActive = false;
  Object.defineProperty(navigator, "userActivation", {
    configurable: true,
    value: pressed,
  });
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

const button = (name: string) => screen.getByRole("button", { name });
/** By words: an open sheet takes the page behind it out of the roles. */
const words = (text: string) => screen.getByText(text);

/** The end of a closed sheet's way out, which jsdom plays none of. Then
 *  the sheet is off the page and focus has been given back. */
async function gone(name: string) {
  for (const el of document.querySelectorAll('[data-state="closed"]')) {
    const { animationName } = getComputedStyle(el);
    act(() => {
      el.dispatchEvent(
        Object.assign(new Event("animationend"), { animationName })
      );
    });
  }
  await act(() => new Promise((done) => setTimeout(done, 20)));
  expect(screen.queryByRole("dialog", { name })).toBeNull();
}

function Page({
  children,
  title = "Quick start",
  before,
}: {
  children?: (close: () => void) => ReactNode;
  title?: string;
  before?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <main>
      <h1>Train</h1>
      {before}
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <button type="button">After</button>
      <BottomSheet open={open} onOpenChange={setOpen} title={title}>
        {children?.(() => setOpen(false)) ?? (
          <button type="button">Empty workout</button>
        )}
      </BottomSheet>
    </main>
  );
}

function press(el: HTMLElement) {
  act(() => el.focus());
  fireEvent.click(el);
}

describe("a sheet", () => {
  it("takes focus to its name, scrolling nothing", () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    render(<Page />);
    press(button("Open"));
    const name = screen.getByRole("heading", { name: "Quick start" });
    expect(document.activeElement).toBe(name);
    // Not a stop for Tab, which goes on to the sheet's own controls.
    expect(name.tabIndex).toBe(-1);
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it("gives focus back to what opened it", async () => {
    render(<Page />);
    press(button("Open"));
    fireEvent.click(button("Close sheet"));
    await gone("Quick start");
    expect(document.activeElement).toBe(button("Open"));
  });

  it("leaves focus in a field of its own that asked for it", async () => {
    render(
      <Page title="Quick add">
        {() => (
          <input
            aria-label="Calories"
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the field a sheet opens on, as Quick add's
            autoFocus
          />
        )}
      </Page>
    );
    press(button("Open"));
    expect(document.activeElement).toBe(screen.getByLabelText("Calories"));
    fireEvent.click(button("Close sheet"));
    await gone("Quick add");
    expect(document.activeElement).toBe(button("Open"));
  });

  it("goes to the row beside, once the row that opened it is deleted", async () => {
    function List() {
      const [rows, setRows] = useState(["Oats", "Rice", "Eggs"]);
      const [row, setRow] = useState<string | null>(null);
      return (
        <main>
          <h1>Food</h1>
          {rows.map((r) => (
            <button key={r} type="button" onClick={() => setRow(r)}>
              {r}
            </button>
          ))}
          <BottomSheet
            open={row !== null}
            onOpenChange={(o) => !o && setRow(null)}
            title="Meal"
          >
            <button
              type="button"
              onClick={() => {
                setRows((all) => all.filter((r) => r !== row));
                setRow(null);
              }}
            >
              Delete
            </button>
          </BottomSheet>
        </main>
      );
    }
    render(<List />);
    press(button("Rice"));
    press(button("Delete"));
    await gone("Meal");
    expect(document.activeElement).toBe(button("Eggs"));
  });

  it("finds its way back through the sheet that opened it", async () => {
    function Two() {
      const [at, setAt] = useState<"first" | "second" | null>(null);
      return (
        <main>
          <h1>Train</h1>
          <button type="button" onClick={() => setAt("first")}>
            Open
          </button>
          <BottomSheet
            open={at === "first"}
            onOpenChange={(o) => !o && setAt(null)}
            title="Pick a template"
          >
            <button type="button" onClick={() => setAt("second")}>
              Strength block
            </button>
          </BottomSheet>
          <BottomSheet
            open={at === "second"}
            onOpenChange={(o) => !o && setAt(null)}
            title="New circle"
          >
            <p>Form</p>
          </BottomSheet>
        </main>
      );
    }
    render(<Two />);
    press(button("Open"));
    press(button("Strength block"));
    await gone("Pick a template");
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "New circle" })
    );
    fireEvent.click(button("Close sheet"));
    await gone("New circle");
    expect(document.activeElement).toBe(button("Open"));
  });

  it.each([
    ["loses focus as it goes busy, as in Chrome", true],
    ["keeps it, as in Safari", false],
  ])("goes back to a button that reads first, which %s", async (_, blurs) => {
    const weight = (state: "closed" | "reading" | "read" | "open") => (
      <main>
        <h1>Food</h1>
        <button type="button" disabled={state === "reading"}>
          Weigh in
        </button>
        <BottomSheet
          open={state === "open"}
          onOpenChange={() => {}}
          title="Log weight"
        >
          <button type="button">Save</button>
        </BottomSheet>
      </main>
    );
    const { rerender } = render(weight("closed"));
    pressed.isActive = true;
    const opener = button("Weigh in");
    press(opener);
    // First: jsdom takes focus from no button that is already disabled.
    if (blurs) act(() => opener.blur());
    rerender(weight("reading"));
    // Read, and then the sheet's own code is still to come.
    rerender(weight("read"));
    rerender(weight("open"));
    expect(words("Log weight")).toHaveFocus();
    rerender(weight("closed"));
    await gone("Log weight");
    expect(opener).toHaveFocus();
  });

  it("does not bring the keyboard back up for a field behind it", async () => {
    render(<Page before={<input aria-label="Search" />} />);
    // On an iPhone a tap on a button leaves focus in the field.
    act(() => screen.getByLabelText("Search").focus());
    fireEvent.click(button("Open"));
    fireEvent.click(button("Close sheet"));
    await gone("Quick start");
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Train" })
    );
  });

  it("goes to the page's heading when nobody opened it, and leaves a finger's tap alone", async () => {
    const view = render(<Page />);
    fireEvent.click(button("Open"));
    fireEvent.click(button("Close sheet"));
    await gone("Quick start");
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Train" })
    );
    view.unmount();

    // A finger's tap focuses nothing, and a ring would show on whatever a
    // script then focused.
    pressed.isActive = true;
    render(<Page />);
    fireEvent.click(button("Open"));
    fireEvent.click(button("Close sheet"));
    await gone("Quick start");
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves focus to the next page when it closes by going there", async () => {
    render(
      <Page>
        {(close) => (
          <button
            type="button"
            onClick={() => {
              window.history.pushState(null, "", "/empty-workout");
              close();
            }}
          >
            Empty workout
          </button>
        )}
      </Page>
    );
    press(button("Open"));
    press(button("Empty workout"));
    await gone("Quick start");
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves focus where something else has put it", async () => {
    render(
      <Page>
        {(close) => (
          <button
            type="button"
            onClick={() => {
              close();
              setTimeout(() => words("After").focus(), 0);
            }}
          >
            Done
          </button>
        )}
      </Page>
    );
    press(button("Open"));
    press(button("Done"));
    await gone("Quick start");
    expect(document.activeElement).toBe(button("After"));
  });
});

describe("a question over a sheet", () => {
  function Editor({ onClose }: { onClose: () => void }) {
    const [asking, setAsking] = useState(false);
    return (
      <>
        <BottomSheet open onOpenChange={onClose} title="Edit post">
          <button type="button" onClick={() => setAsking(true)}>
            Discard
          </button>
        </BottomSheet>
        <ConfirmDialog
          open={asking}
          title="Discard your changes?"
          confirmLabel="Discard changes"
          onConfirm={() => {}}
          onCancel={() => setAsking(false)}
          overSheet
        />
      </>
    );
  }

  it("keeps the focus it takes, though the sheet has a trap of its own", () => {
    render(<Editor onClose={() => {}} />);
    press(button("Discard"));
    expect(document.activeElement).toBe(button("Cancel"));
  });

  it("answers Escape alone, and gives focus back into the sheet", async () => {
    const onClose = vi.fn();
    render(<Editor onClose={onClose} />);
    press(button("Discard"));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByText("Discard your changes?")).toBeNull()
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button("Discard"));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});

describe("a dialog", () => {
  function Ask({ onOuter = () => {} }: { onOuter?: () => void }) {
    const [open, setOpen] = useState(false);
    const [inner, setInner] = useState(false);
    return (
      <main>
        <h1>Settings</h1>
        <input aria-label="Weight" />
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
        <Dialog
          open={open}
          onClose={() => {
            onOuter();
            setOpen(false);
          }}
          title="Your plan"
        >
          <button type="button" onClick={() => setInner(true)}>
            Change
          </button>
        </Dialog>
        <Dialog open={inner} onClose={() => setInner(false)} title="Sure?">
          <button type="button">Yes</button>
        </Dialog>
      </main>
    );
  }

  it("gives focus back without scrolling the page to it", () => {
    render(<Ask />);
    press(button("Open"));
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.activeElement).toBe(button("Open"));
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it("goes back to the field a question interrupted", () => {
    render(<Ask />);
    const field = screen.getByLabelText("Weight");
    act(() => field.focus());
    fireEvent.click(words("Open"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.activeElement).toBe(field);
  });

  it("leaves Escape to the one opened over it", () => {
    const onOuter = vi.fn();
    render(<Ask onOuter={onOuter} />);
    press(button("Open"));
    press(button("Change"));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onOuter).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button("Change"));
  });
});

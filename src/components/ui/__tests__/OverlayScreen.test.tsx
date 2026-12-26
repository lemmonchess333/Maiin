import { useState } from "react";
import { AnimatePresence } from "framer-motion";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import OverlayScreen from "../OverlayScreen";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Host() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <AnimatePresence>
        {open && (
          <OverlayScreen labelledBy="t" onClose={() => setOpen(false)} lit>
            <h1 id="t">A screen</h1>
            <button onClick={() => setOpen(false)}>Close</button>
          </OverlayScreen>
        )}
      </AnimatePresence>
    </>
  );
}

describe("OverlayScreen", () => {
  it("is a dialog named by its heading, holds the page still, and hands focus back", async () => {
    render(<Host />);
    const opener = screen.getByRole("button", { name: "Open" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "A screen" });
    expect(dialog).toHaveFocus();
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(document, { key: "Escape" });
    // Leaving: the page behind is itself again at once, and the screen goes
    // once its exit has played.
    expect(document.body.style.overflow).toBe("");
    expect(opener).toHaveFocus();
    await act(() => new Promise((resolve) => setTimeout(resolve, 220)));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

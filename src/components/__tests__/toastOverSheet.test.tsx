/**
 * A toast over an open bottom sheet (owner's recording, 29 November 2026).
 *
 * "Logged Heavy cream · Undo" sat over the open meal sheet, exactly over
 * its Delete button. The sheet is modal, so the page under it takes no
 * pointer (body pointer-events: none) and the toast inherited that: a tap
 * on its Undo went through to Delete, and the food was deleted. Measured
 * in WebKitGTK on main, the element under the toast's Undo was the
 * sheet's Delete. Now a toast takes its own taps, and while a sheet is
 * open it stands above the sheet's top edge.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";

const toaster = vi.hoisted(() => ({
  props: null as Record<string, unknown> | null,
}));
vi.mock("sonner", () => ({
  Toaster: (props: Record<string, unknown>) => {
    toaster.props = props;
    return null;
  },
}));

import { ToastProvider } from "@/components/ToastProvider";
import {
  openSheetClearance,
  RUN_CONTROLS_VAR,
  SHEET_CLEARANCE_VAR,
} from "@/lib/toastClearance";

/** A sheet as vaul draws one, resting `top` px from the screen's top. */
function sheet(top: number, state: "open" | "closed" = "open") {
  const el = document.createElement("div");
  el.setAttribute("data-vaul-drawer", "");
  el.setAttribute("data-state", state);
  Object.defineProperty(el, "offsetTop", { configurable: true, value: top });
  return el;
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("how far above the screen's bottom an open sheet stands", () => {
  it("is the highest open sheet's top edge, from the bottom", () => {
    document.body.append(sheet(177), sheet(400));
    expect(openSheetClearance(document, 844)).toBe(667);
  });

  it("is nothing with no sheet open, or one closing", () => {
    expect(openSheetClearance(document, 844)).toBe(0);
    document.body.append(sheet(177, "closed"));
    expect(openSheetClearance(document, 844)).toBe(0);
  });
});

describe("the toasts while a sheet is open", () => {
  it("stand above the sheet, and above the tab bar with none open", async () => {
    const { container } = render(<ToastProvider />);
    for (const key of ["offset", "mobileOffset"]) {
      const bottom = (toaster.props?.[key] as { bottom: string }).bottom;
      // The higher of the tab bar's clearance and the sheet's.
      expect(bottom, key).toMatch(/^max\(/);
      expect(bottom, key).toContain("80px");
      expect(bottom, key).toContain(`var(${SHEET_CLEARANCE_VAR}, 0px)`);
      // And clear of a live run's buttons, which are no sheet.
      expect(bottom, key).toContain(`var(${RUN_CONTROLS_VAR}, 0px)`);
    }
    const host = container.firstElementChild as HTMLElement;
    expect(host.style.getPropertyValue(SHEET_CLEARANCE_VAR)).toBe("");
    const open = sheet(window.innerHeight - 600);
    document.body.append(open);
    await waitFor(() =>
      expect(host.style.getPropertyValue(SHEET_CLEARANCE_VAR)).toBe("600px")
    );
    // Never on the root, where the whole page would inherit it: writing it
    // there restyled every element as each sheet opened and closed.
    expect(
      document.documentElement.style.getPropertyValue(SHEET_CLEARANCE_VAR)
    ).toBe("");
    open.setAttribute("data-state", "closed");
    await waitFor(() =>
      expect(host.style.getPropertyValue(SHEET_CLEARANCE_VAR)).toBe("")
    );
  });

  it("take their own taps, though the page under a sheet takes none", () => {
    const { container } = render(<ToastProvider />);
    const css = container.querySelector("style")?.textContent ?? "";
    expect(css).toMatch(
      /\[data-sonner-toast\]:not\(\[data-visible="false"\]\)\s*\{\s*pointer-events:\s*auto !important;/
    );
  });
});

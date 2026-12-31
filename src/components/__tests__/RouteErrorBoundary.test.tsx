import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/errorReporting", () => ({ captureError: vi.fn() }));

import RouteErrorBoundary from "../RouteErrorBoundary";

let broken: Error | null;
const reload = vi.fn();
function Screen() {
  if (broken) throw broken;
  return <p>The run</p>;
}
const tryAgain = () =>
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

beforeEach(() => {
  reload.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("location", { ...window.location, reload });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a screen that broke", () => {
  it("is drawn again on Try again", () => {
    broken = new Error("once");
    render(
      <RouteErrorBoundary>
        <Screen />
      </RouteErrorBoundary>
    );
    broken = null;
    tryAgain();
    expect(screen.getByText("The run")).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it("starts the app again when it breaks a second time", () => {
    broken = new Error("always");
    render(
      <RouteErrorBoundary>
        <Screen />
      </RouteErrorBoundary>
    );
    tryAgain();
    expect(reload).not.toHaveBeenCalled();
    tryAgain();
    expect(reload).toHaveBeenCalledOnce();
  });

  /* React keeps a lazy screen's failed fetch for good: drawing it again
     could only show the same card. */
  it("starts the app again at once when its code did not arrive", () => {
    broken = new TypeError("Importing a module script failed.");
    render(
      <RouteErrorBoundary>
        <Screen />
      </RouteErrorBoundary>
    );
    tryAgain();
    expect(reload).toHaveBeenCalledOnce();
  });

  it("starts the app again at Home on Go home", () => {
    const replaceState = vi.spyOn(window.history, "replaceState");
    broken = new Error("always");
    render(
      <RouteErrorBoundary>
        <Screen />
      </RouteErrorBoundary>
    );
    fireEvent.click(screen.getByRole("button", { name: "Go home" }));
    expect(replaceState).toHaveBeenCalledWith(
      null,
      "",
      import.meta.env.BASE_URL
    );
    expect(reload).toHaveBeenCalledOnce();
  });
});

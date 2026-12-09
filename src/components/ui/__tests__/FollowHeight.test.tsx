/**
 * A box whose height follows its content as it changes in place.
 *
 * jsdom lays nothing out and has no ResizeObserver, so the box shows its
 * content and never clips it; with one, a change of the content's height
 * clips the box while it moves, and the first reading moves nothing.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import FollowHeight from "../FollowHeight";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("FollowHeight", () => {
  it("shows its content, unclipped, where nothing can be measured", () => {
    render(
      <FollowHeight className="space-y-2">
        <p>Tuesday</p>
      </FollowHeight>
    );
    const content = screen.getByText("Tuesday").parentElement!;
    expect(content).toHaveClass("flow-root", "space-y-2");
    expect(content.parentElement!.style.overflow).toBe("");
  });

  it("clips while the content's height changes, not at its first reading", () => {
    let notify: () => void = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe() {}
        disconnect() {}
      }
    );
    render(
      <FollowHeight>
        <p>Tuesday</p>
      </FollowHeight>
    );
    const content = screen.getByText("Tuesday").parentElement!;
    const box = content.parentElement!;
    let height = 80;
    Object.defineProperty(content, "offsetHeight", { get: () => height });
    act(() => notify());
    expect(box.style.overflow).toBe("");
    height = 180;
    act(() => notify());
    expect(box.style.overflow).toBe("hidden");
  });
});

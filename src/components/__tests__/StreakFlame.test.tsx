/**
 * Home's streak pill at no streak: the flame unlit and 0, once the record
 * says so. It drew nothing, inside a button that was there all along.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ loading: false, loadFailed: false }));
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({ loading: h.loading, loadFailed: h.loadFailed }),
}));

import { StreakFlame } from "../StreakFlame";

beforeEach(() => {
  h.loading = false;
  h.loadFailed = false;
});
afterEach(cleanup);

describe("StreakFlame", () => {
  it("draws the flame unlit at 0: a grey flame, no tier colour", () => {
    const { container } = render(<StreakFlame streak={0} />);
    expect(screen.getByText("0")).toBeInTheDocument();
    expect(container.querySelector("linearGradient")).toBeNull();
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{6}/i);
  });

  it.each(["loading", "loadFailed"] as const)(
    "draws nothing while the count is not this person's (%s)",
    (state) => {
      h[state] = true;
      const { container } = render(<StreakFlame streak={0} />);
      expect(container).toBeEmptyDOMElement();
    }
  );

  it("lights it from day one, at the size of the unlit one", () => {
    const { container, rerender } = render(<StreakFlame streak={0} />);
    const box = () => {
      const svg = container.querySelector("svg")!;
      return ["viewBox", "width", "height"].map((a) => svg.getAttribute(a));
    };
    const unlit = box();
    rerender(<StreakFlame streak={1} />);
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(container.querySelectorAll("linearGradient")).toHaveLength(2);
    expect(box()).toEqual(unlit);
  });
});

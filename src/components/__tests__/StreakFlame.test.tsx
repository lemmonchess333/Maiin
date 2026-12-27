/**
 * Home's streak pill at no streak: the flame unlit, once the record says so.
 * It drew nothing, inside a button that was there all along, and then a 0,
 * which the morning after one missed day was not even true.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({
  loading: false,
  loadFailed: false,
  pickUp: null as { was: number; will: number } | null,
}));
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({
    loading: h.loading,
    loadFailed: h.loadFailed,
    pickUp: h.pickUp,
  }),
}));

import { StreakFlame } from "../StreakFlame";

beforeEach(() => {
  h.loading = false;
  h.loadFailed = false;
  h.pickUp = null;
});
afterEach(cleanup);

describe("StreakFlame", () => {
  const unlit = (container: HTMLElement) => {
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.querySelector("linearGradient")).toBeNull();
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{6}/i);
  };

  it("draws the flame unlit with no streak: grey, and no number", () => {
    const { container } = render(<StreakFlame streak={0} />);
    unlit(container);
    expect(container).toHaveTextContent(/^$/);
  });

  it("keeps the number beside it while today can keep the streak", () => {
    h.pickUp = { was: 12, will: 14 };
    const { container } = render(<StreakFlame streak={0} />);
    unlit(container);
    expect(container).toHaveTextContent(/^12$/);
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

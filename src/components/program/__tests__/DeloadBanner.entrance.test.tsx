// @vitest-environment jsdom
/**
 * How the lighter-week banner arrives.
 *
 * A lighter week already under way is the plan's own state, known when
 * the page first draws, so its banner is drawn open. It used to open from
 * a height of nothing on every load, sliding the day's exercises down a
 * quarter of a second after they appeared. The offer waits on the week's
 * performance figures and keeps its opening, the first time in a week.
 * One this phone drew earlier in the week is on screen from the first
 * draw (`lighterWeekOfferMemory`), and is drawn open too.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

const seen = vi.hoisted(() => ({ initial: [] as unknown[] }));

// The real element, with the entrance each banner was given kept.
vi.mock("framer-motion", () => ({
  m: {
    div: ({
      initial,
      animate: _animate,
      exit: _exit,
      transition: _transition,
      ...rest
    }: Record<string, unknown>) => {
      seen.initial.push(initial);
      return <div {...rest} />;
    },
  },
  AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => false,
}));

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import DeloadBanner from "../DeloadBanner";

beforeEach(() => {
  seen.initial = [];
  localStorage.clear();
});

describe("DeloadBanner's entrance", () => {
  it("draws a lighter week already under way open, with no opening", () => {
    render(<DeloadBanner visible={false} weekKey="w14" deloadActive />);
    expect(screen.getByText("Lighter week")).toBeInTheDocument();
    expect(seen.initial.at(-1)).toBe(false);
  });

  it("still opens the offer, which is not known when the page first draws", () => {
    const { rerender } = render(<DeloadBanner visible={false} weekKey="w14" />);
    expect(seen.initial).toHaveLength(0);
    rerender(<DeloadBanner visible weekKey="w14" />);
    expect(screen.getByText("Consider a lighter week")).toBeInTheDocument();
    expect(seen.initial.at(-1)).toEqual({ opacity: 0, y: -8, height: 0 });
  });

  it("draws an offer this phone drew earlier in the week open, with its sentence", () => {
    render(
      <DeloadBanner
        visible
        drawnBefore
        weekKey="w14"
        reason="A lighter week halves your sets, at the same weights."
        onApply={async () => true}
      />
    );
    expect(screen.getByText("Consider a lighter week")).toBeInTheDocument();
    expect(
      screen.getByText("A lighter week halves your sets, at the same weights.")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Take a lighter week" })
    ).toBeInTheDocument();
    expect(seen.initial.at(-1)).toBe(false);
  });

  it("opens the week's first offer where it mounts with the week's figures", () => {
    // The Run tab mounts the banner when the offer arrives.
    render(<DeloadBanner visible weekKey="w14" />);
    expect(seen.initial.at(-1)).toEqual({ opacity: 0, y: -8, height: 0 });
  });

  it("opens an offer that was not on screen at the first draw, drawn before or not", () => {
    // Remembered, but the week's figures said no and then yes: this one
    // arrives under a list already drawn, as a first offer does.
    const { rerender } = render(
      <DeloadBanner visible={false} drawnBefore weekKey="w14" />
    );
    expect(seen.initial).toHaveLength(0);
    rerender(<DeloadBanner visible drawnBefore weekKey="w14" />);
    expect(seen.initial.at(-1)).toEqual({ opacity: 0, y: -8, height: 0 });
  });

  it("draws nothing for a dismissed offer, drawn before or not", () => {
    render(<DeloadBanner visible drawnBefore dismissed weekKey="w14" />);
    expect(screen.queryByText("Consider a lighter week")).toBeNull();
  });
});

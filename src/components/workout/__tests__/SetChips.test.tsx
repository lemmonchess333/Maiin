import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const reducedMotionMock = vi.hoisted(() => ({ current: false }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reducedMotionMock.current,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import SetChips from "../SetChips";

const SETS = [
  { type: "working", completed: false },
  { type: "working", completed: false },
  { type: "working", completed: false },
];

afterEach(() => {
  cleanup();
  reducedMotionMock.current = false;
});

describe("SetChips — active set pill glide", () => {
  it("renders a gliding active pill on the current set and moves it when current changes", () => {
    const { rerender } = render(
      <SetChips
        sets={SETS}
        current={0}
        names={["Set 1", "Set 2", "Set 3"]}
        labels={["60×8", "60×8", "60×8"]}
        bests={new Set()}
        warmupsFolded={null}
        onToggleWarmups={vi.fn()}
        onSelect={vi.fn()}
        onEdit={vi.fn()}
        onAdd={vi.fn()}
      />
    );

    const set1 = screen.getByRole("button", { name: "Set 1, 60×8" });
    const set2 = screen.getByRole("button", { name: "Set 2, 60×8" });
    expect(set1.querySelector("[data-set-active-pill]")).not.toBeNull();
    expect(set2.querySelector("[data-set-active-pill]")).toBeNull();

    rerender(
      <SetChips
        sets={SETS}
        current={1}
        names={["Set 1", "Set 2", "Set 3"]}
        labels={["60×8", "60×8", "60×8"]}
        bests={new Set()}
        warmupsFolded={null}
        onToggleWarmups={vi.fn()}
        onSelect={vi.fn()}
        onEdit={vi.fn()}
        onAdd={vi.fn()}
      />
    );
    expect(set1.querySelector("[data-set-active-pill]")).toBeNull();
    expect(set2.querySelector("[data-set-active-pill]")).not.toBeNull();
  });

  it("falls back to static bg-foreground fill under Reduce Motion", () => {
    reducedMotionMock.current = true;
    render(
      <SetChips
        sets={SETS}
        current={0}
        names={["Set 1", "Set 2", "Set 3"]}
        labels={["60×8", "60×8", "60×8"]}
        bests={new Set()}
        warmupsFolded={null}
        onToggleWarmups={vi.fn()}
        onSelect={vi.fn()}
        onEdit={vi.fn()}
        onAdd={vi.fn()}
      />
    );

    const set1 = screen.getByRole("button", { name: "Set 1, 60×8" });
    expect(set1.querySelector("[data-set-active-pill]")).toBeNull();
    expect(set1.className).toContain("bg-foreground");
  });
});

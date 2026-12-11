import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const reducedMotionMock = vi.hoisted(() => ({ current: false }));
const animateSpy = vi.hoisted(() =>
  vi.fn((..._args: unknown[]) => ({ stop: vi.fn() }))
);
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reducedMotionMock.current,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("framer-motion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("framer-motion")>();
  return {
    ...actual,
    animate: animateSpy,
  };
});

import SetChips from "../SetChips";
import { SPRING_SNAP } from "@/lib/motion";

const SETS = [
  { type: "working", completed: false },
  { type: "working", completed: false },
  { type: "working", completed: false },
];

afterEach(() => {
  cleanup();
  reducedMotionMock.current = false;
  animateSpy.mockClear();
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

  it("FLIP-glides the active pill on GPU transforms with SPRING_SNAP without domMax layoutId", () => {
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.tagName === "OL") {
          return {
            left: 10,
            top: 0,
            right: 300,
            bottom: 44,
            width: 290,
            height: 44,
            x: 10,
            y: 0,
            toJSON: () => ({}),
          };
        }
        if (this.hasAttribute("data-set-active-pill")) {
          const chipIdx = Number(
            this.closest("[data-chip]")?.getAttribute("data-chip") ?? "0"
          );
          const left = 10 + chipIdx * 80;
          const width = chipIdx === 0 ? 70 : 80;
          return {
            left,
            top: 0,
            right: left + width,
            bottom: 44,
            width,
            height: 44,
            x: left,
            y: 0,
            toJSON: () => ({}),
          };
        }
        return {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        };
      });

    try {
      const { rerender } = render(
        <SetChips
          sets={SETS}
          current={0}
          names={["Set 1", "Set 2", "Set 3"]}
          labels={["60×8", "100×8", "100×8"]}
          bests={new Set()}
          warmupsFolded={null}
          onToggleWarmups={vi.fn()}
          onSelect={vi.fn()}
          onEdit={vi.fn()}
          onAdd={vi.fn()}
        />
      );
      expect(animateSpy).not.toHaveBeenCalled();

      rerender(
        <SetChips
          sets={SETS}
          current={1}
          names={["Set 1", "Set 2", "Set 3"]}
          labels={["60×8", "100×8", "100×8"]}
          bests={new Set()}
          warmupsFolded={null}
          onToggleWarmups={vi.fn()}
          onSelect={vi.fn()}
          onEdit={vi.fn()}
          onAdd={vi.fn()}
        />
      );

      expect(animateSpy).toHaveBeenCalledTimes(1);
      const [, keyframes, transition] = animateSpy.mock.calls[0];
      expect(keyframes).toEqual({ x: [-80, 0], scaleX: [70 / 80, 1] });
      expect(transition).toEqual(SPRING_SNAP);
    } finally {
      rectSpy.mockRestore();
    }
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

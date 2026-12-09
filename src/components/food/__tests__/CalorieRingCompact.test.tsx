import { describe, it, expect, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import CalorieRing from "../CalorieRing";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

/**
 * The compact ring is Home's: the Food page's wheel at a smaller size, so
 * the two screens draw the same object. The box and the number step
 * down; the label keeps its 12px text, which is the floor.
 *
 * Food's own is 264px on the page since Food11 call 2. The 176px ring it
 * drew in its card until then went when the paywall's scan demo, its
 * last screen, took the page's wheel.
 */
describe("CalorieRing — the two sizes", () => {
  function draw(size?: "hero" | "compact") {
    render(
      <CalorieRing
        consumed={1285}
        target={2350}
        mode="left"
        onToggleMode={() => {}}
        trajectoryLabel={null}
        size={size}
      />
    );
    const ring = screen.getByRole("button");
    const [number, label] = Array.from(ring.querySelectorAll("p"));
    const out = {
      ring: ring.className,
      number: number.className,
      label: label.className,
    };
    cleanup();
    return out;
  }

  it("keeps the Food page's wheel as the default, its figure the largest text", () => {
    // 264px, the figure and caption sized from the ring so neither overflows at 2x text.
    const hero = draw();
    expect(hero.ring).toContain("w-[264px]");
    expect(hero.ring).toContain("max-w-full");
    expect(hero.number).toContain("var(--text-display)");
    expect(hero.label).toContain("text-sm");
  });

  it("draws Home's ring in fixed px with container-clamped text so 2x text never overflows", () => {
    const compact = draw("compact");
    expect(compact.ring).toContain("w-[104px]");
    expect(compact.ring).toContain("@container");
    expect(compact.ring).not.toContain("w-[264px]");
    expect(compact.number).toContain("var(--text-2xl)");
    expect(compact.label).toContain("11.5cqw");
  });
});

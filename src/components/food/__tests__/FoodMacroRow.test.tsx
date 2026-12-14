/**
 * FoodMacroRow: Food's protein, carbs and fat as one row with no boxes
 * (Food11 call 4), a sibling of the calorie wheel since the week strip
 * went between them.
 *
 * The lockstep with the wheel (one shared left and logged mode) is pinned
 * in `FoodHeroCard.test.tsx`, which draws the pair. This file holds what
 * is the row's alone.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";

import FoodMacroRow from "../FoodMacroRow";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";
import { setCalorieRingMode } from "@/hooks/useCalorieRingMode";
import { haptic } from "@/lib/haptic";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

const MODE_STORAGE_KEY = "tropos.food.calorieRingMode";

const dailyTargets = {
  finalTarget: 2000,
  protein: 150,
  carbs: 200,
  fat: 60,
} as unknown as EffectiveTargets;

const dailyTotals = { protein: 50, carbs: 80, fat: 20 };

function renderRow(drawIn = false) {
  return render(
    <FoodMacroRow
      dailyTargets={dailyTargets}
      dailyTotals={dailyTotals}
      drawIn={drawIn}
    />
  );
}

beforeEach(() => {
  window.localStorage.setItem(MODE_STORAGE_KEY, "left");
  setCalorieRingMode("left");
  vi.mocked(haptic).mockClear();
});

describe("FoodMacroRow — one row with no boxes", () => {
  it("draws protein, carbs and fat in the row form, outside any card", () => {
    // Three boxed tiles under the boxed ring were four of the twelve
    // boxes the first screen carried.
    const { container } = renderRow();
    const macros = Array.from(container.querySelectorAll("[data-macro]"));
    expect(macros.map((m) => m.getAttribute("data-macro"))).toEqual([
      "protein",
      "carbs",
      "fat",
    ]);
    for (const macro of macros) {
      expect(macro).toHaveClass("text-left");
      expect(macro.closest(".card-shadow")).toBeNull();
      expect(macro.closest(".bg-card")).toBeNull();
    }
    const grid = macros[0].parentElement!;
    expect(grid).toHaveClass("grid", "grid-cols-3");
    expect(macros.every((m) => m.parentElement === grid)).toBe(true);
  });

  it("stacks the three when the row is too narrow for them", () => {
    const { container } = renderRow();
    const grid = container.querySelector("[data-macro]")!.parentElement!;
    expect(grid).toHaveClass("@max-[14em]:grid-cols-1");
    expect(grid.parentElement).toHaveClass("@container");
  });
});

describe("FoodMacroRow — the wheel's mode, from the wheel's store", () => {
  it("reads what is left by default", () => {
    renderRow();
    expect(screen.getByRole("button", { name: /protein/i })).toHaveTextContent(
      /100g\s*left/
    );
  });

  it("a tap on any macro flips the stored mode for all three, showing each daily target with a tick", () => {
    renderRow();
    fireEvent.click(screen.getByRole("button", { name: /carbs/i }));
    expect(window.localStorage.getItem(MODE_STORAGE_KEY)).toBe("eaten");
    expect(haptic).toHaveBeenCalledWith("select");
    // The calorie wheel already states "kcal logged", so each macro surfaces
    // its daily target ("of Xg") just like Home's card instead of repeating
    // "logged" three more times.
    expect(screen.getByRole("button", { name: /protein/i })).toHaveTextContent(
      /50g\s*of 150g$/
    );
    expect(screen.getByRole("button", { name: /carbs/i })).toHaveTextContent(
      /80g\s*of 200g$/
    );
    expect(screen.getByRole("button", { name: /fat/i })).toHaveTextContent(
      /20g\s*of 60g$/
    );
  });

  it("follows a mode set elsewhere, as a tap on the wheel sets it", async () => {
    renderRow();
    act(() => setCalorieRingMode("eaten"));
    expect(
      await screen.findByRole("button", { name: /Protein 50g of 150g/i })
    ).toHaveTextContent(/50g\s*of 150g$/);
    expect(screen.getByRole("button", { name: /carbs/i })).toHaveTextContent(
      /80g\s*of 200g$/
    );
    expect(screen.getByRole("button", { name: /fat/i })).toHaveTextContent(
      /20g\s*of 60g$/
    );
  });

  it("falls back to 'logged' when a macro carries no target (infeasible split)", () => {
    setCalorieRingMode("eaten");
    render(
      <FoodMacroRow
        dailyTargets={
          {
            ...dailyTargets,
            protein: 0,
            carbs: 0,
            fat: 42,
            targetInfeasible: true,
          } as unknown as EffectiveTargets
        }
        dailyTotals={dailyTotals}
        drawIn={false}
      />
    );
    expect(screen.getByRole("button", { name: /protein/i })).toHaveTextContent(
      /50g\s*logged$/
    );
    expect(screen.getByRole("button", { name: /carbs/i })).toHaveTextContent(
      /80g\s*logged$/
    );
    expect(screen.getByRole("button", { name: /fat/i })).toHaveTextContent(
      /20g\s*of 42g$/
    );
  });

  it("renders each macro icon in its own macro colour, never monochrome foreground text", () => {
    const { container } = renderRow();
    const icons = Array.from(container.querySelectorAll("[data-macro] svg"));
    expect(icons).toHaveLength(3);
    for (const icon of icons) {
      const style = icon.getAttribute("style") ?? "";
      expect(style).toContain("color:");
      expect(style).not.toContain("--foreground");
    }
  });
});

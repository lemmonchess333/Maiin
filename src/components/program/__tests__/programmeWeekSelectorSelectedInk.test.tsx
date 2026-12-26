/**
 * The selected day's number is drawn in the ink made for its fill.
 *
 * The selected circle is filled with the page's ink: near-black on the
 * light theme and near-white on the dark one. Its number was a fixed
 * `text-white`, so on the dark theme the selected day was a blank white
 * circle. The page's own colour is the ink's pair in both.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ProgrammeWeekSelector from "@/components/program/ProgrammeWeekSelector";
import { doneDayFill } from "@/components/program/doneDayFill";
import type { ProgrammeWeekSelectorCell } from "@/components/program/ProgrammeWeekSelector";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

const cells: ProgrammeWeekSelectorCell[] = LETTERS.map((letter, i) => ({
  key: `2026-11-${String(30 + i).padStart(2, "0")}`,
  topLabel: letter,
  center: String(i + 1),
  bottomLabel: i === 5 ? "Long 10K" : "",
  status: i === 5 ? "upcoming" : "rest",
  isToday: i === 3,
}));

function selectedNumber(selectedKey: string) {
  render(
    <ProgrammeWeekSelector
      sport="run"
      ariaLabel="Run days"
      cells={cells}
      selectedKey={selectedKey}
      onSelect={vi.fn()}
    />
  );
  const tab = screen.getByRole("tab", { selected: true });
  const circle = tab.firstElementChild as HTMLElement;
  const number = circle.querySelector("span") as HTMLElement;
  return { circle, number };
}

describe("the selected day's number", () => {
  it.each([
    ["another day", cells[5].key],
    ["today", cells[3].key],
  ])("takes the selected fill's own ink when %s is selected", (_, key) => {
    const { circle, number } = selectedNumber(key);
    expect(circle.style.backgroundColor).toBe("hsl(var(--foreground))");
    expect(number.className.split(" ")).toContain("text-background");
    expect(number.className).not.toMatch(/\btext-white\b/);
  });
});

describe("a day done", () => {
  it.each([
    ["lift", "bg-lifting-fill"],
    ["run", "bg-running-fill"],
  ] as const)(
    "is filled in its sport under a white tick, as the week you are in draws it: %s",
    (sport, fill) => {
      render(
        <ProgrammeWeekSelector
          sport={sport}
          cells={[{ ...cells[0], status: "completed" }, ...cells.slice(1)]}
          selectedKey={cells[1].key}
          onSelect={vi.fn()}
        />
      );
      const circle = screen
        .getByRole("tab", { name: /completed/ })
        .querySelector<HTMLElement>("[data-day-done]")!;
      expect(circle).toHaveClass(
        ...doneDayFill({
          lift: sport === "lift",
          run: sport === "run",
        }).split(" ")
      );
      expect(circle).toHaveClass(fill, "text-white");
      // Nothing over the fill, and the tick takes the circle's white.
      expect(circle.style.backgroundColor).toBe("");
      expect(circle.querySelector("svg")!.getAttribute("class")).not.toMatch(
        /\btext-/
      );
    }
  );
});

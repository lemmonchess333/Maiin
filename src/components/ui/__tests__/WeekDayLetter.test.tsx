/**
 * A week row's day letter (owner, 28 November 2026: the days readable at
 * a glance). Home's week and Food's week both draw it, so today reads the
 * same on both.
 */
import { describe, it, expect } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import WeekDayLetter from "../WeekDayLetter";

describe("WeekDayLetter", () => {
  it("prints one letter at 14 px, grey for a day that is not today", () => {
    const { container } = render(
      <WeekDayLetter date={new Date(2026, 10, 23)} isToday={false} />
    );
    const letter = container.firstElementChild as HTMLElement;
    expect(letter).toHaveTextContent(/^M$/);
    expect(letter).toHaveClass("text-sm", "text-muted-foreground");
    expect(letter).not.toHaveAttribute("data-today-letter");
    cleanup();
  });

  it("sets today in a filled disc of the foreground colour, sized with the text", () => {
    const { container } = render(
      <WeekDayLetter date={new Date(2026, 10, 28)} isToday />
    );
    const letter = container.firstElementChild as HTMLElement;
    expect(letter).toHaveTextContent(/^S$/);
    expect(letter).toHaveAttribute("data-today-letter");
    expect(letter).toHaveClass(
      "bg-foreground",
      "text-background",
      "rounded-full",
      "aspect-square",
      "w-[1.75em]",
      "max-w-full"
    );
  });

  it("is the one letter both week rows draw", () => {
    for (const file of [
      "src/components/home/WeekStrip.tsx",
      "src/components/food/FoodWeekStrip.tsx",
    ]) {
      const src = readFileSync(resolve(__dirname, "../../../..", file), "utf8");
      expect(src, file).toContain("<WeekDayLetter");
      expect(src, file).not.toContain('format(date, "EEEEE")');
      expect(src, file).not.toContain('format(day.date, "EEEEE")');
    }
  });
});

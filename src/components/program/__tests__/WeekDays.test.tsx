/**
 * The seven tall days: each says what it is by its wash, its icon and its
 * word, and the chosen one by a plain outline that belongs to neither sport.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import WeekDays from "../WeekDays";
import type { DayType, ScheduleDay } from "@/lib/scheduleUtils";

afterEach(cleanup);

const TYPES: DayType[] = ["lift", "run", "rest", "both", "rest", "lift", "run"];
/** Monday first, as the callers order it. */
const week: ScheduleDay[] = TYPES.map((type, i) => ({
  day: (i + 1) % 7,
  type,
}));
const classes = (el: Element) => el.className.split(/\s+/);

describe("the week as seven tall days", () => {
  it("words each day in its colour's text step, not the identity", () => {
    render(<WeekDays week={week} onChoose={() => {}} />);
    const word = (name: string, text: string) =>
      // The face holds the colour, for its icon and its word alike.
      classes(
        within(screen.getByRole("button", { name })).getByText(text)
          .parentElement!
      );
    expect(word("Monday: Lift", "Lift")).toContain("text-lifting-strong");
    expect(word("Tuesday: Run", "Run")).toContain("text-running-strong");
    expect(word("Wednesday: Rest", "Rest")).toContain("text-muted-foreground");
    expect(word("Thursday: Both", "Both")).toContain("text-lifting-strong");
  });

  it("outlines the chosen day in the text colour, in its own place", () => {
    const { rerender } = render(
      <WeekDays week={week} chosen={3} onChoose={() => {}} />
    );
    const outline = screen.getByTestId("chosen-day");
    expect(classes(outline)).toContain("border-foreground");
    // Wednesday is the third day drawn.
    expect(outline.style.transform).toContain("calc(2 *");
    expect(screen.getByRole("button", { pressed: true })).toHaveAccessibleName(
      "Wednesday: Rest"
    );
    rerender(<WeekDays week={week} chosen={0} onChoose={() => {}} />);
    // The same outline moves: it glides, and never blinks out and in.
    expect(screen.getByTestId("chosen-day")).toBe(outline);
    expect(outline.style.transform).toContain("calc(6 *");
  });

  it("chooses a day, and none while it is held", () => {
    const onChoose = vi.fn();
    const { rerender } = render(<WeekDays week={week} onChoose={onChoose} />);
    fireEvent.click(screen.getByRole("button", { name: "Sunday: Run" }));
    expect(onChoose).toHaveBeenCalledWith(0);
    rerender(<WeekDays week={week} onChoose={onChoose} disabled />);
    for (const day of screen.getAllByRole("button")) expect(day).toBeDisabled();
  });

  it("read only, it is a list that outlines the days a change touches", () => {
    render(<WeekDays week={week} outlined={[2, 4]} />);
    expect(screen.queryByRole("button")).toBeNull();
    const days = within(
      screen.getByRole("list", { name: "Your new week" })
    ).getAllByRole("listitem");
    expect(days).toHaveLength(7);
    expect(
      days
        .filter((day) => within(day).queryByTestId("outlined-day"))
        .map((day) => day.querySelector(".sr-only")!.textContent)
    ).toEqual(["Tuesday: Run", "Thursday: Both"]);
  });
});

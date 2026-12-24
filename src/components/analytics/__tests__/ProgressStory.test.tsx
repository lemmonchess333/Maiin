/**
 * The story Progress opens with, drawn: its claim is the screen's largest
 * text, every number opens where it came from, and the picture says in
 * words what it shows.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import ProgressStory from "../ProgressStory";
import { progressStory, type StoryInput } from "@/lib/progressStory";
import {
  account,
  daysOn,
  lifted,
  ran,
  storyDay,
  type Sets,
} from "@/test/storyAccount";

afterEach(cleanup);

const THREE = [1, 3, 5];
const BASE: Sets = [
  ["Bench Press", 60, 8],
  ["Barbell Row", 50, 8],
];
const lifts = (now: Sets) => [
  ...daysOn(83, 28, THREE).map((n) => lifted(n, BASE)),
  ...daysOn(27, 0, THREE).map((n) => lifted(n, now)),
];

function draw(over: Partial<StoryInput>) {
  render(
    <MemoryRouter>
      <ProgressStory
        story={progressStory(account(over))!}
        units={{
          lift: "kg",
          distance: "km",
          bodyWeight: "kg",
          todayKey: storyDay(0),
        }}
        week={{ status: "loading" }}
        sessionsLink={{ to: "/history/sessions", returnTo: "/history" }}
      />
    </MemoryRouter>
  );
}

describe("ProgressStory", () => {
  it("leads with the claim, its word in the sport's colour", () => {
    draw({
      workouts: lifts([
        ["Bench Press", 65, 8],
        ["Barbell Row", 55, 8],
      ]),
    });
    const claim = screen.getByRole("heading", { level: 2 });
    expect(claim).toHaveTextContent("You’re stronger than a month ago");
    expect(claim.className).toMatch(/\btext-hero\b/);
    expect(within(claim).getByText("stronger").className).toMatch(/lifting/);
    expect(
      screen.getByRole("img", {
        name: /^The muscles the lifts that went up work/,
      })
    ).toBeInTheDocument();
    const [bench] = within(screen.getByRole("list")).getAllByRole("link");
    expect(bench).toHaveAttribute("href", "/history/exercise/Bench%20Press");
    // Read aloud, the arrow is a word.
    expect(bench).toHaveTextContent(/60 to 65 kg$/);
  });

  it("opens every session from the picture of weeks", () => {
    draw({ workouts: lifts(BASE) });
    const weeks = screen.getByRole("img", {
      name: /^Sessions a week, oldest first: (\d+, )+\d+$/,
    });
    expect(weeks.closest("a")).toHaveAttribute("href", "/history/sessions");
  });

  it("says a pace picture's two averages", () => {
    const easy = (from: number, to: number, pace: number) =>
      daysOn(from, to, THREE).map((n) => ran(n, 6, pace));
    draw({ runs: [...easy(83, 28, 370), ...easy(27, 0, 358)] });
    expect(
      screen.getByRole("img", {
        name: "24 easy runs, faster drawn higher: 6:10 /km on average, then 5:58 /km",
      })
    ).toBeInTheDocument();
  });

  it("marks the longest run and its day", () => {
    draw({
      runs: [
        ...daysOn(83, 9, [2]).map((n) => ran(n, 10, 370)),
        ran(3, 14, 375, { activityType: "long" }),
      ],
    });
    expect(
      screen.getByRole("img", {
        name: "Your last 12 runs by distance, the longest 14.0 km on 20 Dec",
      })
    ).toBeInTheDocument();
  });
});

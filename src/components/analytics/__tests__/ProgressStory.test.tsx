/**
 * The overview shows the comparison, links to the underlying sessions
 * and names what the muscle map represents.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import ProgressStory, { StoryRows } from "../ProgressStory";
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

const UNITS = {
  lift: "kg",
  distance: "km",
  bodyWeight: "kg",
  todayKey: storyDay(0),
} as const;

function draw(
  over: Partial<StoryInput>,
  state: { waiting?: boolean; waitsAsBody?: boolean; arrived?: boolean } = {}
) {
  const story = state.waiting ? null : progressStory(account(over));
  return render(
    <MemoryRouter>
      <ProgressStory
        story={story}
        units={UNITS}
        week={{ status: "loading" }}
        sessionsLink={{ to: "/history/sessions", returnTo: "/history" }}
        {...state}
      />
      {story && <StoryRows story={story} units={UNITS} />}
    </MemoryRouter>
  );
}

describe("ProgressStory", () => {
  it("leads with the actual lift count and labels the map", () => {
    draw({
      workouts: lifts([
        ["Bench Press", 65, 8],
        ["Barbell Row", 55, 8],
      ]),
    });
    const [claim, rows] = screen.getAllByRole("heading", { level: 2 });
    expect(rows).toHaveTextContent("What went up");
    expect(claim).toHaveTextContent("Last 4 weeks");
    const summary = screen.getByRole("region", { name: "Last 4 weeks" });
    expect(summary).toHaveTextContent("2 of 2 Lifts improved");
    expect(summary).not.toHaveTextContent(/stronger|further/i);
    expect(summary.querySelector(".text-h1")).toHaveTextContent("2 of 2");
    expect(summary.querySelector(".text-lifting-strong")).toBeNull();
    expect(
      screen.getByRole("img", {
        name: /^Muscles used by the lifts that improved/,
      })
    ).toBeInTheDocument();
    const [bench] = within(screen.getByRole("list")).getAllByRole("link");
    expect(bench).toHaveAttribute("href", "/history/exercise/Bench%20Press");
    // Read aloud, the arrow is a word.
    expect(bench).toHaveTextContent(/60 to 65 kg$/);
  });

  it("keeps the record distance and date beside the lift count, including its comparison link", () => {
    draw({
      workouts: lifts([
        ["Bench Press", 65, 8],
        ["Barbell Row", 55, 8],
      ]),
      runs: [
        ...daysOn(83, 9, [2]).map((n) => ran(n, 4.2, 370)),
        ran(3, 5, 375, { activityType: "long" }),
      ],
    });
    const summary = screen.getByRole("region", { name: "Last 4 weeks" });
    expect(summary).toHaveTextContent("2 of 2 Lifts improved");
    expect(summary).toHaveTextContent("5.0 km Longest run · 20 Dec");
    expect(screen.getByRole("link", { name: /Longest run/ })).toHaveAttribute(
      "href",
      "/run/run-3"
    );
  });

  it("keeps a first-session comparison distinct from a four-week result", () => {
    draw({
      workouts: [
        lifted(19, BASE),
        lifted(12, BASE),
        lifted(2, [
          ["Bench Press", 65, 8],
          ["Barbell Row", 55, 8],
        ]),
      ],
    });
    const summary = screen.getByRole("region", { name: "Highlights" });
    expect(summary).toHaveTextContent("2 of 2 Lifts improved since starting");
    expect(summary).not.toHaveTextContent("Last 4 weeks");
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

  it("waits with the body unlit in its place, and says nothing it might take back", () => {
    const { container } = draw({}, { waiting: true });
    expect(screen.getByRole("status")).toHaveAccessibleName("Loading");
    expect(screen.queryByRole("heading")).toBeNull();
    const front = screen.getByTestId("story-body-waiting-front");
    expect(front.querySelector('[data-tier]:not([data-tier=""])')).toBeNull();
    // The resting map uses the same layout as the result.
    expect(container.querySelector(".story-light")).toBeNull();
  });

  it("waits on a plain stage for someone whose story is a chart", () => {
    draw({}, { waiting: true, waitsAsBody: false });
    expect(screen.queryByTestId("story-body-waiting-front")).toBeNull();
  });

  it("lights the body over the unlit one as it arrives", () => {
    const up = {
      workouts: lifts([
        ["Bench Press", 65, 8],
        ["Barbell Row", 55, 8],
      ]),
    };
    const { container, unmount } = draw(up, { arrived: true });
    expect(screen.getByTestId("story-body-waiting-front")).toBeInTheDocument();
    expect(
      screen.getByTestId("story-body-front").closest(".part-in")
    ).not.toBeNull();
    expect(container.querySelector(".story-light")).toBeNull();
    // A return to the page, already read, stands as it is.
    unmount();
    const back = draw(up);
    expect(screen.queryByTestId("story-body-waiting-front")).toBeNull();
    expect(back.container.querySelector(".part-in")).toBeNull();
  });

  it("claims nothing when there is nothing it can say", () => {
    draw({});
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "Your training this month"
    );
    expect(screen.queryByRole("img")).toBeNull();
  });
});

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";
import { groupTextRe } from "@/test/localeGrouping";

const h = vi.hoisted(() => ({
  workouts: [] as unknown[],
  unit: "kg" as "kg" | "lbs",
  pro: true,
  track: vi.fn(),
}));
vi.mock("@/lib/subscription", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/subscription")>()),
  useSubscription: () => ({ isPro: h.pro }),
}));
vi.mock("@/lib/paywallAnalytics", () => ({ track: h.track }));
vi.mock("@/hooks/useWorkouts", () => ({
  useWorkouts: () => ({ workouts: h.workouts, loading: false }),
}));
vi.mock("@/hooks/useLiftUnit", () => ({ useLiftUnit: () => h.unit }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("framer-motion", () => {
  const div = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    m: { div, header: div },
    motion: { div },
    AnimatePresence: ({ children }: { children?: ReactNode }) => (
      <>{children}</>
    ),
    useReducedMotion: () => false,
  };
});
/* The chart as what it is given, with a button a session standing in for a
   finger on the line. */
vi.mock("@/components/analytics/ExerciseProgressChart", () => ({
  default: (props: {
    data: { id: string }[];
    onChoose: (index: number) => void;
  }) => (
    <>
      <output data-testid="exercise-chart">{JSON.stringify(props)}</output>
      {props.data.map((point, i) => (
        <button key={point.id} onClick={() => props.onChoose(i)}>
          {`point ${point.id}`}
        </button>
      ))}
    </>
  ),
}));

import ExerciseHistory from "../ExerciseHistory";

function session(
  id: string,
  daysAgo: number,
  weightKg: number,
  reps: number,
  count = 1,
  name = "Bench Press"
) {
  const date = addLocalDays(new Date(), -daysAgo);
  return {
    id,
    date: localDateString(date),
    createdAt: date,
    exercises: [
      {
        exerciseName: name,
        sets: Array.from({ length: count }, () => ({ weightKg, reps })),
      },
    ],
  };
}

beforeEach(() => {
  h.unit = "kg";
  h.pro = true;
  h.track.mockClear();
  seedMetricSessions();
});

function seedMetricSessions() {
  const repeated = session("volume", 2, 95, 2, 2);
  repeated.exercises.push({ ...repeated.exercises[0] });
  h.workouts = [
    session("old", 120, 100, 1),
    session("reps", 3, 90, 5),
    repeated,
    session("latest", 1, 82.5, 15),
  ];
}

async function open(name = "Bench Press") {
  render(
    <MemoryRouter
      initialEntries={[`/history/exercise/${encodeURIComponent(name)}`]}
    >
      <Routes>
        <Route path="/history/exercise/:name" element={<ExerciseHistory />} />
        <Route path="/upgrade" element={<p>Pro page</p>} />
      </Routes>
    </MemoryRouter>
  );
  await screen.findByTestId("exercise-chart");
}
function chart() {
  return JSON.parse(screen.getByTestId("exercise-chart").textContent ?? "{}");
}
/** The row under the chart holds the all-time bests, and picks what the
 *  chart draws. */
const METRIC_NAME = {
  "1RM": /^Best est\. max /,
  "Max weight": /^Heaviest /,
  Volume: /^Most volume /,
};
function select(metric: keyof typeof METRIC_NAME) {
  fireEvent.click(screen.getByRole("radio", { name: METRIC_NAME[metric] }));
}

describe("charts older than 3 months are Pro (whole-app grill Q84)", () => {
  it("a free account's long ranges carry a lock and open Pro, not the chart", async () => {
    h.pro = false;
    await open();
    for (const range of ["6M", "1Y", "All"]) {
      expect(
        screen.getByRole("radio", { name: `${range}, Pro` })
      ).toBeInTheDocument();
    }
    expect(screen.getByRole("radio", { name: "3M" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "All, Pro" }));
    expect(h.track).toHaveBeenCalledWith("paywall_cta_clicked", {
      source: "history",
    });
    expect(await screen.findByText("Pro page")).toBeInTheDocument();
  });

  it("Pro sees every range with no lock", async () => {
    await open();
    expect(screen.getByRole("radio", { name: "All" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /, Pro$/ })).toBeNull();
  });
});

describe("exercise chart metric records", () => {
  it("keeps a weight best outside the selected range in the record comparison", async () => {
    await open();
    select("Max weight");
    expect(chart().data.map((p: { isPR: boolean }) => p.isPR)).toEqual([
      false,
      false,
      false,
    ]);
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(chart().data.map((p: { isPR: boolean }) => p.isPR)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it("counts every matching exercise entry and marks the one volume best apart from estimated strength", async () => {
    await open();
    select("Volume");
    expect(chart().data.map((p: { value: number }) => p.value)).toEqual([
      450, 760, 1237.5,
    ]);
    // One gold point, on the best that stands: a session that was the best
    // on its day and has been passed since is not one.
    expect(chart().data.map((p: { isPR: boolean }) => p.isPR)).toEqual([
      false,
      false,
      true,
    ]);
    select("1RM");
    expect(chart().data.map((p: { isPR: boolean }) => p.isPR)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("keeps fractional loads and the same record decisions in pounds", async () => {
    h.unit = "lbs";
    await open();
    select("Max weight");
    expect(chart().data.at(-1).value).toBe(181.9);
    expect(chart().unit).toBe("lb");
    expect(chart().data.every((p: { isPR: boolean }) => !p.isPR)).toBe(true);
  });

  it("records bodyweight reps and does not award a record for zero added-load volume", async () => {
    h.workouts = [
      session("old", 120, 0, 8, 1, "Push-Ups"),
      session("more", 3, 0, 10, 1, "Push-Ups"),
      session("less", 2, 0, 6, 1, "Push-Ups"),
      session("best", 1, 0, 12, 1, "Push-Ups"),
    ];
    await open("Push-Ups");
    expect(chart().data.map((p: { isPR: boolean }) => p.isPR)).toEqual([
      false,
      false,
      true,
    ]);
    expect(chart().unit).toBe("reps");
    select("Volume");
    expect(chart().data.every((p: { isPR: boolean }) => !p.isPR)).toBe(true);
  });

  it("uses the longest hold for timed records", async () => {
    h.workouts = [
      session("old", 120, 0, 30, 1, "Plank"),
      session("long", 3, 0, 40, 1, "Plank"),
      session("short", 2, 0, 35, 1, "Plank"),
      session("longest", 1, 0, 45, 1, "Plank"),
    ];
    await open("Plank");
    expect(chart().data.map((p: { value: number }) => p.value)).toEqual([
      40, 35, 45,
    ]);
    expect(chart().data.map((p: { isPR: boolean }) => p.isPR)).toEqual([
      false,
      false,
      true,
    ]);
    expect(chart().unit).toBe("s");
  });

  it("does not mark a tied weight as a new record", async () => {
    h.workouts = [session("old", 120, 100, 1), session("tie", 1, 100, 8)];
    await open();
    select("Max weight");
    expect(chart().data[0].isPR).toBe(false);
  });

  it.each([
    { today: "2027-01-01", first: "29 Dec 2026" },
    { today: "2027-01-02", first: "30 Dec 2026" },
    { today: "2027-01-03", first: "31 Dec 2026" },
    { today: "2027-01-04", first: "1 Jan" },
    { today: "2027-01-13", first: "10 Jan" },
  ])(
    "reads the chosen metric's latest point against its first in the range on $today",
    async ({ today, first }) => {
      vi.useFakeTimers({
        toFake: ["Date"],
        now: new Date(`${today}T12:00:00`),
      });
      try {
        // The first point is three days ago. Only an earlier year is named.
        seedMetricSessions();
        await open();
        select("Max weight");
        const reading = screen.getByTestId("chart-reading");
        expect(reading.textContent?.replace(/\s/g, " ")).toBe(
          `Down 7.5 kg since ${first}`
        );
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it("announces the metric selection and moves it with the keyboard", async () => {
    await open();
    const group = screen.getByRole("radiogroup", {
      name: "Progression metric",
    });
    const estimate = within(group).getByRole("radio", {
      name: METRIC_NAME["1RM"],
    });
    expect(estimate).toHaveAttribute("aria-checked", "true");
    estimate.focus();
    fireEvent.keyDown(estimate, { key: "End" });
    const volume = within(group).getByRole("radio", {
      name: METRIC_NAME.Volume,
    });
    expect(volume).toHaveFocus();
    expect(volume).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(chart().metricLabel).toBe("Volume"));
  });

  it("leads with the latest session's figure for the chosen metric, and keeps the bests in the row", async () => {
    await open();
    select("Max weight");
    expect(screen.getByTestId("exercise-figure")).toHaveTextContent(
      new RegExp(`^${groupTextRe(82.5)} kg$`)
    );
    // 100 kg, 120 days ago: outside the range, and still the heaviest.
    expect(
      screen.getByRole("radio", { name: "Heaviest 100 kg" })
    ).toBeChecked();
  });

  it("offers only loads the bar can take for a share of the best max", async () => {
    h.workouts = [session("one", 3, 80, 8), session("two", 1, 80, 8)];
    await open();
    fireEvent.click(
      screen.getByRole("button", { name: "Weights for your level" })
    );
    // An 80 kg set of 8 is a 101.3 kg max: 95% of it is 96.27 kg, which no
    // pair of plates makes.
    const loads = screen
      .getAllByText(/^\d+(\.\d+)? kg$/)
      .map((node) => parseFloat(node.textContent ?? ""));
    expect(loads).toEqual(
      expect.arrayContaining([95, 90, 85, 80, 75, 70, 65, 60])
    );
    expect(loads.every((load) => load % 2.5 === 0)).toBe(true);
  });
});

/* The figure, the line under it and the row under the chart are always the
   lit session's, and it stays lit once the finger lifts (owner, 26 December
   2026, §14bb). */
describe("the session the page is showing", () => {
  const pick = (id: string) =>
    fireEvent.click(screen.getByRole("button", { name: `point ${id}` }));
  const figureText = () => screen.getByTestId("exercise-figure").textContent;
  const under = () => screen.getByTestId("chosen-session");

  it("is the latest until another is chosen, and offers no way back to it", async () => {
    await open();
    select("Max weight");
    expect(under()).toHaveAttribute("href", "/workout/latest");
    expect(chart().chosen).toBe(2);
    expect(screen.queryByRole("button", { name: "Latest" })).toBeNull();
  });

  it("carries the choice to the figure, its line and the workout it opens", async () => {
    await open();
    select("Max weight");
    pick("volume");
    expect(figureText()).toMatch(/^95\skg$/);
    expect(screen.getByTestId("chart-reading").textContent).toMatch(
      /^Up 5\skg since /
    );
    // Four sets over two entries of the lift, said once.
    expect(under()).toHaveAttribute("href", "/workout/volume");
    expect(under()).toHaveTextContent("4 sets · 95 kg × 2");
    fireEvent.click(screen.getByRole("button", { name: "Latest" }));
    expect(screen.getByTestId("exercise-figure")).toHaveTextContent(
      new RegExp(`^${groupTextRe(82.5)} kg$`)
    );
    expect(screen.queryByRole("button", { name: "Latest" })).toBeNull();
  });

  it("keeps the choice when what is measured changes", async () => {
    await open();
    pick("reps");
    select("Volume");
    expect(chart().chosen).toBe(0);
    expect(under()).toHaveAttribute("href", "/workout/reps");
    // The first in the range has nothing before it to be set beside.
    expect(screen.queryByTestId("chart-reading")).toBeNull();
    expect(screen.getByText("The first in this range")).toBeInTheDocument();
  });

  it("goes back to the latest when the range no longer holds it", async () => {
    await open();
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    pick("old");
    expect(under()).toHaveAttribute("href", "/workout/old");
    fireEvent.click(screen.getByRole("radio", { name: "1M" }));
    expect(under()).toHaveAttribute("href", "/workout/latest");
    expect(screen.queryByRole("button", { name: "Latest" })).toBeNull();
  });

  it("says Best beside the figure on the session that holds it", async () => {
    await open();
    select("Volume");
    const best = () =>
      screen.getByTestId("exercise-figure").parentElement!.textContent;
    expect(best()).toMatch(/Best$/);
    pick("reps");
    expect(best()).not.toMatch(/Best/);
  });

  it("tells one session apart from another on the same day", async () => {
    h.workouts = [session("morning", 2, 60, 8), session("evening", 2, 70, 8)];
    (h.workouts[1] as { createdAt: Date }).createdAt = new Date(
      (h.workouts[0] as { createdAt: Date }).createdAt.getTime() + 36e5
    );
    await open();
    pick("morning");
    expect(under()).toHaveAttribute("href", "/workout/morning");
  });

  it("starts the line from one session, and calls it no best", async () => {
    h.workouts = [session("one", 3, 60, 7)];
    await open();
    expect(
      screen.getByText("One session so far. Your next one starts the line.")
    ).toBeInTheDocument();
    expect(under()).toHaveAttribute("href", "/workout/one");
    expect(
      screen.getByTestId("exercise-figure").parentElement
    ).not.toHaveTextContent("Best");
  });
});

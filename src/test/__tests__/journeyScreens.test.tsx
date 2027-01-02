/**
 * The journeys' screen names (`src/test/journeyScreens.ts`) against the
 * components that draw them: Train's exercise lines, its two halves, the
 * run week, the lift week's banners and the recovery count, "Why this
 * run", and the tab bar here;
 * setup's names in `Onboarding.test.tsx`, the offer's in `Upgrade.test.tsx`
 * and the workout screen's in `WorkoutSessionCompletion.test.tsx`.
 *
 * A journey runs for minutes in its own CI job. A renamed button or a
 * reworded line should fail here, in seconds, on the PR that changed it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import BottomNavigation from "@/components/BottomNavigation";
import { HomeTabIcon } from "@/components/icons/TabIcons";
import DeloadBanner from "@/components/program/DeloadBanner";
import ExerciseRowSummary from "@/components/program/ExerciseRowSummary";
import ProgrammeWeekSelector from "@/components/program/ProgrammeWeekSelector";
import SessionCommandCard from "@/components/program/SessionCommandCard";
import RunAbout from "@/components/run/RunAbout";
import RunPurpose from "@/components/run/RunPurpose";
import { runSessionAbout } from "@/lib/runSessionAbout";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  CIRCLE,
  FOOD,
  HOME,
  LIFT_WEEK_BANNER,
  PLAN,
  PLAN_REVEAL,
  PRO_LOCK,
  RUN_ABOUT,
  RUN_RECOVERY,
  TABS,
  TRAIN,
  TRIAL_OFFER,
  WORKOUT,
  runWeekLabel,
  runWeekTabName,
  sessionCardName,
  shownLiftDayName,
  trainRowText,
} from "../journeyScreens";
import { TRIAL_OFFER_COPY } from "@/lib/trialOffer";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/preloadTab", () => ({ preloadTab: vi.fn() }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));

afterEach(cleanup);

type RowExercise = Parameters<typeof ExerciseRowSummary>[0]["exercise"];

function exercise(over: Partial<RowExercise>): RowExercise {
  return {
    exerciseId: "bench-press",
    name: "Bench Press",
    sets: 3,
    reps: 5,
    weight: 100,
    ...over,
  } as RowExercise;
}

/**
 * Text as Playwright's `getByText(words, { exact: true })` reads it: an
 * element's whole text, spaces collapsed, on the smallest element that
 * holds it. Testing Library's own matcher reads an element's text nodes
 * only, so a line split over spans never matches there.
 */
function playwrightText(words: string) {
  const read = (node: Element | null) =>
    (node?.textContent ?? "").replace(/\s+/g, " ").trim();
  return (_: string, element: Element | null) =>
    read(element) === words &&
    !Array.from(element?.children ?? []).some((child) => read(child) === words);
}

describe("Train's line for each exercise, as the journeys read it", () => {
  const cases: [string, RowExercise, string][] = [
    ["a loaded lift", exercise({}), "3 sets × 5 reps · 100 kg"],
    [
      "a rep range",
      exercise({
        reps: 8,
        baseReps: 8,
        repRangeMax: 12,
        progressionType: "double",
        weight: 60,
      }),
      "3 sets × 8–12 reps · 60 kg",
    ],
    [
      "a bodyweight lift, with no weight",
      exercise({
        exerciseId: "pull-ups",
        name: "Pull-ups",
        reps: 8,
        weight: 0,
      }),
      "3 sets × 8 reps",
    ],
    [
      "a bodyweight lift with weight added (Pgm8 L6)",
      exercise({
        exerciseId: "pull-ups",
        name: "Pull-ups",
        reps: 8,
        weight: 10,
      }),
      "3 sets × 8 reps · +10 kg",
    ],
    [
      "a timed hold",
      exercise({
        exerciseId: "plank",
        name: "Plank",
        reps: 30,
        repUnit: "seconds",
        weight: 0,
      }),
      "3 sets × 30 s",
    ],
  ];
  for (const [what, row, words] of cases) {
    it(`${what}: "${words}"`, () => {
      expect(trainRowText(row)).toBe(words);
      render(<ExerciseRowSummary exercise={row} />);
      expect(screen.getByText(playwrightText(words))).toBeInTheDocument();
    });
  }
});

describe("the tab bar the journeys move by", () => {
  /** The app's tabs, read out of `Layout.tsx`, where they are drawn from. */
  function layoutTabs(): { to: string; label: string }[] {
    const layout = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../../components/Layout.tsx"
      ),
      "utf8"
    );
    const list = layout.match(/const tabs: [^=]+= \[([\s\S]*?)\];/)?.[1];
    if (!list)
      throw new Error(
        "could not find the tab list in Layout.tsx: if it moved, point this at it rather than deleting the check"
      );
    return [
      ...list.matchAll(/\{ to: "([^"]+)", icon: \w+, label: "([^"]+)" \}/g),
    ].map(([, to, label]) => ({ to, label }));
  }

  it("names each of the app's tabs, and only those", () => {
    const tabs = layoutTabs();
    const { navigation, ...names } = TABS;
    expect(tabs.map((tab) => tab.label).sort()).toEqual(
      Object.values(names).sort()
    );
    render(
      <MemoryRouter>
        <BottomNavigation
          tabs={tabs.map((tab) => ({ ...tab, icon: HomeTabIcon }))}
          pathname="/"
          socialNewActivity={false}
        />
      </MemoryRouter>
    );
    const bar = screen.getByRole("navigation", { name: navigation });
    for (const name of Object.values(names))
      expect(within(bar).getByRole("link", { name })).toBeInTheDocument();
  });
});

describe("Train's start, as the journeys press it", () => {
  it("the startable day's card is started by its name", () => {
    // The day's session hands the card its label (`LiftSessionView`, on
    // Train's Lift tab and a lift's own page), and the card makes it the
    // button's name.
    const session = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../../components/program/LiftSessionView.tsx"
      ),
      "utf8"
    );
    expect(session).toContain(`? "${WORKOUT.start}"`);
    const start = vi.fn();
    render(
      <SessionCommandCard
        sport="lift"
        eyebrow="Up next"
        title="Full Body"
        description="Squat focus"
        meta={["5 lifts"]}
        primaryActionLabel={WORKOUT.start}
        onPrimaryAction={start}
      />
    );
    screen.getByRole("button", { name: WORKOUT.start }).click();
    expect(start).toHaveBeenCalledTimes(1);
  });
});

describe("Your plan's next lift, as the journeys find and start it", () => {
  it("is a card named by its title, started by its button, headed by the shown name", () => {
    const page = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../../pages/TrainingPlan.tsx"
      ),
      "utf8"
    );
    // The button is drawn from the first paint, dimmed until the plan is
    // checked, so its name is no longer one side of a condition.
    expect(page).toContain(`primaryActionLabel="${PLAN.startNextLift}"`);
    render(
      <SessionCommandCard
        sport="run"
        eyebrow="Up next · Sat 12 Sep"
        title="Long 12K (x)"
        meta={["12 km"]}
      />
    );
    expect(
      screen.getByRole("region", { name: sessionCardName("Long 12K (x)") })
    ).toBeTruthy();
    expect(
      shownLiftDayName(
        [
          "Full Body \u2014 Squat Focus",
          "Full Body \u2014 Deadlift Focus",
          "Full Body \u2014 Posterior Focus",
        ],
        1
      )
    ).toBe("Full Body B");
  });
});

describe("Train's run, as the journeys open it", () => {
  it("a planned day's card opens the run's own card by its name", () => {
    // Home's Start goes straight into the run, so the run's own card is
    // read from Train's, which hands its card the label.
    const section = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../../components/program/ProgrammeRunSection.tsx"
      ),
      "utf8"
    );
    expect(section).toContain(`: "${TRAIN.viewRun}"`);
    // Today's run starts from the same card.
    expect(section).toContain(`: "${TRAIN.startRun}"`);
  });
});

describe("Home, where setup lands", () => {
  it("is titled as the journeys wait for it", () => {
    const home = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), "../../pages/Home.tsx"),
      "utf8"
    );
    expect(home).toContain(`title="${HOME.heading}"`);
  });
});

/** A file under `src/`, as written. */
function source(path: string): string {
  return readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), "../..", path),
    "utf8"
  );
}

describe("Train's unified week strip and the run week", () => {
  it("replaces the Lift | Run switch with the unified week strip", () => {
    const program = source("pages/Program.tsx");
    expect(program).toContain("<UnifiedTrainWeekStrip");
    const strip = source("components/program/UnifiedTrainWeekStrip.tsx");
    expect(strip).toContain(`"${TRAIN.runWeek}"`);
    expect(strip).toContain(`"${TRAIN.trainingWeek}"`);
  });

  it("labels each day's run with the function the journeys read it by", () => {
    expect(source("components/program/ProgrammeRunSection.tsx")).toContain(
      `bottomLabel: hasRun ? ${runWeekLabel.name}(run.template, unit) : ""`
    );
  });

  it("names each day of the run week by its run, and today and done", () => {
    const cell = (
      key: string,
      bottomLabel: string,
      status: "upcoming" | "completed",
      isToday = false
    ) => ({ key, center: key, bottomLabel, status, isToday });
    render(
      <ProgrammeWeekSelector
        sport="run"
        cells={[
          cell("1", "Tempo", "upcoming", true),
          cell("2", "15K", "completed"),
          cell("3", "20K", "upcoming"),
        ]}
        selectedKey="1"
        onSelect={() => {}}
      />
    );
    const week = screen.getByRole("tablist", { name: TRAIN.runWeek });
    // A day still to run shows its day of the month; a done one, a check.
    for (const [name, day] of [
      [runWeekTabName(1, "Tempo", "today"), "1"],
      [runWeekTabName(3, "20K"), "3"],
    ])
      expect(within(week).getByRole("tab", { name })).toHaveTextContent(
        new RegExp(`^${day}$`)
      );
    expect(
      within(week).getByRole("tab", {
        name: runWeekTabName(2, "15K", "completed"),
      })
    ).toBeInTheDocument();
  });

  it("counts a race's recovery down in the run half's banner", () => {
    expect(source("components/program/ProgrammeRunSection.tsx")).toContain(
      'title={`Recovering · ${recoveryDaysLeft} day${recoveryDaysLeft === 1 ? "" : "s"} left`}'
    );
    expect("Recovering · 27 days left").toMatch(RUN_RECOVERY);
    expect("Recovering · 1 day left").toMatch(RUN_RECOVERY);
  });
});

describe("the lift week's banner in the weeks a race plan turns", () => {
  it.each([
    [undefined, LIFT_WEEK_BANNER.lighter],
    ["taper", LIFT_WEEK_BANNER.taper],
    ["race", LIFT_WEEK_BANNER.race],
    ["after", LIFT_WEEK_BANNER.recovery],
  ] as const)("raceWeek %s: a region named %s", (raceWeek, name) => {
    render(
      <DeloadBanner
        visible
        weekKey="2027-02-01"
        deloadActive
        raceWeek={raceWeek}
      />
    );
    expect(screen.getByRole("region", { name })).toBeInTheDocument();
  });
});

describe("the launch journeys' names", () => {
  it("pins the trial offer, the plan reveal, Food, Circles and the Pro locks", () => {
    expect(TRIAL_OFFER.kicker).toBe(TRIAL_OFFER_COPY.kicker);
    expect(TRIAL_OFFER.notNow).toBe(TRIAL_OFFER_COPY.notNow);
    expect(TRIAL_OFFER.trialTitle).toBe(TRIAL_OFFER_COPY.title(true));
    const reveal = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../../lib/planReveal.ts"
      ),
      "utf8"
    );
    expect(reveal).toContain(`title: "${PLAN_REVEAL.week}"`);
    const camera = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../../components/FoodCameraModal.tsx"
      ),
      "utf8"
    );
    expect(camera).toContain(`"${PRO_LOCK.photoScan}"`);
    expect(camera).toContain(`label: "${FOOD.barcode}"`);
    expect(camera).toContain(`label: "${FOOD.meal}"`);
    const circles = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../../components/social/CirclesSection.tsx"
      ),
      "utf8"
    );
    expect(circles).toContain(CIRCLE.joinWithCode);
    expect(circles).toContain(`aria-label="${CIRCLE.inviteCode}"`);
    const score = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../../components/analytics/PerformanceSection.tsx"
      ),
      "utf8"
    );
    expect(score).toContain(`"${PRO_LOCK.scoreDetails}"`);
    const ranges = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../../components/analytics/RangeLabel.tsx"
      ),
      "utf8"
    );
    expect(ranges).toContain("6M, Pro");
    const foodHint = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../../components/food/FoodProHint.tsx"
      ),
      "utf8"
    );
    expect(foodHint).toContain(PRO_LOCK.photoLogging);
  });
});

describe("Why this run", () => {
  it("opens by its name and says a run in RUN_ABOUT's parts, in order", async () => {
    const long = RUN_TEMPLATES.find((t) => t.type === "long");
    expect(long, "a long run template").toBeTruthy();
    const about = runSessionAbout(long!);
    expect(about.alsoCalled, "a name coaches use for a long run").toBeTruthy();
    render(
      <RunPurpose>
        <RunAbout about={about} why="The week’s anchor run." />
      </RunPurpose>
    );
    expect(screen.getByText(RUN_ABOUT.open, { exact: true }).tagName).toBe(
      "SUMMARY"
    );
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual([
      RUN_ABOUT.what,
      RUN_ABOUT.feel,
      RUN_ABOUT.why,
      RUN_ABOUT.ifWrong,
      RUN_ABOUT.alsoCalled,
    ]);
  });
});

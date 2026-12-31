/**
 * The runs someone took out of a crowded week (D1) stay out when the week is
 * laid again: by a Lift plan save with more or fewer days, by the weekly
 * layout and a reset (`layoutRunWeek`), and by a new race. The cut Wednesday
 * tempo used to come back on Thursday, and putting the runs back then gave a
 * tempo on both.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import type { UserProfile } from "@/lib/auth";
import {
  cutCrowdedRuns,
  planCrowdedWeek,
  restoreCrowdedRuns,
} from "@/lib/crowdedWeek";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import { getScheduledRunStatus, isNotThisWeek } from "@/lib/scheduledRunStatus";
import { generateSchedule } from "@/lib/scheduleUtils";
import { layoutRunWeek } from "../layoutRunWeek";
import { liftPlanInput, savedLiftPlan } from "../liftPlanInput";
import { buildPlan } from "../planBuilder";
import type { ProgramState, ScheduledRunDay } from "../programTypes";
import { rebuiltWeekFromToday } from "../racePlanContinuation";
import { rollRunWeeks } from "../weekRollover";

const START = "2026-09-07";
const plus = (day: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(day), days));
/** A build week of a half marathon plan, and its Tuesday. */
const WEEK = plus(START, 7 * 7);
const TUESDAY = plus(WEEK, 1);

function setUp(lifts: number, runs: number) {
  const plan = buildOnboardingPlan(
    {
      primaryGoal: "hypertrophy",
      trainingActivity: "both",
      daysPerWeek: lifts,
      equipment: "full_gym",
      sessionMinutes: 60,
      runFrequency: "regular",
      runMode: "race_prep",
      weeklyRunDays: runs,
      raceDistance: "half",
      raceTargetDate: plus(START, 14 * 7 - 1),
      injuries: ["none"],
      gender: "male",
      heightCm: 178,
      weightKg: 80,
      heightUnit: "cm",
      weightUnit: "kg",
      trainingWhy: "",
      experience: "intermediate",
    } as unknown as OnboardingDraft,
    "recomp",
    START
  );
  const profile = {
    ...plan.profileUpdates,
    experience: "intermediate",
    weightKg: 80,
  } as unknown as UserProfile;
  return {
    profile,
    state: rollRunWeeks(plan.programState, profile, WEEK, "none", []).state,
  };
}
type Home = ReturnType<typeof setUp>;

const isToDo = (run: ScheduledRunDay) =>
  getScheduledRunStatus(run) === "planned" && run.date! >= TUESDAY;
const toDo = (runDays: readonly ScheduledRunDay[]) => runDays.filter(isToDo);
const cutTo = (state: ProgramState, keep: number): ProgramState => {
  const week = planCrowdedWeek(state.runDays!, TUESDAY, keep, {
    isDone: () => false,
    returning: false,
  })!;
  const ids = [...week.out, ...week.missed].map((run) => run.id);
  return { ...state, runDays: cutCrowdedRuns(state.runDays!, new Set(ids)) };
};
const sessions = (runDays: readonly ScheduledRunDay[]) =>
  toDo(runDays).map((run) => `${run.date} ${run.templateId}`);
const liftPlanSave = ({ profile }: Home, state: ProgramState, days: number) => {
  const saved = savedLiftPlan(profile);
  return buildPlan({
    ...liftPlanInput({
      profile,
      programState: state,
      saved,
      draft: { ...saved, liftDays: days },
      recentLayoff: "none",
      recentRuns: [],
    }),
    currentDate: TUESDAY,
  }).programState.runDays!;
};
const layoutSave = ({ profile }: Home, state: ProgramState, days: number) => {
  const runs = profile.weeklyRunDaysTarget!;
  return layoutRunWeek({
    base: state,
    profile,
    weekSchedule: generateSchedule(days, runs),
    weeklyRunDays: runs,
    today: TUESDAY,
    weekStart: localWeekKey(parseLocalDate(TUESDAY)),
    recentLayoff: "none",
    recentRuns: [],
  }).runDays;
};

describe.each([
  { what: "a Lift plan save", save: liftPlanSave },
  { what: "the weekly layout", save: layoutSave },
])("a crowded week after $what", ({ save }) => {
  it.each([
    { lifts: 3, runs: 4 },
    { lifts: 4, runs: 3 },
    { lifts: 3, runs: 5 },
  ])(
    "$lifts lifts and $runs runs: no cut run comes back",
    ({ lifts, runs }) => {
      const home = setUp(lifts, runs);
      let moved = 0;
      for (const days of [lifts - 1, lifts, lifts + 1].filter((d) => d <= 6)) {
        const own = toDo(home.state.runDays!);
        const plain = save(home, home.state, days);
        for (let keep = 1; keep < own.length; keep++) {
          const label = `${days} lift days, ${keep} kept`;
          const cut = cutTo(home.state, keep);
          expect(toDo(cut.runDays!).length, label).toBe(keep);
          const laid = save(home, cut, days);
          expect(toDo(laid).length, label).toBe(
            Math.min(keep, toDo(plain).length)
          );
          // The save's own week without the cut, but for the runs let go.
          expect(sessions(plain)).toEqual(
            expect.arrayContaining(sessions(laid))
          );
          expect(sessions(restoreCrowdedRuns(laid)), label).toEqual(
            sessions(plain)
          );
          if (sessions(laid).join() !== sessions(cut.runDays!).join())
            moved += 1;
          // One run a day, whichever of them are out.
          const dates = laid.map((run) => run.date);
          expect(new Set(dates).size, label).toBe(dates.length);
          expect(
            laid.filter((run) => isNotThisWeek(run) && run.date! >= TUESDAY)
              .length,
            label
          ).toBe(Math.max(0, toDo(plain).length - keep));
        }
      }
      expect(moved).toBeGreaterThan(0);
    }
  );
});

it("keeps the cut when the save is for a new race", () => {
  const home = setUp(3, 4);
  const { profile } = home;
  const save = (state: ProgramState) => {
    const saved = savedLiftPlan(profile);
    return buildPlan({
      ...liftPlanInput({
        profile,
        programState: state,
        saved,
        draft: saved,
        recentLayoff: "none",
        recentRuns: [],
      }),
      raceGoal: { distance: "10k", targetDate: plus(START, 20 * 7) },
      currentDate: TUESDAY,
    }).programState.runDays!;
  };
  const plain = save(home.state);
  const laid = save(cutTo(home.state, 1));
  expect(toDo(plain).length).toBeGreaterThan(1);
  expect(toDo(laid).length).toBe(1);
  expect(sessions(restoreCrowdedRuns(laid))).toEqual(sessions(plain));
});

describe("which of the new week's runs stay out", () => {
  const run = (
    date: string,
    templateId: string,
    over: Partial<ScheduledRunDay> = {}
  ) =>
    ({
      id: `${date}-${templateId}`,
      date,
      dayIndex: parseLocalDate(date).getDay(),
      templateId,
      type: templateId.split("_")[0],
      status: "planned",
      completed: false,
      ...over,
    }) as ScheduledRunDay;
  const cut = { status: "skipped", skipReason: "crowded" } as const;
  const [wed, thu, fri, sat, sun] = [1, 2, 3, 4, 5].map((n) =>
    plus(TUESDAY, n)
  );
  const lay = (previous: ScheduledRunDay[], laid: ScheduledRunDay[]) =>
    rebuiltWeekFromToday(
      { runDays: previous, recentRuns: null },
      laid,
      TUESDAY,
      WEEK,
      { weekSchedule: laid.map((r) => ({ day: r.dayIndex, type: "run" })) }
    ).map(
      (r) =>
        `${r.date === thu ? "Thu" : r.date === sat ? "Sat" : r.date === sun ? "Sun" : r.date} ${r.templateId}${isNotThisWeek(r) ? " out" : ""}`
    );
  const laid = [
    run(thu, "tempo_20"),
    run(sat, "easy_30"),
    run(sun, "long_12k"),
  ];

  it("takes the run of the same kind out", () => {
    expect(
      lay(
        [run(wed, "tempo_20", cut), run(fri, "easy_30"), run(sun, "long_12k")],
        laid
      )
    ).toEqual(["Thu tempo_20 out", "Sat easy_30", "Sun long_12k"]);
  });

  it("never the long run, and never more than were cut", () => {
    expect(
      lay(
        [
          run(WEEK, "easy_30", cut),
          run(wed, "tempo_20"),
          run(fri, "easy_30"),
          run(sun, "long_12k"),
        ],
        laid
      ).slice(1)
    ).toEqual(["Thu tempo_20", "Sat easy_30", "Sun long_12k"]);
    // Two faster ones cut, and one laid: an easy run goes for the other.
    expect(
      lay(
        [
          run(wed, "tempo_20", cut),
          run(fri, "intervals_400", { ...cut, type: "intervals" }),
          run(sun, "long_12k"),
        ],
        laid
      )
    ).toEqual(["Thu tempo_20 out", "Sat easy_30 out", "Sun long_12k"]);
  });
});

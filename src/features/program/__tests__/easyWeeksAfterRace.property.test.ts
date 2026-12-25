/**
 * Booking the next race after a marathon or longer, over many people, races
 * and days: the two whole weeks after it hold easy runs only, however the
 * week comes to be built (the save, the rollover, a change of layout), and
 * the plan for the next race is otherwise the one it was. A race booked the
 * day after a marathon put intervals four days after it.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { UserProfile } from "@/lib/auth";
import { assertProperty } from "@/test/property";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { easyWeeksBanner } from "@/lib/easyWeeksAfterRace";
import { getRaceGoalPlannerState } from "@/lib/raceGoalPlanner";
import { buildRaceCockpitViewModel } from "@/lib/runProgrammeViewModel";
import {
  isRecoveryRunDay,
  RECOVERY_RUN_WHY,
  runSessionExplainer,
} from "@/lib/runSessionExplainer";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { layoutRunWeek } from "../layoutRunWeek";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { raceWeekNeedsBuilding, runWeekKeyOf } from "../programMaintenance";
import type {
  ProgramState,
  RaceDistance,
  ScheduledRunDay,
} from "../programTypes";
import { easyUntil, easyWeeksIn } from "../recoveryRace";
import { DEFAULT_RUN_TUNING } from "../runScheduler";
import { nextRunWeek } from "../weekRollover";

const plus = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));
const RACE_WEEK = "2027-04-05";
const LONG = ["marathon", "50k", "50mi", "100k"] as const;

const people = fc.record({
  liftDays: fc.integer({ min: 0, max: 4 }),
  runDays: fc.integer({ min: 2, max: 6 }),
  experience: fc.constantFrom("beginner", "intermediate", "advanced"),
  distance: fc.constantFrom(...LONG),
  raceDay: fc.integer({ min: 0, max: 6 }),
  /** Days after the race the next one is booked. */
  bookedAfter: fc.integer({ min: 0, max: 18 }),
  next: fc.constantFrom<RaceDistance>("5k", "10k", "half", "marathon", "50k"),
  /** Days from the race to the next one. */
  apart: fc.integer({ min: 20, max: 180 }),
  baseline: fc.option(
    fc.record({
      longestRunMinutes: fc.integer({ min: 60, max: 180 }),
      weeklyMinutes: fc.integer({ min: 120, max: 400 }),
    }),
    { nil: null }
  ),
});
type Person = typeof people extends fc.Arbitrary<infer T> ? T : never;

const typeOf = (run: ScheduledRunDay) =>
  RUN_TEMPLATES.find((t) => t.id === (run.userOverride ?? run.templateId))
    ?.type;

function book(p: Person, distance: RaceDistance = p.distance) {
  const race = plus(RACE_WEEK, p.raceDay);
  const today = plus(race, p.bookedAfter);
  const next = { distance: p.next, targetDate: plus(race, p.apart) };
  const base = {
    primaryGoal: "running",
    experience: p.experience,
    nutritionPhase: "recomp",
    bodyweightKg: 70,
    liftDays: p.liftDays,
    equipment: "full_gym",
    sessionMinutes: 45,
    runMode: "race_prep",
    weeklyRunDays: p.runDays,
    raceGoal: { distance, targetDate: race },
    injuries: [],
    preferredSplit: "auto",
    currentDate: "2027-01-04",
    preserveHistory: false,
    ...(p.baseline
      ? {
          runningBaseline: {
            ...p.baseline,
            experience: "regular",
            recordedOn: "2027-01-04",
          },
        }
      : {}),
  } as unknown as PlanBuilderInput;
  const before = buildPlan(base);
  const recovering: ProgramState = {
    ...before.programState,
    liftWeekKey: localWeekKey(parseLocalDate(today)),
    runPlan: {
      ...before.programState.runPlan!,
      phase: "recovery",
      recoveryEndDate: plus(race, 28),
    },
  };
  const input = {
    ...base,
    currentDate: today,
    preserveHistory: true,
    existingState: recovering,
    raceGoal: next,
  } as unknown as PlanBuilderInput;
  const booked = buildPlan(input);
  const profile = {
    ...booked.profileUpdates,
    runMode: "race_prep",
    raceGoal: next,
    ...(p.baseline ? { runningBaseline: base.runningBaseline } : {}),
  } as unknown as UserProfile;
  return { race, today, next, input, booked, profile, recovering };
}

/** The weeks from the booking to the next race, as the rollover gives them:
 *  each week's Monday, runs and plan. */
function weeksOf(state: ProgramState, profile: UserProfile, until: string) {
  const weeks = [];
  let at = state;
  for (let i = 0; i < 40; i++) {
    const weekKey = runWeekKeyOf(at)!;
    weeks.push({ weekKey, runs: at.runDays ?? [], plan: at.runPlan! });
    const monday = plus(weekKey, 7);
    if (monday > until) break;
    const next = nextRunWeek(
      at,
      { weekStart: monday, date: monday },
      profile,
      "none"
    );
    at = { ...at, runDays: next.runDays, runPlan: next.runPlan };
  }
  return weeks;
}

describe("the two weeks after a marathon or longer, with the next race booked", () => {
  it("hold easy runs only, whichever way each week is built", () => {
    assertProperty(
      fc.property(people, (p) => {
        const { race, today, next, booked, profile } = book(p);
        const until = easyUntil({ distance: p.distance, targetDate: race })!;
        // Two whole weeks: 14 days after a Sunday race, 20 after a Monday's.
        expect(until > plus(race, 14)).toBe(true);
        expect(until <= plus(race, 21)).toBe(true);
        const weeks = weeksOf(booked.programState, profile, next.targetDate);
        for (const { weekKey, runs, plan } of weeks) {
          const laid = layoutRunWeek({
            base: { ...booked.programState, runDays: runs, runPlan: plan },
            profile,
            weekSchedule: booked.weekSchedule,
            weeklyRunDays: p.runDays,
            tuning: DEFAULT_RUN_TUNING,
            today: weekKey > today ? weekKey : today,
            weekStart: weekKey,
            recentLayoff: "none",
            recentRuns: null,
          } as unknown as Parameters<typeof layoutRunWeek>[0]).runDays;
          for (const run of [...runs, ...(laid ?? [])]) {
            if (run.date! >= until || typeOf(run) === "race") continue;
            expect([run.date, typeOf(run)]).toEqual([run.date, "easy"]);
            expect(["easy_20", "easy_30"]).toContain(run.templateId);
            expect(run.date! >= plus(race, 8)).toBe(true);
          }
        }
        // The next race keeps its day, and the plan gets there.
        const all = weeks.flatMap((w) => w.runs);
        expect(
          all.filter((r) => typeOf(r) === "race").map((r) => r.date)
        ).toEqual([next.targetDate]);
      }),
      { numRuns: 40 }
    );
  });

  it("change nothing after a half or shorter", () => {
    assertProperty(
      fc.property(
        people,
        fc.constantFrom<RaceDistance>("5k", "10k", "half"),
        (p, distance) => {
          const { booked, input } = book(p, distance);
          expect(booked.programState.runPlan?.recoveryRace).toBeUndefined();
          const { runDays } = buildPlan({
            ...input,
            existingState: { ...input.existingState!, runPlan: undefined },
          }).programState;
          expect(booked.programState.runDays).toEqual(runDays);
        }
      ),
      { numRuns: 25 }
    );
  });

  it("are followed by the weeks the plan had, and are not counted as weeks to build", () => {
    assertProperty(
      fc.property(people, (p) => {
        const { race, next, input, booked, profile } = book(p);
        const fresh = buildPlan({
          ...input,
          existingState: { ...input.existingState!, runPlan: undefined },
        } as PlanBuilderInput).programState;
        const plan = booked.programState.runPlan!;
        // What the plan says of its time is of the weeks it can build in.
        if (fresh.runPlan!.compressed) expect(plan.compressed).toBe(true);
        if (fresh.runPlan!.belowFloor) expect(plan.belowFloor).toBe(true);
        if (
          plan.compressed !== fresh.runPlan!.compressed ||
          plan.belowFloor !== fresh.runPlan!.belowFloor ||
          plan.compressed ||
          !plan.recoveryRace
        )
          return;
        const until = easyUntil({ distance: p.distance, targetDate: race })!;
        const later = (state: ProgramState) =>
          weeksOf(state, profile, next.targetDate)
            .filter((w) => w.weekKey > until)
            .map((w) => w.runs.map((r) => [r.date, r.templateId]));
        expect(later(booked.programState)).toEqual(later(fresh));
      }),
      { numRuns: 25 }
    );
  });

  it("say so on Train and before the save, and never where it is not so", () => {
    assertProperty(
      fc.property(people, (p) => {
        const { today, next, input, booked, profile } = book(p);
        for (const { weekKey, runs, plan } of weeksOf(
          booked.programState,
          profile,
          next.targetDate
        )) {
          const day = weekKey > today ? weekKey : today;
          const banner = easyWeeksBanner(plan, day);
          const others = runs.filter((r) => typeOf(r) !== "race");
          if (banner) {
            expect(others.every((r) => typeOf(r) === "easy")).toBe(true);
            for (const run of others)
              expect(
                runSessionExplainer({
                  type: "easy",
                  templateId: run.templateId,
                  inRecovery: isRecoveryRunDay(plan, run.date),
                } as Parameters<typeof runSessionExplainer>[0])
              ).toBe(RECOVERY_RUN_WHY);
          } else
            for (const run of others)
              expect(isRecoveryRunDay(plan, run.date)).toBe(false);
          // An empty week is built once, not on every load.
          if (runs.length === 0)
            expect(
              raceWeekNeedsBuilding(
                { runDays: runs, runPlan: plan },
                profile,
                day
              )
            ).toBe(false);
        }
        const plan = booked.programState.runPlan!;
        const preview = getRaceGoalPlannerState({
          distance: p.next,
          targetDate: next.targetDate,
          currentDate: today,
          liftDays: p.liftDays,
          weeklyRunDays: p.runDays,
          tuning: DEFAULT_RUN_TUNING,
          existingState: input.existingState,
          runningBaseline: input.runningBaseline,
        } as Parameters<typeof getRaceGoalPlannerState>[0]);
        expect(preview.compressed).toBe(plan.compressed);
        expect(preview.belowFloor).toBe(plan.belowFloor);
        expect(
          preview.statusDescription.includes("while your legs recover")
        ).toBe(easyWeeksBanner(plan, today) !== null);
        // Opened again after the save, too.
        const again = getRaceGoalPlannerState({
          distance: p.next,
          targetDate: next.targetDate,
          currentDate: today,
          liftDays: p.liftDays,
          weeklyRunDays: p.runDays,
          tuning: DEFAULT_RUN_TUNING,
          existingState: booked.programState,
          runningBaseline: input.runningBaseline,
        } as Parameters<typeof getRaceGoalPlannerState>[0]);
        expect(
          again.statusDescription.includes("while your legs recover")
        ).toBe(easyWeeksBanner(plan, today) !== null);
        // The days a week it names are the plan's, not a recovery week's.
        if (next.targetDate >= easyUntil(plan.recoveryRace ?? null)!)
          expect(preview.recommendedRunDays).toBe(
            getRaceGoalPlannerState({
              distance: p.next,
              targetDate: next.targetDate,
              currentDate: today,
              liftDays: p.liftDays,
              weeklyRunDays: p.runDays,
              tuning: DEFAULT_RUN_TUNING,
              existingState: null,
              runningBaseline: input.runningBaseline,
            } as Parameters<typeof getRaceGoalPlannerState>[0])
              .recommendedRunDays
          );
        // "No weeks for a build" where the easy weeks took them all.
        const easy = easyWeeksIn(
          plan.recoveryRace,
          next.targetDate,
          plan.totalWeeks!
        );
        const card = buildRaceCockpitViewModel({
          raceGoal: next,
          currentWeek: plan.currentWeek,
          totalWeeks: plan.totalWeeks,
          compressed: plan.compressed === true,
          belowFloor: plan.belowFloor === true,
          easyWeeks: easy,
          todayKey: today,
        })!;
        if (card.compressed && !card.belowFloor && card.noBuild)
          expect(
            weeksOf(booked.programState, profile, next.targetDate)
              .flatMap((w) => w.runs)
              .filter((r) => ["tempo", "intervals"].includes(typeOf(r)!))
          ).toEqual([]);
      }),
      { numRuns: 25 }
    );
  });
});

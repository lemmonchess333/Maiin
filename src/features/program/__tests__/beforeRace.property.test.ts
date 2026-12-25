/**
 * The week before race week, over many people and a race on any day: a
 * session within five days of the race has its leg lifts at half weight, one
 * further out keeps the plan's, and a race on a Saturday or Sunday changes
 * nothing. A Monday marathon had squats at full weight three days before it,
 * because the light legs were race week's and race week had one day in it.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { liftSessionPurpose } from "@/lib/liftSessionPurpose";
import { liftDatesOf, withLightLegs } from "../afterRace";
import { lightLegsBeforeLine, lightLegsFrom } from "../beforeRace";
import { loadsTheLegs } from "../easierToday";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { advanceWeek, resetToBaseSets } from "../programEngine";
import type { ProgramState, WorkoutDay } from "../programTypes";
import { applySessionProgression } from "../sessionCompletion";

/** The Mondays of the week before race week, race week and the week after. */
const TAPER = "2027-04-05";
const RACE_WEEK = "2027-04-12";
const AFTER = "2027-04-19";
const plus = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));

const people = fc.record({
  liftDays: fc.integer({ min: 1, max: 6 }),
  runDays: fc.integer({ min: 2, max: 5 }),
  goal: fc.constantFrom("general", "running", "strength", "hypertrophy"),
  experience: fc.constantFrom("beginner", "intermediate", "advanced"),
  equipment: fc.constantFrom("full_gym", "home_gym", "minimal"),
  minutes: fc.constantFrom(30, 45, 60, 75),
  unit: fc.constantFrom("kg", "lbs"),
  smallPlates: fc.boolean(),
  distance: fc.constantFrom("5k", "10k", "half", "marathon", "50k"),
  /** 0 is Monday. */
  raceDay: fc.integer({ min: 0, max: 6 }),
});
type Person = typeof people extends fc.Arbitrary<infer T> ? T : never;

function build(p: Person) {
  const race = plus(RACE_WEEK, p.raceDay);
  const input = {
    primaryGoal: p.goal,
    experience: p.experience,
    nutritionPhase: "recomp",
    bodyweightKg: 74,
    liftDays: p.liftDays,
    equipment: p.equipment,
    sessionMinutes: p.minutes,
    runMode: "race_prep",
    weeklyRunDays: p.runDays,
    raceGoal: { distance: p.distance, targetDate: race },
    injuries: [],
    currentDate: "2027-01-04",
    preserveHistory: false,
    smallPlates: p.smallPlates,
    loadUnit: p.unit,
  } as unknown as PlanBuilderInput;
  const { programState, weekSchedule } = buildPlan(input);
  const trained: ProgramState = {
    ...programState,
    workouts: programState.workouts.map((d) => ({
      ...d,
      completed: true,
      exercises: d.exercises.map((ex) => ({
        ...ex,
        performanceHistory: [
          {
            date: "2027-04-01",
            weight: ex.weight,
            repsCompleted: ex.reps,
            repsTarget: ex.reps,
          },
        ],
      })),
    })),
  };
  /** Rolled into the week `toRace` weeks before race week. */
  const roll = (state: ProgramState, week: string, toRace: number) =>
    advanceWeek(
      state,
      p.experience as never,
      week,
      {
        weekIndex: 9 - toRace,
        totalWeeks: 10,
        distance: p.distance as never,
      },
      { weekSchedule }
    );
  /** The same week for a plan that knows no race date: as every plan was. */
  const undated: ProgramState = {
    ...trained,
    runPlan: { ...trained.runPlan!, raceGoal: undefined },
  };
  return {
    race,
    input,
    weekSchedule,
    roll,
    week: roll(trained, TAPER, 1),
    before: roll(undated, TAPER, 1),
    dates: liftDatesOf(TAPER, weekSchedule),
  };
}

const planOf = (workouts: readonly WorkoutDay[]) =>
  resetToBaseSets([...workouts]).map((day) =>
    day.exercises.map((ex) => `${ex.exerciseId} ${ex.sets} x ${ex.weight}`)
  );
const light = (day: WorkoutDay, p: Person) =>
  withLightLegs(day, p.smallPlates, p.unit as never);

describe("the leg lifts before a race", () => {
  it("are light within five days of it, and nothing else in the week moves", () => {
    assertProperty(
      fc.property(people, (p) => {
        const { race, week, before, dates } = build(p);
        const from = plus(race, -5);
        week.workouts.forEach((day, i) => {
          expect(day).toEqual(
            dates[i] >= from ? light(before.workouts[i], p) : before.workouts[i]
          );
        });
        expect({ ...week, workouts: null, updatedAt: 0 }).toEqual({
          ...before,
          workouts: null,
          updatedAt: 0,
          runPlan: week.runPlan,
        });
      }),
      { numRuns: 60 }
    );
  });

  it("stay as they were before a race on a Saturday or Sunday", () => {
    assertProperty(
      fc.property(people, fc.constantFrom(5, 6), (p, raceDay) => {
        const { week, before } = build({ ...p, raceDay });
        expect(week.workouts).toEqual(before.workouts);
        expect(lightLegsBeforeLine(week)).toBeNull();
      }),
      { numRuns: 40 }
    );
  });

  it("go back to the plan's weights after it, the light sessions done or not", () => {
    assertProperty(
      fc.property(people, fc.boolean(), (p, trains) => {
        const { week, before, dates, roll } = build(p);
        const lift = (state: ProgramState) =>
          !trains
            ? state
            : state.workouts.reduce((s, _, i) => {
                const { exercises } = s.workouts[i];
                const next = applySessionProgression(s, i, {
                  completionId: dates[i],
                  date: dates[i],
                  prescription: { exercises, progressionBaseline: exercises },
                  setLogs: exercises.map((ex) =>
                    Array.from({ length: ex.sets }, () => ({
                      weight: ex.weight,
                      reps: ex.reps,
                      completed: true,
                    }))
                  ),
                });
                return {
                  ...next,
                  workouts: next.workouts.map((d, k) =>
                    k === i ? { ...d, completed: true } : d
                  ),
                };
              }, state);
        const after = (state: ProgramState) =>
          advanceWeek(
            roll(lift(state), RACE_WEEK, 0),
            p.experience as never,
            AFTER,
            null
          );
        const own = planOf(before.workouts).flat();
        const back = planOf(after(week).workouts).flat();
        const as = (id: string) =>
          Number(
            own
              .find((x) => x.startsWith(`${id} `))
              ?.split(" ")
              .at(-1) ?? 0
          );
        // Never under the plan's own, whatever the light session logged.
        for (const line of back) {
          const [id] = line.split(" ");
          expect(Number(line.split(" ").at(-1))).toBeGreaterThanOrEqual(
            Math.min(as(id), ...sameLift(own, id))
          );
        }
      }),
      { numRuns: 40 }
    );
  });

  it("move with the race when it is moved in that week", () => {
    assertProperty(
      fc.property(
        people,
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 0, max: 6 }),
        (p, moved, saveDay) => {
          const { input, week, before, weekSchedule } = build(p);
          const today = plus(TAPER, saveDay);
          const save = (raceDay: number, state: ProgramState) =>
            buildPlan({
              ...input,
              currentDate: today,
              existingState: state,
              preserveHistory: true,
              previousExperience: p.experience,
              previousSessionMinutes: p.minutes,
              previousLimits: { injuries: [], equipment: p.equipment },
              raceGoal: {
                distance: p.distance,
                targetDate: plus(RACE_WEEK, raceDay),
              },
            } as unknown as PlanBuilderInput).programState;
          const out = save(moved, week);
          if (out.raceWeek !== "taper") return;
          const from = lightLegsFrom(out.runPlan)!;
          const left = liftDatesOf(TAPER, weekSchedule).filter(
            (d) => d >= today
          );
          const last = left.at(-1);
          out.workouts.forEach((day, i) => {
            const plain = before.workouts[i];
            const legs = (d: WorkoutDay) =>
              d.exercises.filter(loadsTheLegs).map((ex) => ex.weight);
            const within =
              last !== undefined && last >= from && (left[i] ?? last) >= from;
            expect(legs(day)).toEqual(legs(within ? light(plain, p) : plain));
          });
          expect(planOf(out.workouts)).toEqual(planOf(before.workouts));
          // Saved again, it says the same.
          expect(save(moved, out).workouts).toEqual(out.workouts);
        }
      ),
      { numRuns: 40 }
    );
  });

  it("are said as they are on Train", () => {
    assertProperty(
      fc.property(people, (p) => {
        const { week, dates } = build(p);
        const line = lightLegsBeforeLine(week);
        week.workouts.forEach((day, i) => {
          const said = liftSessionPurpose(week, day, dates[i]) ?? "";
          const isLight = day.exercises.some(
            (ex) =>
              loadsTheLegs(ex) && ex.weight < (ex.preDeloadWeight ?? 0) * 0.8
          );
          if (isLight) {
            expect(line).toContain("half weight");
            expect(said).toContain("about half weight");
            expect(said).not.toContain("heavy leg work");
          }
          if (line) expect(said).not.toContain("at the same weights");
          else expect(said).toContain("at the same weights");
        });
      }),
      { numRuns: 60 }
    );
  });
});

/** The weights one lift has across the week's slots. */
function sameLift(lines: readonly string[], id: string): number[] {
  return lines
    .filter((x) => x.startsWith(`${id} `))
    .map((x) => Number(x.split(" ").at(-1)));
}

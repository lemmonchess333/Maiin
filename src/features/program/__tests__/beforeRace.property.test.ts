/**
 * The week before race week, over many people and a race on any day: a
 * session within the taper window of the race has its leg lifts at half weight, one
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
import type { LiftUnit } from "@/lib/liftLoad";
import { liftSessionPurpose } from "@/lib/liftSessionPurpose";
import { legsAtHalf, liftDatesOf, withLightLegs } from "../afterRace";
import {
  lightLegsBeforeLine,
  lightLegsFrom,
  relaidBeforeRace,
} from "../beforeRace";
import { loadsTheLegs } from "../easierToday";
import { lighterThan, planWeightOf } from "../fullLoad";
import { loadGridFor } from "../loadSteps";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { advanceWeek, resetToBaseSets } from "../programEngine";
import type { ProgramState, WorkoutDay } from "../programTypes";
import { applySessionProgression } from "../sessionCompletion";
import { swappedForToday } from "../sessionSwap";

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
  it("are light within the taper window of it, and nothing else in the week moves", () => {
    assertProperty(
      fc.property(people, (p) => {
        const { race, week, before, dates } = build(p);
        const from = plus(
          race,
          p.distance === "5k" || p.distance === "10k"
            ? -3
            : p.distance === "half"
              ? -4
              : -5
        );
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
          // With no day left to lift on, a session can still be done today.
          const last = left.at(-1) ?? today;
          out.workouts.forEach((day, i) => {
            const plain = before.workouts[i];
            const legs = (d: WorkoutDay) =>
              d.exercises.filter(loadsTheLegs).map((ex) => ex.weight);
            const within = last >= from && (left[i] ?? last) >= from;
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

  // The stand-in kept the light day's weight as its own (batch 4's fault):
  // a leg press swapped in five days before a race and kept was in the plan
  // at half, and swapped in again after it started from there.
  it("leave a lift swapped in on them its own weight, for next time and in the plan", () => {
    let kept = 0;
    assertProperty(
      fc.property(people, (p) => {
        const { week, roll } = build(p);
        const settings = {
          smallPlates: p.smallPlates,
          unit: p.unit as LiftUnit,
        };
        const at = week.workouts.findIndex((day) => legsAtHalf(week, day));
        if (at < 0) return;
        const { exercises } = week.workouts[at];
        const place = exercises.findIndex(
          (ex) => loadsTheLegs(ex) && ex.preDeloadWeight !== undefined
        );
        const slot = exercises[place];
        const other =
          slot.exerciseId === "leg-press" ? "hip-thrust" : "leg-press";
        const grid = loadGridFor(other, p.smallPlates, settings.unit);
        const full = grid.above(120);
        const last = [{ weight: full, reps: slot.reps }];
        const today = swappedForToday(slot, other, {
          lastSets: last,
          ...settings,
        });
        // As light as the slot, with its own weight behind it.
        expect(today.weight).toBeLessThan(full * 0.6);
        expect(planWeightOf(today)).toBe(full);
        const own = lighterThan(today)!;
        // The week after the race, or any other, from that light session.
        const after = swappedForToday(
          {
            ...slot,
            weight: slot.preDeloadWeight!,
            preDeloadWeight: undefined,
          },
          other,
          {
            lastSets: [
              { weight: today.weight, reps: today.reps, lighterThan: own },
            ],
            ...settings,
          }
        );
        expect(after.weight).toBe(full);
        // "Change my plan" on the light day itself.
        const ran = exercises.map((ex, i) => (i === place ? today : ex));
        const changed = applySessionProgression(week, at, {
          completionId: "s",
          date: TAPER,
          prescription: {
            exercises: ran,
            progressionBaseline: exercises,
            swaps: [{ index: place, keep: true }],
          },
          setLogs: ran.map((ex) =>
            Array.from({ length: ex.sets }, () => ({
              weight: ex.weight,
              reps: ex.reps,
              completed: true,
            }))
          ),
        });
        // After rollover the hybrid scheduler can move the whole workout.
        // Follow its original slot and verify the swap stayed in that workout.
        const checkSwap = (state: ProgramState) => {
          expect(slot.instanceId).toBeTruthy();
          const matches = state.workouts.flatMap((day) =>
            day.exercises
              .filter((ex) => ex.instanceId === slot.instanceId)
              .map((ex) => ({ day, ex }))
          );
          expect(matches).toHaveLength(1);
          expect(matches[0].day.dayName).toBe(week.workouts[at].dayName);
          expect(matches[0].ex.exerciseId).toBe(other);
          expect(planWeightOf(matches[0].ex)).toBe(full);
        };
        checkSwap(changed);
        const home = advanceWeek(
          roll(changed, RACE_WEEK, 0),
          p.experience as never,
          AFTER,
          null
        );
        checkSwap(home);
        kept++;
      }),
      { numRuns: 60 }
    );
    expect(kept).toBeGreaterThan(10);
  });

  // Three lifts, a Monday marathon and Monday's session missed: the deadlift
  // fell four days before it at its full weight.
  it("are light on the day a session is done, whichever were missed before it", () => {
    let moved = 0;
    assertProperty(
      fc.property(people, fc.array(fc.boolean()), (p, trains) => {
        const { race, week, before, dates, weekSchedule } = build(p);
        const from = lightLegsFrom(week.runPlan)!;
        let state = week;
        for (let k = 0; k < 7; k++) {
          const today = plus(TAPER, k);
          const relaid = relaidBeforeRace(state, weekSchedule, today);
          if (relaid) {
            moved++;
            state = { ...state, workouts: relaid };
          }
          // Opened again the same day, nothing moves.
          expect(relaidBeforeRace(state, weekSchedule, today)).toBeNull();
          const next = state.workouts.findIndex((day) => !day.completed);
          if (next < 0) return;
          // The next session, lifted today or on the next day to lift.
          const on = dates.find((date) => date >= today) ?? today;
          const plain = before.workouts[next];
          expect(state.workouts[next], `${today} ${race}`).toEqual({
            ...(on >= from ? light(plain, p) : plain),
          });
          if (dates.includes(today) && trains[k])
            state = {
              ...state,
              workouts: state.workouts.map((day, i) =>
                i === next ? { ...day, completed: true } : day
              ),
            };
        }
      }),
      { numRuns: 60 }
    );
    expect(moved).toBeGreaterThan(5);
  });

  it("are the plan's own again once the race is moved out of these weeks", () => {
    assertProperty(
      fc.property(
        people,
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 5, max: 12 }),
        fc.integer({ min: 0, max: 6 }),
        (p, saveDay, weeks, sooner) => {
          const { input, week } = build(p);
          const today = plus(TAPER, saveDay);
          const save = (targetDate: string, state: ProgramState) =>
            buildPlan({
              ...input,
              currentDate: today,
              existingState: state,
              preserveHistory: true,
              previousExperience: p.experience,
              previousSessionMinutes: p.minutes,
              previousLimits: { injuries: [], equipment: p.equipment },
              raceGoal: { distance: p.distance, targetDate },
            } as unknown as PlanBuilderInput).programState;
          const own = (state: ProgramState) =>
            state.workouts.map((day) =>
              day.exercises.map((ex) => `${ex.exerciseId} ${ex.weight}`)
            );
          const race = plus(RACE_WEEK, p.raceDay);
          const later = save(plus(race, weeks * 7), week);
          expect(later.raceWeek).toBeUndefined();
          expect(later.currentPhase).toBe("progression");
          expect(lightLegsBeforeLine(later)).toBeNull();
          expect(own(later)).toEqual(
            resetToBaseSets(week.workouts).map((day) =>
              day.exercises.map((ex) => `${ex.exerciseId} ${ex.weight}`)
            )
          );
          expect(later.workouts.some((day) => day.skipped)).toBe(false);

          // A day or more sooner, into this week, and back again.
          const soon = plus(TAPER, sooner);
          if (soon <= today) return;
          const back = save(race, save(soon, week));
          const there = save(race, week);
          expect(back.raceWeek).toBe(there.raceWeek);
          expect(own(back)).toEqual(own(there));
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

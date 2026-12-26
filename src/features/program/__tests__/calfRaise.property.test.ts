/**
 * A calf raise every week for people who run (`calfRaise.ts`), over made-up
 * people: any kit, level, goal, length, days, sore area and pull-up answer.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import { isCalfRaise, withCalfRaise, withCalfRaiseChoice } from "../calfRaise";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { sessionFits } from "../sessionFit";
import { isLowerBodyDay } from "../easierToday";
import type { ProgramState, WorkoutDay } from "../programTypes";

const person = fc.record({
  equipment: fc.constantFrom("full_gym", "home_gym", "minimal", "no_equipment"),
  experience: fc.constantFrom("beginner", "intermediate", "advanced"),
  primaryGoal: fc.constantFrom(
    "general",
    "strength",
    "hypertrophy",
    "running",
    "fat_loss"
  ),
  sessionMinutes: fc.constantFrom(30, 45, 60, 75),
  liftDays: fc.integer({ min: 1, max: 6 }),
  weeklyRunDays: fc.integer({ min: 1, max: 5 }),
  injuries: fc.subarray(["knee", "lower_back", "shoulder", "wrist", "elbow"], {
    maxLength: 2,
  }),
  pullUps: fc.constantFrom(undefined, 0, 1, 5),
  sex: fc.constantFrom("female", "male"),
  bodyweightKg: fc.integer({ min: 48, max: 110 }),
});
type Person = typeof person extends fc.Arbitrary<infer T> ? T : never;

const answers = (p: Person, more: Partial<PlanBuilderInput> = {}) =>
  ({
    nutritionPhase: "recomp",
    preferredSplit: "auto",
    runMode: "structured",
    currentDate: "2026-12-21",
    ...p,
    ...more,
  }) as unknown as PlanBuilderInput;
const build = (p: Person, more?: Partial<PlanBuilderInput>) =>
  buildPlan(answers(p, more)).programState as ProgramState;
const calves = (days: readonly WorkoutDay[]) =>
  days.flatMap((d) => d.exercises).filter(isCalfRaise);

describe("a runner's week keeps a calf raise", () => {
  it("is there unless every leg day is full with nothing left to give, fits, and is never past the legs' days", () => {
    let without = 0;
    let runs = 0;
    assertProperty(
      fc.property(person, (p) => {
        const { workouts } = build(p);
        runs += 1;
        if (calves(workouts).length === 0) {
          without += 1;
          // Nothing left to give: two sets of the bodyweight raise do not
          // fit any leg day with each supporting lift at two.
          for (const day of workouts.filter(isLowerBodyDay)) {
            const least = day.exercises.map((ex) => ({
              ...ex,
              sets:
                ex.isAccessory && ex.repUnit !== "seconds"
                  ? Math.min(ex.sets, 2)
                  : ex.sets,
            }));
            expect(least.every((ex) => !isCalfRaise(ex))).toBe(true);
            const [lift] = day.exercises.filter((ex) => ex.isAccessory);
            if (!lift) continue;
            const raise = {
              ...lift,
              instanceId: "calf",
              exerciseId: "single-leg-calf-raise",
              movementCategory: "knee_dominant" as const,
              weight: 0,
              sets: 2,
              reps: 15,
              supersetWith: undefined,
              restSeconds: undefined,
            };
            expect(sessionFits([...least, raise], p.sessionMinutes)).toBe(
              false
            );
          }
        }
        for (const day of workouts)
          for (const ex of day.exercises.filter(isCalfRaise)) {
            expect(ex.isAccessory).toBe(true);
            expect(ex.sets).toBeGreaterThanOrEqual(2);
            // Loaded only where the gym has the machine.
            if (p.equipment !== "full_gym") expect(ex.weight).toBe(0);
          }
      }),
      { numRuns: 150 }
    );
    // Tried on 1,920 plans, one in nine has no room; one-day and 30-minute
    // plans are most of them.
    expect(without / runs).toBeLessThan(0.3);
  });

  it("costs supporting sets and nothing else: every lift, main set and day stays", () => {
    assertProperty(
      fc.property(person, (p) => {
        // Someone who only lifts, whose week is as full as time made it; the
        // raise is a longer session's.
        const sizedTo = (sessionMinutes: Person["sessionMinutes"]) =>
          build({ ...p, sessionMinutes }, {
            runMode: "freeform",
            weeklyRunDays: 0,
          } as Partial<PlanBuilderInput>).workouts;
        const drafted = sizedTo(75);
        const week = sizedTo(p.sessionMinutes);
        fc.pre(calves(week).length === 0);
        const out = withCalfRaise(week, drafted, {
          minutes: p.sessionMinutes,
          experience: p.experience,
          unloaded: (ex) => ({
            ...ex,
            exerciseId: "single-leg-calf-raise",
            weight: 0,
          }),
        });
        const without = out.map((day) => ({
          ...day,
          exercises: day.exercises.filter((ex) => !isCalfRaise(ex)),
        }));
        expect(calves(out).length).toBeLessThanOrEqual(1);
        without.forEach((day, d) => {
          expect(day.exercises.map((ex) => ex.exerciseId)).toEqual(
            week[d].exercises.map((ex) => ex.exerciseId)
          );
          day.exercises.forEach((ex, i) => {
            const was = week[d].exercises[i];
            expect(ex.weight).toBe(was.weight);
            if (!was.isAccessory) expect(ex.sets).toBe(was.sets);
            else expect(ex.sets).toBeGreaterThanOrEqual(Math.min(2, was.sets));
          });
          if (out[d].exercises.length > week[d].exercises.length) {
            expect(isLowerBodyDay(week[d])).toBe(true);
            expect(sessionFits(out[d].exercises, p.sessionMinutes)).toBe(true);
          } else expect(out[d]).toEqual(week[d]);
        });
      }),
      { numRuns: 150 }
    );
  });

  it("leaves someone who does not run, and a plan someone has, as they were", () => {
    assertProperty(
      fc.property(person, (p) => {
        const has = build(p);
        // The person's own plan with none in it, saved with a new weight.
        const none = {
          ...has,
          workouts: has.workouts.map((day) => ({
            ...day,
            exercises: day.exercises.filter((ex) => !isCalfRaise(ex)),
          })),
        };
        const saved = build(p, {
          existingState: none,
          preserveHistory: true,
          previousExperience: p.experience,
          previousPullUps: p.pullUps,
        } as Partial<PlanBuilderInput>);
        expect(calves(saved.workouts)).toEqual([]);
      }),
      { numRuns: 60 }
    );
  });

  it("stays out of days built again once the person took it out", () => {
    // A 45-minute runner whose week only has one because this puts it back.
    const p = {
      equipment: "full_gym",
      experience: "intermediate",
      primaryGoal: "running",
      sessionMinutes: 45,
      liftDays: 2,
      weeklyRunDays: 3,
      injuries: [],
      pullUps: undefined,
      sex: "male",
      bodyweightKg: 74,
    } as unknown as Person;
    const has = build(p);
    expect(calves(has.workouts)).toHaveLength(1);
    const without = {
      ...has,
      workouts: has.workouts.map((day) => ({
        ...day,
        exercises: day.exercises.filter((ex) => !isCalfRaise(ex)),
      })),
    };
    const again = (existingState: ProgramState) =>
      calves(
        build(p, {
          existingState,
          preserveHistory: true,
          rebuildLiftDays: true,
        } as Partial<PlanBuilderInput>).workouts
      ).length;
    // A plan that never had one gets one when it is built again.
    expect(again(without)).toBe(1);
    // Taken out by the person, it stays out, whatever the weeks since hold.
    const out = withCalfRaiseChoice(has, without);
    expect(out.calfRaiseOut).toBe(true);
    expect(again(out)).toBe(0);
    // And the next plan built after that one still knows.
    const next = build(p, {
      existingState: out,
      preserveHistory: true,
      rebuildLiftDays: true,
      liftDays: 3,
    } as Partial<PlanBuilderInput>);
    expect(calves(next.workouts)).toEqual([]);
    expect(next.calfRaiseOut).toBe(true);
    // Put back, it is theirs again.
    const back = withCalfRaiseChoice(out, {
      ...out,
      workouts: has.workouts,
    });
    expect(back).not.toHaveProperty("calfRaiseOut");
    expect(again(back)).toBe(1);
  });

  it("leaves one out that the builders' own week had time for", () => {
    // 90 minutes: sizing keeps the drafted calf raise, so nothing had to put
    // one back, and leaving it out has to happen before the sizing.
    assertProperty(
      fc.property(person, (p) => {
        const has = build(p);
        const out: ProgramState = { ...has, calfRaiseOut: true };
        out.workouts = out.workouts.map((day) => ({
          ...day,
          exercises: day.exercises.filter((ex) => !isCalfRaise(ex)),
        }));
        const again = build(p, {
          existingState: out,
          preserveHistory: true,
          rebuildLiftDays: true,
        } as Partial<PlanBuilderInput>);
        expect(calves(again.workouts)).toEqual([]);
        expect(again.calfRaiseOut).toBe(true);
        for (const day of again.workouts)
          expect(day.exercises.length).toBeGreaterThan(0);
      }),
      { numRuns: 80 }
    );
  });

  it("goes past the day off after a half in a week built again", () => {
    // A half on Sunday, two lifts, on Monday and Friday: Monday has nothing
    // heavy for the legs, and is where the raise goes in any other week.
    for (const equipment of ["full_gym", "home_gym"]) {
      const p = {
        equipment,
        experience: "intermediate",
        primaryGoal: "running",
        sessionMinutes: 60,
        liftDays: 2,
        weeklyRunDays: 3,
        injuries: [],
        pullUps: undefined,
        sex: "male",
        bodyweightKg: 74,
      } as unknown as Person;
      const dayOf = (raced: Partial<ProgramState>) =>
        build(p, {
          currentDate: "2027-04-12",
          preserveHistory: true,
          rebuildLiftDays: true,
          existingState: {
            ...build(p),
            liftWeekKey: "2027-04-12",
            ...raced,
          },
        } as unknown as Partial<PlanBuilderInput>).workouts.findIndex((d) =>
          d.exercises.some(isCalfRaise)
        );
      expect(dayOf({})).toBe(0);
      expect(
        dayOf({
          raceWeek: "after",
          raceRun: { distance: "half", targetDate: "2027-04-11" },
          currentPhase: "deload",
        })
      ).toBe(1);
    }
  });

  it("goes on another day than one the legs are off after a race", () => {
    const p = {
      equipment: "full_gym",
      experience: "intermediate",
      primaryGoal: "running",
      sessionMinutes: 45,
      liftDays: 3,
      weeklyRunDays: 3,
      injuries: [],
      pullUps: undefined,
      sex: "male",
      bodyweightKg: 74,
    } as unknown as Person;
    const drafted = build(p).workouts;
    const week = drafted.map((day) => ({
      ...day,
      exercises: day.exercises.filter((ex) => !isCalfRaise(ex)),
    }));
    const at = (legsOff: number[]) =>
      withCalfRaise(week, drafted, {
        minutes: 45,
        experience: "intermediate",
        legsOff: new Set(legsOff),
        unloaded: (ex) => ex,
      }).findIndex((day) => day.exercises.some(isCalfRaise));
    const first = at([]);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(at([first])).not.toBe(first);
    // Every day off: the plan still has it.
    expect(at([0, 1, 2])).toBe(first);
  });
});

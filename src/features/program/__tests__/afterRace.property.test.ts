/**
 * The three weeks after a marathon or longer, over many plans: a leg lift's
 * weight only climbs. The first week had half weights for five days, then
 * the plan's own on day 6, and the second week came down to a step back, so
 * the heaviest squats of the fortnight came first (owner, 25 December 2026).
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { isBodyweightExerciseId } from "@/lib/exercises";
import { liftSessionPurpose } from "@/lib/liftSessionPurpose";
import { loadsTheLegs } from "../easierToday";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { advanceWeek, resetToBaseSets } from "../programEngine";
import { applySessionProgression } from "../sessionCompletion";
import { loadGridFor } from "../loadSteps";
import type { LastSet } from "../lastSets";
import {
  loweringOf,
  type ProgramExercise,
  type ProgramState,
} from "../programTypes";

const EPS = 1e-6;
/** The Monday of race week, and of the three weeks after it. */
const RACE_WEEK = "2027-04-12";
const plus = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));
const [FIRST, SECOND, THIRD] = [7, 14, 21].map((n) => plus(RACE_WEEK, n));

const SAVES = [
  "none",
  "length",
  "days",
  "days twice",
  "next race",
  "injury",
  "kit",
] as const;
type Save = (typeof SAVES)[number];
interface Setup {
  liftDays: number;
  runDays: number;
  goal: string;
  experience: string;
  equipment: string;
  minutes: number;
  unit: "kg" | "lbs";
  smallPlates: boolean;
  distance: string;
  raceDay: number;
  /** The plan's weights, as a share of the ones setup starts at. */
  strength: number;
  /** Lifts lowered after two misses, on their way back up. */
  climbing: boolean;
  /** Lifts whose last session was a step under the plan's weight. */
  held: boolean;
  bookedOnRaceDay: boolean;
  /** Sessions done in the first and second week, and a save made then. */
  done: [number, number];
  saves: [Save, Save];
  soreArea: string;
  saveDay: number;
}

const setups: fc.Arbitrary<Setup> = fc.record({
  liftDays: fc.integer({ min: 2, max: 7 }),
  runDays: fc.integer({ min: 2, max: 6 }),
  goal: fc.constantFrom("general", "running", "strength", "hypertrophy"),
  experience: fc.constantFrom("beginner", "intermediate", "advanced"),
  equipment: fc.constantFrom("full_gym", "home_gym", "minimal"),
  minutes: fc.constantFrom(45, 60, 90),
  unit: fc.constantFrom("kg" as const, "lbs" as const),
  smallPlates: fc.boolean(),
  distance: fc.constantFrom("marathon", "50k", "50mi", "100k"),
  raceDay: fc.integer({ min: 0, max: 6 }),
  strength: fc.double({ min: 0.3, max: 2.5, noNaN: true }),
  climbing: fc.boolean(),
  held: fc.boolean(),
  bookedOnRaceDay: fc.boolean(),
  done: fc.tuple(
    fc.integer({ min: 0, max: 7 }),
    fc.integer({ min: 0, max: 7 })
  ),
  saves: fc.tuple(
    fc.constantFrom<Save>(...SAVES),
    fc.constantFrom<Save>(...SAVES)
  ),
  soreArea: fc.constantFrom("knee", "lower_back"),
  saveDay: fc.integer({ min: 0, max: 6 }),
});

/** Every loaded leg lift, by its slot in the plan. */
const legsOf = (state: ProgramState) =>
  state.workouts.flatMap((day, index) =>
    day.exercises
      .filter((ex) => loadsTheLegs(ex) && planWeight(ex) > 0)
      .map((ex) => ({ ex, day, index }))
  );
/** What the sessions done have on record, lift by lift. */
const recordsOf = (state: ProgramState) =>
  state.workouts
    .filter((d) => d.completed)
    .map((d) => [
      d.dayName,
      ...d.exercises.filter(loadsTheLegs).map((ex) => ex.performanceHistory),
    ]);
/** The weight the plan has for a lift, behind any lighter one. */
const planWeight = (ex: ProgramExercise) => {
  const lowering = loweringOf(ex);
  return Math.max(
    ex.weight,
    ex.preDeloadWeight ?? 0,
    lowering?.unit === "kg" ? lowering.from : 0
  );
};
/** The weight a lift was at before the race, behind this week's. */
const workWeight = (ex: ProgramExercise) =>
  Math.max(ex.weight, ex.preDeloadWeight ?? 0);
const repsOf = (ex: ProgramExercise) => ex.baseReps ?? ex.reps;
const at = (ex: ProgramExercise) => `${ex.exerciseId} ${ex.weight}`;

const DAYS_TWICE: Save[] = ["days", "days"];
const newDays = (kind: Save) => kind === "days" || kind === "days twice";

/** The next sessions of the week done as they ask, on these days, and each
 *  lift's sets kept as its last (`sets`). */
function lift(
  state: ProgramState,
  dates: string[],
  sets: Map<string, LastSet[]>
): ProgramState {
  let next = state;
  for (const date of dates) {
    const index = next.workouts.findIndex((d) => !d.completed && !d.skipped);
    if (index < 0) return next;
    const { exercises } = next.workouts[index];
    for (const ex of exercises)
      if (ex.weight > 0)
        sets.set(
          ex.exerciseId,
          Array.from({ length: ex.sets }, () => ({
            weightKg: ex.weight,
            reps: ex.reps,
          }))
        );
    next = applySessionProgression(next, index, {
      completionId: date,
      date,
      prescription: { exercises, progressionBaseline: exercises },
      setLogs: exercises.map((ex) =>
        Array.from({ length: ex.sets }, () => ({
          weight: ex.weight,
          reps: ex.reps,
          completed: true,
        }))
      ),
    });
    next = {
      ...next,
      workouts: next.workouts.map((d, i) =>
        i === index ? { ...d, completed: true } : d
      ),
    };
  }
  return next;
}

/** The same plan in a week no race is behind, at its own weights. */
function ordinaryWeek(state: ProgramState): ProgramState {
  const { raceWeek: _week, raceRun: _race, runPlan: _run, ...plan } = state;
  return {
    ...plan,
    currentPhase: "progression",
    workouts: resetToBaseSets(state.workouts).map((day) => ({
      ...day,
      exercises: day.exercises.map((ex) => {
        const { lowered, ...own } = ex;
        return lowered?.unit === "kg" ? { ...own, weight: lowered.from } : ex;
      }),
    })),
  };
}

function season(setup: Setup) {
  const race = plus(RACE_WEEK, setup.raceDay);
  const input = {
    primaryGoal: setup.goal,
    experience: setup.experience,
    nutritionPhase: "recomp",
    bodyweightKg: 74,
    liftDays: setup.liftDays,
    equipment: setup.equipment,
    sessionMinutes: setup.minutes,
    runMode: "race_prep",
    weeklyRunDays: setup.runDays,
    raceGoal: { distance: setup.distance, targetDate: race },
    injuries: [],
    currentDate: "2027-01-04",
    preserveHistory: false,
    smallPlates: setup.smallPlates,
    loadUnit: setup.unit,
  } as unknown as PlanBuilderInput;
  const built = buildPlan(input);
  const grid = (id: string) => loadGridFor(id, setup.smallPlates, setup.unit);
  /** A plan some months in: its own weights, with sessions behind them. */
  const own = (ex: ProgramExercise): ProgramExercise => {
    if (!(ex.weight > 0)) return ex;
    const steps = grid(ex.exerciseId);
    const from = Math.max(
      ex.exerciseId === "squat" || ex.exerciseId === "deadlift" ? 25 : 0,
      ex.weight * setup.strength
    );
    const plan = steps.nearest(from) || steps.above(0);
    const under = steps.below(plan) || plan;
    const climbs = setup.climbing && under < plan;
    const weight = climbs ? under : plan;
    const last = (setup.held && steps.below(weight)) || weight;
    return {
      ...ex,
      weight,
      ...(climbs
        ? {
            lowered: {
              exerciseId: ex.exerciseId,
              from: plan,
              unit: "kg",
              target: ex.reps,
              shown: true,
            } as const,
          }
        : {}),
      performanceHistory: [
        {
          date: "2027-04-05",
          weight: last,
          repsCompleted: ex.reps,
          repsTarget: ex.reps,
        },
      ],
      lastPerformance: {
        sets: ex.sets,
        reps: ex.reps,
        weight: last,
        completed: true,
      },
    };
  };
  let raceWeek: ProgramState = {
    ...built.programState,
    raceWeek: "race",
    currentPhase: "deload",
    liftWeekKey: RACE_WEEK,
    runPlan: {
      mode: "race_prep",
      raceGoal: { distance: setup.distance, targetDate: race },
      ...(setup.bookedOnRaceDay ? {} : { phase: "recovery" }),
    },
    workouts: built.programState.workouts.map((day, i) => ({
      ...day,
      exercises: day.exercises.map(own),
      completed: i === 0,
      skipped: i > 0,
    })),
  };
  let schedule = built.weekSchedule;
  let current = input;
  /** The person's saved sessions, which a save reads as Settings does. */
  const lastSets = new Map<string, LastSet[]>();
  /** What a new sore area or new kit gives in a week with no race. */
  let ordinary: ReturnType<typeof buildPlan> | undefined;
  const save = (
    state: ProgramState,
    kind: Save,
    today: string
  ): ProgramState => {
    ordinary = undefined;
    if (kind === "none") return state;
    const next = {
      ...current,
      currentDate: today,
      existingState: state,
      preserveHistory: true,
      previousExperience: setup.experience,
      previousSessionMinutes: current.sessionMinutes,
      ...(kind === "length"
        ? { sessionMinutes: current.sessionMinutes === 60 ? 45 : 60 }
        : {}),
      ...(kind === "injury" ? { injuries: [setup.soreArea] } : {}),
      ...(kind === "kit"
        ? {
            equipment:
              current.equipment === "full_gym" ? "home_gym" : "full_gym",
          }
        : {}),
      previousLimits: {
        injuries: current.injuries,
        equipment: current.equipment,
      },
      lastSets,
      ...(kind === "days"
        ? { liftDays: current.liftDays === 7 ? 3 : current.liftDays + 1 }
        : {}),
      raceGoal: { distance: "10k", targetDate: "2027-08-01" },
    } as PlanBuilderInput;
    const out = buildPlan(next);
    if (kind === "injury" || kind === "kit")
      ordinary = buildPlan({ ...next, existingState: ordinaryWeek(state) });
    current = next;
    schedule = out.weekSchedule;
    return out.programState;
  };
  const roll = (state: ProgramState, week: string) =>
    advanceWeek(state, setup.experience as never, week, null, {
      weekSchedule: schedule,
    });
  if (setup.bookedOnRaceDay) raceWeek = save(raceWeek, "next race", race);
  return {
    race,
    raceWeek,
    save,
    roll,
    grid,
    lastSets,
    ordinary: () => ordinary?.programState,
    schedule: () => schedule,
  };
}

describe("the weeks after a marathon or longer", () => {
  it("only climb, on every leg lift, whatever is saved in them", () => {
    let later = 0;
    let saved = 0;
    assertProperty(
      fc.property(setups, (setup) => {
        const {
          race,
          raceWeek,
          save,
          roll,
          grid,
          schedule,
          lastSets,
          ordinary,
        } = season(setup);
        const lastFree = plus(race, 5);
        const onTheKit = (state: ProgramState) => {
          for (const { ex } of legsOf(state))
            expect(
              Math.abs(grid(ex.exerciseId).nearest(ex.weight) - ex.weight),
              at(ex)
            ).toBeLessThan(EPS);
        };
        /** The week's days to lift, Monday first. */
        const liftDays = (week: string) =>
          Array.from({ length: 7 }, (_, n) => plus(week, n)).filter((date) => {
            const { type } = schedule().find(
              (d) => d.day === parseLocalDate(date).getDay()
            )!;
            return type === "lift" || type === "both";
          });
        /** The date each session still to do falls on, by its place. */
        const datesOf = (state: ProgramState, free: string[]) => {
          const waiting = state.workouts.flatMap((d, i) =>
            d.completed || d.skipped ? [] : [i]
          );
          return new Map(waiting.map((index, k) => [index, free[k]]));
        };
        /** What the first week asked of each slot, before it was lifted. */
        const asked = new Map<
          string,
          {
            lift: string;
            weight: number;
            plan: number;
            work: number;
            reps: number;
          }
        >();
        /** That, for a slot still comparable to it. Days built again give a
         *  slot other reps, and one weight to a lift that had two. */
        let rebuilt = false;
        const askedOf = (ex: ProgramExercise, state: ProgramState) => {
          const before = asked.get(ex.instanceId!);
          if (before?.lift !== ex.exerciseId) return undefined;
          if (!rebuilt) return before;
          const alike =
            [...asked.values()]
              .filter((b) => b.lift === ex.exerciseId)
              .every((b) => b.plan === before.plan && b.reps === repsOf(ex)) &&
            legsOf(state)
              .filter((now) => now.ex.exerciseId === ex.exerciseId)
              .every((now) => repsOf(now.ex) === repsOf(ex));
          return alike ? before : undefined;
        };
        /** The most a lift put in another's place may be asked for: what the
         *  same save gives it in an ordinary week of the plan's weights. */
        const standIns = new Map<string, { lift: string; most: number }>();
        const swapped = (was: ProgramState, now: ProgramState) => {
          const plain = new Map(
            ordinary()?.workouts.flatMap((d) =>
              d.exercises.map((ex) => [ex.instanceId!, ex])
            )
          );
          const old = new Map(
            was.workouts.flatMap((d) =>
              d.exercises.map((ex) => [ex.instanceId!, ex])
            )
          );
          for (const { ex } of legsOf(now)) {
            const from = old.get(ex.instanceId!);
            if (!from || from.exerciseId === ex.exerciseId) continue;
            const own = plain.get(ex.instanceId!);
            if (own?.exerciseId === ex.exerciseId)
              standIns.set(ex.instanceId!, {
                lift: ex.exerciseId,
                most: own.weight,
              });
          }
        };
        /** Days built again keep each lift's own weight, where the lift had
         *  one weight and its reps stay the same. */
        const builtAgain = (was: ProgramState, now: ProgramState) => {
          const old = legsOf(was).map(({ ex }) => ex);
          const built = legsOf(now).map(({ ex }) => ex);
          for (const ex of built) {
            const same = old.filter((b) => b.exerciseId === ex.exerciseId);
            const [own] = same;
            if (!own || isBodyweightExerciseId(ex.exerciseId)) continue;
            // One never lifted and never lightened is still a first guess.
            if (
              !own.performanceHistory.length &&
              planWeight(own) === own.weight
            )
              continue;
            if (
              same.every(
                (b) =>
                  planWeight(b) === planWeight(own) && b.weight === own.weight
              ) &&
              [...same, ...built]
                .filter((b) => b.exerciseId === ex.exerciseId)
                .every((b) => repsOf(b) === repsOf(ex))
            )
              expect(
                planWeight(ex),
                `${at(ex)} of ${planWeight(own)}, built again`
              ).toBeGreaterThanOrEqual(planWeight(own) - EPS);
          }
        };
        const saveIn = (state: ProgramState, kind: Save, today: string) => {
          let now = state;
          for (const one of kind === "days twice" ? DAYS_TWICE : [kind]) {
            const was = now;
            now = save(was, one, today);
            swapped(was, now);
            if (one === "days") builtAgain(was, now);
          }
          return now;
        };
        const noHeavierThanTheirOwn = (state: ProgramState) => {
          for (const { ex } of legsOf(state)) {
            const stand = standIns.get(ex.instanceId!);
            if (stand?.lift === ex.exerciseId)
              expect(planWeight(ex), `${at(ex)} stands in`).toBeLessThanOrEqual(
                stand.most + EPS
              );
          }
        };
        /** A plan's weight, or a plate under it for a lift built again: days
         *  changed there and back round it for other reps on the way. */
        const kept = (ex: ProgramExercise, plan: number) =>
          rebuilt ? grid(ex.exerciseId).below(plan) : plan;
        const readFirst = (state: ProgramState, free: string[]) => {
          expect(state.raceWeek).toBe("after");
          onTheKit(state);
          const dates = datesOf(state, free);
          // The same lift on one of the race's days is under its later one.
          const inside = legsOf(state).filter(({ day, index }) => {
            const date = dates.get(index);
            return !day.completed && date !== undefined && date <= lastFree;
          });
          for (const { ex, day, index } of legsOf(state))
            for (const early of inside)
              if (
                !day.completed &&
                (dates.get(index) ?? "9999") > lastFree &&
                early.ex.exerciseId === ex.exerciseId &&
                planWeight(early.ex) === planWeight(ex)
              )
                expect(early.ex.weight, at(ex)).toBeLessThanOrEqual(ex.weight);
          for (const { ex, day, index } of legsOf(state)) {
            if (day.completed) continue;
            const plan = planWeight(ex);
            const work = workWeight(ex);
            asked.set(ex.instanceId!, {
              lift: ex.exerciseId,
              weight: ex.weight,
              plan,
              work,
              reps: repsOf(ex),
            });
            const date = dates.get(index);
            // The words say which of the two it is.
            const says =
              liftSessionPurpose(state, day, date ?? plus(FIRST, 6)) ?? "";
            const half = says.includes("about half weight");
            const back = says.includes("a little lighter than your plan’s");
            if (date !== undefined && date > lastFree) {
              later++;
              // Lighter than before the race, a lift on its way back up
              // included, where the kit has anything lighter.
              if (grid(ex.exerciseId).below(work) >= 25)
                expect(ex.weight, `${at(ex)} on ${date}`).toBeLessThan(work);
              if (ex.weight < plan) expect(half || back, says).toBe(true);
            } else if (date !== undefined && work >= 60) {
              expect(ex.weight, `${at(ex)} on ${date}`).toBeLessThan(
                work * 0.65
              );
              expect(half, says).toBe(true);
            }
          }
        };

        let first = roll(raceWeek, FIRST);
        readFirst(first, liftDays(FIRST));
        const today = plus(FIRST, setup.saveDay);
        // The sessions done by then, the last of them on the last day to lift.
        const by = liftDays(FIRST).filter((date) => date <= today);
        const done = by.slice(Math.max(0, by.length - setup.done[0]));
        first = lift(first, done, lastSets);
        const records = recordsOf(first);
        first = saveIn(first, setup.saves[0], today);
        noHeavierThanTheirOwn(first);
        if (setup.saves[0] !== "none") {
          saved++;
          // A session done keeps its record.
          if (["length", "next race"].includes(setup.saves[0]))
            expect(recordsOf(first)).toEqual(records);
          asked.clear();
          readFirst(
            first,
            liftDays(FIRST).filter(
              (date) => date >= today && !done.includes(date)
            )
          );
        }

        let lifted = false;
        /** The second week's weights against the first's and the plan's. */
        let second = roll(first, SECOND);
        const readSecond = (state: ProgramState) => {
          expect(state.raceWeek).toBe("back");
          onTheKit(state);
          noHeavierThanTheirOwn(state);
          for (const { ex, day } of legsOf(state)) {
            expect(ex.preDeloadWeight).toBeUndefined();
            if (day.completed) continue;
            const plan = planWeight(ex);
            const steps = grid(ex.exerciseId);
            const before = askedOf(ex, state);
            // One step back from the weight before the race, never two. A
            // lift on its way back up was a step under its plan's then. A
            // slot built again for other reps rounds both weights, so it can
            // be a plate out, and so can a lift put in another's place.
            const work =
              before?.work ?? (setup.climbing ? steps.below(plan) : plan);
            const back = Math.min(steps.below(work), steps.nearest(work * 0.9));
            expect(ex.weight, `${at(ex)} of ${plan}`).toBeGreaterThanOrEqual(
              (rebuilt || !before ? steps.below(back) : back) - EPS
            );
            if (!before) continue;
            expect(
              ex.weight,
              `${at(ex)}, was ${before.weight} of ${before.plan}`
            ).toBeGreaterThanOrEqual(before.weight - EPS);
            expect(ex.weight, at(ex)).toBeLessThanOrEqual(before.plan + EPS);
            if (steps.below(before.work) >= 25 && !lifted)
              expect(ex.weight, at(ex)).toBeLessThan(before.work);
            // Never a step off a step: the plan's weight is still behind it.
            expect(plan, at(ex)).toBeGreaterThanOrEqual(
              kept(ex, before.plan) - EPS
            );
          }
        };
        readSecond(second);
        lifted = true;
        const start = new Map(
          legsOf(second).map(({ ex }) => [
            `${ex.instanceId} ${ex.exerciseId}`,
            ex.weight,
          ])
        );
        second = lift(
          second,
          liftDays(SECOND).slice(0, setup.done[1]),
          lastSets
        );
        // Lifted now, so they climb from here.
        standIns.clear();
        second = saveIn(second, setup.saves[1], plus(SECOND, setup.saveDay));
        rebuilt = newDays(setup.saves[1]);
        readSecond(second);

        // The third week is the plan's: every set, and each lift at its
        // weight or on its way there, never lighter than the second began.
        const third = roll(second, THIRD);
        expect(third.raceWeek).not.toBe("back");
        expect(third.currentPhase).toBe("progression");
        onTheKit(third);
        for (const { ex } of legsOf(third)) {
          expect(ex.preDeloadWeight).toBeUndefined();
          expect(ex.sets, at(ex)).toBe(ex.baseSets);
          const before = askedOf(ex, third);
          if (before)
            expect(planWeight(ex), at(ex)).toBeGreaterThanOrEqual(
              kept(ex, before.plan) - EPS
            );
          const from = start.get(`${ex.instanceId} ${ex.exerciseId}`);
          if (from !== undefined && (before || !rebuilt))
            expect(ex.weight, at(ex)).toBeGreaterThanOrEqual(from - EPS);
        }
      })
    );
    // The cases this is about were drawn.
    expect(later).toBeGreaterThan(100);
    expect(saved).toBeGreaterThan(20);
  });
});

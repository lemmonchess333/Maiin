/**
 * A lift swapped "for today" session after session: when Finish asks to
 * change the plan, and that "Keep my plan" is remembered (batch 5, F).
 */
import { describe, expect, it } from "vitest";
import { normalizeExercise, type ProgramExercise } from "../programTypes";
import type { SessionPrescription } from "../sessionCompletion";
import type { SessionSwap } from "../sessionSwap";
import {
  answerSwaps,
  finishSwaps,
  swapRunOf,
  type SwapQuestion,
} from "../swapRuns";
import type { Workout } from "@/lib/savedWorkouts";

const lift = (exerciseId: string, instanceId: string): ProgramExercise =>
  normalizeExercise({
    exerciseId,
    instanceId,
    name: exerciseId,
    sets: 3,
    reps: 6,
    weight: 60,
  });

interface Row {
  planned?: string;
  slot?: string;
  did?: string;
  swap?: Omit<SessionSwap, "index"> | null;
  /** No set done: skipped. */
  skipped?: boolean;
}
/** A saved session, one lift a row. */
function session(...rows: Row[]): Pick<Workout, "programmeCompletion"> {
  const swaps = rows.flatMap((row, index) =>
    row.swap === null || !row.did || row.did === (row.planned ?? "squat")
      ? []
      : [{ index, keep: false, ...row.swap }]
  );
  return {
    programmeCompletion: {
      context: {
        progression: {
          prescription: {
            exercises: rows.map((row) =>
              lift(row.did ?? row.planned ?? "squat", row.slot ?? "a")
            ),
            progressionBaseline: rows.map((row) =>
              lift(row.planned ?? "squat", row.slot ?? "a")
            ),
            ...(swaps.length > 0 ? { swaps } : {}),
          },
          setLogs: rows.map((row) => ({
            sets: row.skipped
              ? []
              : [{ weight: 60, reps: 6, completed: true, type: "working" }],
          })),
        },
      },
    } as never,
  };
}
const swapped = (over: Row = {}) => session({ did: "leg-press", ...over });
const squatted = (over: Row = {}) => session(over);
const pair = { slot: "a", planned: "squat", today: "leg-press" };
const offers = (saved: ReturnType<typeof session>[]) =>
  swapRunOf(pair, saved).offer;

describe("three sessions running", () => {
  it("today is the third, and the first two are not asked about", () => {
    expect(offers([])).toBe(false);
    expect(offers([swapped()])).toBe(false);
    expect(offers([swapped(), swapped()])).toBe(true);
    expect(offers([swapped(), swapped(), swapped(), squatted()])).toBe(true);
  });

  it("the planned lift done in between starts it again", () => {
    expect(offers([swapped(), squatted(), swapped(), swapped()])).toBe(false);
  });

  it("another exercise in its place breaks it too", () => {
    expect(offers([swapped(), swapped({ did: "hack-squat" })])).toBe(false);
  });

  it("a session that skipped the lift, or never had it, says nothing", () => {
    expect(
      offers([
        swapped(),
        session({ planned: "deadlift", slot: "d" }),
        squatted({ skipped: true }),
        {},
        swapped(),
      ])
    ).toBe(true);
  });

  it("an exercise the gym or an injury put there is not a swap for today", () => {
    expect(offers([swapped({ swap: null }), swapped()])).toBe(false);
  });

  it("counts one of two squat days on its own", () => {
    // Heavy on Monday swapped each time, light on Thursday done.
    const light = squatted({ slot: "b" });
    expect(offers([light, swapped(), light, swapped()])).toBe(true);
    expect(
      swapRunOf({ ...pair, slot: "b" }, [swapped(), light, swapped(), light])
        .offer
    ).toBe(false);
  });

  it("names the day where only one of two squat days is swapped", () => {
    const light = squatted({ slot: "b" });
    expect(swapRunOf(pair, [light, swapped(), light, swapped()])).toEqual({
      offer: true,
      inSlotOnly: true,
      planKept: false,
    });
    expect(swapRunOf(pair, [swapped(), swapped()]).inSlotOnly).toBe(false);
  });

  it("a swap on another gym's kit is not one of them, nor a break in them", () => {
    const away = swapped({ swap: { otherKit: true } });
    expect(offers([away, away])).toBe(false);
    expect(offers([swapped(), away])).toBe(false);
    expect(offers([swapped(), away, swapped()])).toBe(true);
  });

  it("counts both squat days together, and a plan rebuilt with new slots", () => {
    expect(offers([swapped({ slot: "b" }), swapped({ slot: "c" })])).toBe(true);
  });

  it("two squats in one session are one session", () => {
    const both = session(
      { did: "leg-press", slot: "a" },
      { did: "leg-press", slot: "b" }
    );
    expect(offers([both])).toBe(false);
    expect(offers([both, both])).toBe(true);
  });
});

describe("Finish's questions", () => {
  const today = (swaps: SessionSwap[]): SessionPrescription => ({
    exercises: [lift("leg-press", "a"), lift("db-bench", "p")],
    progressionBaseline: [lift("squat", "a"), lift("bench-press", "p")],
    swaps,
  });
  const run = [swapped(), swapped()];
  const all = () => true;

  it("asks about the third running on its own, then the usual one", () => {
    const first = finishSwaps(today([{ index: 0 }, { index: 1 }]), all, run);
    expect(first.question).toEqual({ kind: "plan", indexes: [0] });
    const answered = answerSwaps(first.prescription, first.question!, true);
    expect(answered.swaps![0]).toEqual({ index: 0, keep: true });
    const second = finishSwaps(answered, all, run);
    expect(second.question).toEqual({ kind: "today", indexes: [1] });
    const done = answerSwaps(second.prescription, second.question!, false);
    expect(done.swaps![1]).toEqual({ index: 1, keep: false });
    expect(finishSwaps(done, all, run).question).toBeNull();
  });

  it("Keep my plan is stored, and the next session is asked nothing", () => {
    const question: SwapQuestion = { kind: "plan", indexes: [0] };
    const kept = answerSwaps(today([{ index: 0 }]), question, false);
    expect(kept.swaps).toEqual([{ index: 0, keep: false, planKept: true }]);
    const next = finishSwaps(today([{ index: 0 }]), all, [
      swapped({ swap: { planKept: true } }),
      ...run,
    ]);
    expect(next.question).toBeNull();
    // Carried on, so it outlives the sessions that are read.
    expect(next.prescription.swaps).toEqual([
      { index: 0, keep: false, planKept: true },
    ]);
  });

  it("the answer holds after a squat in between", () => {
    expect(
      finishSwaps(today([{ index: 0 }]), all, [
        swapped(),
        swapped(),
        squatted(),
        swapped({ swap: { planKept: true } }),
      ]).question
    ).toBeNull();
  });

  it("offers no change of plan for an exercise the session already has", () => {
    const usual = { kind: "today", indexes: [0] };
    const planned = today([{ index: 0 }]);
    planned.progressionBaseline[1] = lift("leg-press", "p");
    planned.exercises[1] = lift("leg-press", "p");
    expect(finishSwaps(planned, all, run).question).toEqual(usual);
    // Two lifts swapped for the same one.
    const twice = today([{ index: 0 }, { index: 1 }]);
    twice.exercises[1] = lift("leg-press", "p");
    expect(finishSwaps(twice, all, run).question).toEqual({
      kind: "today",
      indexes: [0, 1],
    });
  });

  it("on another gym's kit offers no change, and keeps an answer given", () => {
    const away = finishSwaps(today([{ index: 0 }]), all, run, true);
    expect(away.question).toEqual({ kind: "today", indexes: [0] });
    expect(away.prescription.swaps).toEqual([{ index: 0, otherKit: true }]);
    const kept = finishSwaps(
      today([{ index: 0 }]),
      all,
      [swapped({ swap: { planKept: true } })],
      true
    );
    expect(kept.question).toBeNull();
    expect(kept.prescription.swaps).toEqual([
      { index: 0, keep: false, planKept: true },
    ]);
  });

  it("is about that swap alone: another exercise is asked about as usual", () => {
    const hack = today([{ index: 0 }]);
    hack.exercises[0] = lift("hack-squat", "a");
    expect(
      finishSwaps(hack, all, [swapped({ swap: { planKept: true } })]).question
    ).toEqual({ kind: "today", indexes: [0] });
  });

  it("asks the usual question when the saved sessions could not be read", () => {
    expect(finishSwaps(today([{ index: 0 }]), all, null).question).toEqual({
      kind: "today",
      indexes: [0],
    });
  });

  it("asks nothing about a swap with no set done, or one answered", () => {
    expect(
      finishSwaps(today([{ index: 0 }]), () => false, run).question
    ).toBeNull();
    const answered = today([{ index: 0, keep: true }]);
    const { prescription, question } = finishSwaps(answered, all, run);
    expect(question).toBeNull();
    expect(prescription).toBe(answered);
  });
});

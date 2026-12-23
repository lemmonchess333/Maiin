/** What the coach says between sets, and when they keep quiet. */
import { describe, expect, it } from "vitest";
import {
  cuedSetAt,
  holdCue,
  setCue,
  setUpCue,
  spokenCount,
  spokenLoad,
  type CuedSet,
} from "../liftCues";

const all = () => true;
const set = (over: Partial<CuedSet> = {}): CuedSet => ({
  exerciseId: "bench-press",
  name: "Bench Press",
  load: 80,
  unit: "kg",
  count: 8,
  timed: false,
  type: "working",
  ordinal: 2,
  last: null,
  ...over,
});

describe("as a set is logged: what to set up", () => {
  it("says nothing for the same exercise at the same weight", () => {
    expect(setUpCue(set({ ordinal: 1 }), set(), all)).toBeNull();
    // More reps at the same weight needs nothing set up: the rest's end says it.
    expect(setUpCue(set(), set({ count: 12 }), all)).toBeNull();
  });

  it("names a new exercise, its weight and its reps", () => {
    const row = set({ exerciseId: "row", name: "Cable Row", load: 62.5 });
    expect(setUpCue(set(), row, all)).toBe(
      "Next, Cable Row. 62.5 kilos, 8 reps."
    );
    expect(setUpCue(null, set(), all)).toBe(
      "Next, Bench Press. 80 kilos, 8 reps."
    );
  });

  it("gives a new weight without naming the exercise again", () => {
    expect(setUpCue(set(), set({ load: 82.5 }), all)).toBe(
      "Next set. 82.5 kilos, 8 reps."
    );
  });

  it("leaves out a weight there isn't", () => {
    const plank = set({
      exerciseId: "plank",
      name: "Plank",
      load: 0,
      count: 45,
      timed: true,
    });
    expect(setUpCue(set(), plank, all)).toBe("Next, Plank. 45 seconds.");
    // Taking the weight off is a change, and there is none to give.
    expect(setUpCue(set(), set({ load: 0 }), all)).toBe("Next set. 8 reps.");
  });

  it("falls back to plainer words for what nobody recorded", () => {
    const own = set({ exerciseId: "mine", name: "Kennedy Press", load: 61.3 });
    const recorded = (s: string) => !/Kennedy|61\.3/.test(s);
    expect(setUpCue(set(), own, recorded)).toBe(
      "Next exercise. New weight. 8 reps."
    );
    expect(setUpCue(own, { ...own, load: 80 }, recorded)).toBe(
      "Next set. 80 kilos, 8 reps."
    );
  });
});

describe("as a rest ends: the set to do", () => {
  it.each([
    [{}, "Set 2. 8 reps."],
    [{ type: "warmup", ordinal: 1, count: 5 }, "Warm-up. 5 reps."],
    [{ last: "exercise" }, "Last set. 8 reps."],
    [{ last: "workout" }, "Last set of the day. 8 reps."],
    [{ type: "failure" }, "Set 2. To failure."],
    [{ timed: true, count: 30 }, "Set 2. 30 seconds."],
    [{ count: 1 }, "Set 2. 1 rep."],
    [{ count: 0 }, "Set 2."],
  ] as [Partial<CuedSet>, string][])("%j: %s", (over, said) => {
    expect(setCue(set(over), all)).toBe(said);
  });

  it("still speaks when the numbers were never recorded", () => {
    expect(setCue(set({ ordinal: 40, count: 200 }), (s) => !/\d/.test(s))).toBe(
      "Next set."
    );
  });
});

describe("the figures", () => {
  it("are one or many", () => {
    expect(spokenLoad(1, "kg")).toBe("1 kilo");
    expect(spokenLoad(82.5, "kg")).toBe("82.5 kilos");
    expect(spokenLoad(135, "lbs")).toBe("135 pounds");
    expect(spokenCount(set({ count: 1, timed: true }))).toBe("1 second");
  });
});

describe("a hold", () => {
  it("is halfway once, counts the last five, and is done", () => {
    const said = (target: number) =>
      Array.from({ length: target + 1 }, (_, i) => target - i)
        .map((left) => holdCue(left, target))
        .filter(Boolean);
    const count = ["5.", "4.", "3.", "2.", "1.", "Done."];
    expect(said(45)).toEqual(["Halfway.", ...count]);
    expect(said(10)).toEqual(count);
    // The start is the person's own tap: nothing talks over it.
    expect(said(5)).toEqual(count.slice(1));
  });
});

describe("the set at a place in the workout", () => {
  const exercises = [
    { exerciseId: "bench-press", name: "Bench Press" },
    { exerciseId: "plank", name: "Plank", repUnit: "seconds" as const },
  ];
  const log = (completed: boolean, over = {}) => ({
    type: "working",
    weight: 80,
    reps: 8,
    completed,
    ...over,
  });
  const plank = (completed: boolean) => log(completed, { weight: 0, reps: 45 });

  it("numbers it among its kind and knows which one is last", () => {
    const logs = [
      [log(true, { type: "warmup", weight: 40 }), log(true), log(false)],
      [plank(false)],
    ];
    expect(
      cuedSetAt(exercises, logs, { exerciseIndex: 0, setIndex: 2 }, "kg")
    ).toMatchObject({ load: 80, count: 8, ordinal: 2, last: "exercise" });
    logs[0][2] = log(true);
    expect(
      cuedSetAt(exercises, logs, { exerciseIndex: 1, setIndex: 0 }, "kg")
    ).toMatchObject({ load: 0, count: 45, timed: true, last: "workout" });
  });

  it("is the weight on the screen, in the lifter's unit", () => {
    const at = { exerciseIndex: 0, setIndex: 0 };
    const on175 = [[log(false, { weight: 79.4 })]];
    expect(cuedSetAt(exercises, on175, at, "lbs")?.load).toBe(175);
    expect(cuedSetAt(exercises, [[log(false)]], null, "kg")).toBeNull();
  });
});

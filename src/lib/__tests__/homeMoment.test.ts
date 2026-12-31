// @vitest-environment jsdom — the finish screen's note is in localStorage.
import { beforeEach, describe, expect, it } from "vitest";
import {
  homeMoment,
  liftInSentence,
  momentWords,
  type HomeMoment,
  type HomeMomentInput,
  type MomentUnits,
} from "@/lib/homeMoment";
import {
  keepFirstRunWhenKnown,
  keepReward,
  readReward,
  rewardIn,
  type LastReward,
} from "@/lib/lastReward";
import type { Workout } from "@/lib/savedWorkouts";

const MONDAY = "2027-01-04";
const TUESDAY = "2027-01-05";

const workout = (over: Partial<Workout> = {}) =>
  ({
    id: "w1",
    date: MONDAY,
    exercises: [
      {
        exerciseId: "squat",
        exerciseName: "Barbell Squat",
        sets: [
          { reps: 10, weightKg: 57.5 },
          { reps: 8, weightKg: 57.5 },
        ],
      },
    ],
    ...over,
  }) as unknown as Workout;

const best: LastReward = {
  sport: "lift",
  id: "w1",
  day: MONDAY,
  first: false,
  best: { kind: "pr", exercise: "Barbell Squat", weightKg: 57.5, reps: 10 },
  exerciseId: "squat",
  setBefore: { weightKg: 57.5, reps: 9 },
};
const firstRun: LastReward = {
  sport: "run",
  id: "r1",
  day: MONDAY,
  first: true,
  best: null,
  meters: 5000,
  seconds: 1800,
};
const review: HomeMomentInput["review"] = {
  week: { title: "Week nine", kicker: "Last week", number: 9 },
  weekKey: "2026-12-28",
  lifts: 2,
  runs: 1,
  tonnageKg: 4013,
  meters: 5000,
};

const on = (over: Partial<HomeMomentInput>) =>
  homeMoment({
    todayKey: TUESDAY,
    trainedToday: false,
    pickUp: null,
    review: null,
    reward: null,
    workouts: [workout()],
    runs: null,
    ...over,
  });

describe("homeMoment", () => {
  it("has nothing to say on an ordinary day", () => {
    expect(on({})).toBeNull();
  });

  it("says nothing of a run that has been deleted since", () => {
    const run = { id: "r1", day: MONDAY, distance: 5000, duration: 1800 };
    expect(on({ reward: firstRun, runs: [run] })?.kind).toBe("reward");
    expect(on({ reward: firstRun, runs: [{ ...run, id: "r2" }] })).toBeNull();
  });

  it("says one thing: a streak, then last week, then yesterday", () => {
    const all = {
      todayKey: MONDAY,
      pickUp: { was: 3, will: 5 },
      review,
      reward: { ...firstRun, day: "2027-01-03" },
    };
    expect(on(all)?.kind).toBe("streak");
    expect(on({ ...all, pickUp: null })?.kind).toBe("review");
    expect(on({ ...all, pickUp: null, review: null })?.kind).toBe("reward");
  });

  it("says nothing once today has a session", () => {
    expect(
      on({ trainedToday: true, pickUp: { was: 3, will: 5 }, reward: best })
    ).toBeNull();
  });

  it("leaves last week to Mondays", () => {
    expect(on({ review })).toBeNull();
  });

  it("says a reward on the next day alone", () => {
    expect(on({ reward: best })?.kind).toBe("reward");
    expect(on({ todayKey: MONDAY, reward: best })).toBeNull();
    expect(on({ todayKey: "2027-01-06", reward: best })).toBeNull();
  });

  it("drops a best whose workout was deleted, or its set corrected", () => {
    expect(on({ reward: best, workouts: [] })).toBeNull();
    expect(
      on({ reward: best, workouts: [workout({ date: "2027-01-03" })] })
    ).toBeNull();
    const corrected = workout();
    corrected.exercises[0].sets = [{ reps: 10, weightKg: 47.5 }] as never;
    expect(on({ reward: best, workouts: [corrected] })).toBeNull();
    // A first stands whatever its sets were corrected to.
    expect(
      on({ reward: { ...best, first: true }, workouts: [corrected] })
    ).toMatchObject({ reward: { kg: 475, sets: 1 } });
  });

  it("holds to the note while the workouts are read", () => {
    expect(on({ reward: best, workouts: null })?.kind).toBe("reward");
  });
});

const kg: MomentUnits = {
  distanceUnit: "km",
  load: (n) => `${n} kg`,
  volume: (n) => `${n.toLocaleString("en-GB")} kg`,
};
/** With ordinary spaces: which words hold together is `keepTogether`'s. */
const said = (moment: HomeMoment, units = kg, own = false) => {
  const words = momentWords(moment, units, own);
  const plain = (s: string | null) => s && s.replace(/\u00a0/g, " ");
  return [plain(words.kicker), plain(words.title), plain(words.line)];
};
const reward = (over: Partial<LastReward>, from = best): HomeMoment => ({
  kind: "reward",
  reward: { ...from, ...over },
});

describe("momentWords", () => {
  it("offers the streak by what today's log makes it", () => {
    expect(said({ kind: "streak", was: 3, will: 5 })).toEqual([
      null,
      "Keep your 3-day streak",
      "Log a lift, run or meal today to reach 5 days.",
    ]);
  });

  it("sums the week up, leaving out what it had none of", () => {
    expect(said({ kind: "review", ...review! })).toEqual([
      "Last week",
      "Week nine",
      "3 sessions · 4,013 kg · 5.0 km",
    ]);
    expect(
      said({
        kind: "review",
        ...review!,
        lifts: 1,
        runs: 0,
        tonnageKg: 0,
        meters: 0,
      })[2]
    ).toBe("1 session");
  });

  it("says a first by what it came to", () => {
    expect(said(reward({ first: true, kg: 1620, sets: 9 }))).toEqual([
      "Yesterday",
      "Your first lift",
      "1,620 kg lifted",
    ]);
    // Bodyweight work moved no load the app can name.
    expect(said(reward({ first: true, kg: 0, sets: 9 }))[2]).toBe(
      "9 sets done"
    );
    expect(said(reward({}, firstRun))).toEqual([
      "Yesterday",
      "Your first run",
      "5.0 km in 30 min",
    ]);
    expect(said(reward({}, firstRun), { ...kg, distanceUnit: "mi" })[2]).toBe(
      "3.1 mi in 30 min"
    );
  });

  it("sets a best beside the set it beat", () => {
    expect(said(reward({}))).toEqual([
      "Yesterday",
      "Your best squat",
      "57.5 kg × 10, up from 9 reps",
    ]);
    const from = (weightKg: number, reps: number) =>
      said(reward({ setBefore: { weightKg, reps } }))[2];
    expect(from(57.5, 1)).toBe("57.5 kg × 10, up from 1 rep");
    expect(from(55, 10)).toBe("57.5 kg × 10, up from 55 kg");
    // Heavier for fewer reps: both numbers, or it reads as a drop.
    expect(from(50, 12)).toBe("57.5 kg × 10, up from 50 kg × 12");
    expect(said(reward({ setBefore: null }))[2]).toBe("57.5 kg × 10");
  });

  it("compares the weights as the lifter reads them", () => {
    const lb: MomentUnits = {
      ...kg,
      load: (n) => `${Math.round(n * 2.2046)} lb`,
    };
    // Both read 127 lb, so the reps are the difference to say.
    expect(
      said(reward({ setBefore: { weightKg: 57.6, reps: 8 } }), lb)[2]
    ).toBe("127 lb × 10, up from 8 reps");
  });

  it("gives a long name the title to itself", () => {
    const long = (exercise: string, own = false) =>
      said(
        reward({
          best: { kind: "pr", exercise, weightKg: 20, reps: 8 },
          setBefore: null,
        }),
        kg,
        own
      ).slice(0, 2);
    expect(long("Single-Arm Dumbbell Row")).toEqual([
      "Yesterday’s best",
      "Single-arm dumbbell row",
    ]);
    expect(long("Romanian Deadlift")).toEqual([
      "Yesterday’s best",
      "Romanian deadlift",
    ]);
    expect(long("T-Bar Row")).toEqual(["Yesterday", "Your best T-Bar row"]);
    // A name the person typed is said as they typed it.
    expect(long("GHD", true)).toEqual(["Yesterday", "Your best GHD"]);
  });

  it("says what kind of best a run was", () => {
    const run = (bestRun: LastReward["best"], over: Partial<LastReward> = {}) =>
      said(reward({ first: false, best: bestRun, ...over }, firstRun)).slice(1);
    expect(
      run(
        { kind: "fastestEffort", meters: 5000, seconds: 1421 },
        { secondsBefore: 1450 }
      )
    ).toEqual(["Your fastest 5K", "23:41, down from 24:10"]);
    expect(run({ kind: "firstDistance", meters: 5000 })).toEqual([
      "Your first 5K",
      "5.0 km in 30 min",
    ]);
    expect(
      run({ kind: "longestRun", meters: 12000 }, { seconds: 4320 })
    ).toEqual(["Your longest run", "12.0 km in 1 h 12 min"]);
  });
});

describe("liftInSentence", () => {
  it.each([
    ["Barbell Bench Press", "bench press"],
    ["Overhead Press", "overhead press"],
    ["Pull-Ups", "pull-ups"],
    ["Bulgarian Split Squat", "Bulgarian split squat"],
    ["EZ Bar Curl", "EZ bar curl"],
  ])("%s reads as %s", (name, words) => {
    expect(liftInSentence(name)).toBe(words);
  });
});

describe("the finish screen's note", () => {
  beforeEach(() => localStorage.clear());
  const runFacts = { day: TUESDAY, meters: 5000, seconds: 1801 };
  it("keeps a first run when Save beats the history read and Done closes the page", async () => {
    const read = Promise.resolve({ known: true, runs: [{ id: "this" }] });
    // The finish still on the screen says so too.
    expect(
      await keepFirstRunWhenKnown("u1", "this", runFacts, read, () => true)
    ).toBe(true);
    expect(readReward("u1")).toMatchObject({
      ...runFacts,
      sport: "run",
      id: "this",
      first: true,
    });
  });

  it("ignores a partial history, a previous run and a change of account", async () => {
    await keepFirstRunWhenKnown(
      "u1",
      "this",
      runFacts,
      Promise.resolve({ known: false, runs: [] }),
      () => true
    );
    await keepFirstRunWhenKnown(
      "u1",
      "this",
      runFacts,
      Promise.resolve({ known: true, runs: [{ id: "prior" }] }),
      () => true
    );
    await keepFirstRunWhenKnown(
      "u1",
      "this",
      runFacts,
      Promise.resolve({ known: true, runs: [] }),
      () => false
    );
    expect(readReward("u1")).toBeNull();
  });

  it("never overwrites a newer highlight with a late answer", async () => {
    const late = keepFirstRunWhenKnown(
      "u1",
      "this",
      runFacts,
      Promise.resolve({ known: true, runs: [] }),
      () => true
    );
    keepReward("u1", best.id, best);
    await late;
    expect(readReward("u1")).toEqual(best);
  });

  it("comes back as it was kept, for its own account", () => {
    keepReward("u1", best.id, best);
    expect(readReward("u1")).toEqual(best);
    expect(readReward("u2")).toBeNull();
  });

  it("stays through a routine session later that day", () => {
    keepReward("u1", best.id, best);
    keepReward("u1", "an-easy-run", null);
    expect(readReward("u1")).toEqual(best);
    // The session itself, saved again with nothing in it.
    keepReward("u1", best.id, null);
    expect(readReward("u1")).toBeNull();
  });

  it("takes the later of two on one day, but a first over a best", () => {
    const first = { ...best, first: true };
    keepReward("u1", "morning", first);
    keepReward("u1", "evening", best);
    expect(readReward("u1")?.id).toBe("morning");
    keepReward("u1", "evening", first);
    expect(readReward("u1")?.id).toBe("evening");
    keepReward("u1", "next-day", { ...best, day: "2030-01-01" });
    expect(readReward("u1")?.id).toBe("next-day");
  });

  it.each([
    ["not JSON", "{"],
    ["nothing", "null"],
    ["no session", JSON.stringify({ ...best, id: "" })],
    ["no reward", JSON.stringify({ ...best, best: null })],
    ["a broken best", JSON.stringify({ ...best, best: { kind: "pr" } })],
    ["a best for another sport", JSON.stringify({ ...best, sport: "run" })],
    ["another sport", JSON.stringify({ ...best, sport: "row" })],
  ])("is nothing when it holds %s", (_, stored) => {
    keepReward("u1", best.id, best);
    const key = Object.keys(localStorage).find((k) =>
      k.includes("last-reward")
    )!;
    localStorage.setItem(key, stored);
    expect(readReward("u1")).toBeNull();
  });

  it("keeps firsts and bests, and leaves a streak and a plan alone", () => {
    expect(rewardIn([], false)).toBeNull();
    expect(rewardIn(null, true)).toEqual({ first: true, best: null });
    expect(rewardIn([{ kind: "firstSession" }], false)).toEqual({
      first: true,
      best: null,
    });
    expect(
      rewardIn([{ kind: "streak", days: 7 }, { kind: "planComplete" }], false)
    ).toBeNull();
    expect(rewardIn([best.best!, { kind: "streak", days: 7 }], false)).toEqual({
      first: false,
      best: best.best,
    });
  });
});

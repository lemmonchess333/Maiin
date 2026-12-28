/**
 * Progress's story: every step of the ladder, and the rules that keep it
 * true. Each account is built in days before one fixed Wednesday.
 */
import { describe, expect, it } from "vitest";
import { progressStory } from "../progressStory";
import {
  account,
  daysOn,
  lifted,
  ran,
  storyDay,
  type Sets,
} from "@/test/storyAccount";

const THREE = [1, 3, 5];
/** Twelve weeks of the same three lifts; `now` is the last four weeks. */
const months = (before: Sets, now: Sets, nowDays = daysOn(27, 0, THREE)) => [
  ...daysOn(83, 28, THREE).map((n) => lifted(n, before)),
  ...nowDays.map((n) => lifted(n, now)),
];
const BASE: Sets = [
  ["Bench Press", 60, 8],
  ["Barbell Row", 50, 8],
  ["Barbell Squat", 80, 5],
];
const story = (over: Parameters<typeof account>[0]) =>
  progressStory(account(over));

describe("the first weeks", () => {
  it("has nothing to say before a session", () => {
    expect(story({})).toBeNull();
  });

  it("says what is in, and claims nothing, for two weeks", () => {
    const s = story({
      workouts: [lifted(9, BASE), lifted(1, [["Bench Press", 80, 8]])],
    })!;
    expect(s.kind).toBe("started");
    expect(s.lifts).toEqual([]);
    expect(s.picture.kind).toBe("body");
  });

  it("draws a runner's first week as the week itself", () => {
    const s = story({ runs: [ran(1, 3.4, 400)] })!;
    expect(s.kind).toBe("started");
    expect(s.picture).toEqual({ kind: "thisWeek" });
  });

  it("compares with the first sessions once two weeks and three of them are in", () => {
    const up: Sets = [
      ["Bench Press", 65, 8],
      ["Barbell Row", 55, 8],
    ];
    const s = story({
      workouts: [lifted(20, BASE), lifted(13, BASE), lifted(3, up)],
    })!;
    expect(s.kind).toBe("stronger");
    expect(s.sinceFirst).toBe(true);
    expect(s.lifts.map((l) => l.name)).toEqual(["Bench Press", "Barbell Row"]);
    // The squat was not done a third time, so it is not counted either way.
    expect(s.liftsCompared).toBe(2);
  });

  it("gives a runner who took up lifting their own first weeks of it", () => {
    const s = story({
      runs: daysOn(83, 0, THREE).map((n) => ran(n, 6, 360)),
      workouts: [
        lifted(20, BASE),
        lifted(13, BASE),
        lifted(3, [
          ["Bench Press", 65, 8],
          ["Barbell Row", 55, 8],
        ]),
      ],
    })!;
    expect(s.kind).toBe("stronger");
    expect(s.sinceFirst).toBe(true);
  });

  it("stays with what is in when weeks three and four moved nothing", () => {
    const s = story({
      workouts: [20, 15, 8, 2].map((n) => lifted(n, BASE)),
    })!;
    expect(s.kind).toBe("started");
    expect(s.liftsCompared).toBe(3);
  });
});

describe("stronger", () => {
  const UP: Sets = [
    ["Bench Press", 65, 8],
    ["Barbell Row", 50, 10],
    ["Barbell Squat", 80, 5],
  ];

  it("leads when at least half the lifts went up", () => {
    const s = story({ workouts: months(BASE, UP) })!;
    expect(s.kind).toBe("stronger");
    expect(s.liftsUp).toBe(2);
    expect(s.liftsCompared).toBe(3);
    expect(s.lifts.map((l) => [l.name, l.before.weight, l.now.weight])).toEqual(
      [
        ["Bench Press", 60, 65],
        ["Barbell Row", 50, 50],
      ]
    );
  });

  it("counts no lift as stronger for climbing back after a marathon", () => {
    // Half in race week and the week after, then up to the old weight.
    const held = (daysAgo: number, share: number) => {
      const workout = lifted(
        daysAgo,
        BASE.map(([name, kg, reps]) => [name, kg * share, reps] as const)
      );
      return {
        ...workout,
        exercises: workout.exercises!.map((ex, i) => ({
          ...ex,
          lighterThan: { weightKg: BASE[i][1], reps: BASE[i][2] },
        })),
      };
    };
    const told = (back: Sets) =>
      story({
        workouts: [
          ...daysOn(83, 56, THREE).map((n) => lifted(n, BASE)),
          ...daysOn(55, 28, THREE).map((n) => held(n, 0.5)),
          ...daysOn(27, 14, THREE).map((n) => held(n, 0.9)),
          ...daysOn(13, 0, THREE).map((n) => lifted(n, back)),
        ],
      })!;
    const back = told(BASE);
    expect(back.kind).not.toBe("stronger");
    expect(back.liftsUp).toBe(0);
    // And none as down on the way there.
    expect(
      story({
        workouts: [
          ...daysOn(83, 28, THREE).map((n) => lifted(n, BASE)),
          ...daysOn(27, 0, THREE).map((n) => held(n, 0.9)),
        ],
      })!.lifts.filter((l) => l.direction !== "level")
    ).toEqual([]);
  });

  it("lights only the muscles of the lifts that went up", () => {
    const s = story({ workouts: months(BASE, UP) })!;
    const lit =
      s.picture.kind === "body" ? s.picture.muscles.map((m) => m.muscle) : [];
    expect(lit).toContain("Chest");
    expect(lit).toContain("Lats");
    expect(lit).not.toContain("Quads");
  });

  it("names the one lift that went up, when it is one of three", () => {
    const s = story({
      workouts: months(BASE, [["Bench Press", 65, 8], BASE[1], BASE[2]]),
    })!;
    expect(s.kind).toBe("liftUp");
    expect(s.lifts.map((l) => l.name)).toEqual(["Bench Press"]);
  });

  it("does not count more reps on a lighter bar as stronger", () => {
    // Epley makes 55 × 15 more than 60 × 8; the bar was lighter.
    const s = story({
      workouts: months(BASE, [["Bench Press", 55, 15], BASE[1], BASE[2]]),
    })!;
    expect(s.liftsUp).toBe(0);
    expect(s.kind).not.toBe("liftUp");
  });

  it("does not take one good day as a lift going up", () => {
    const s = story({
      workouts: [
        ...months(BASE, [BASE[1], BASE[2]]),
        lifted(2, [["Bench Press", 80, 8]]),
      ],
    })!;
    expect(s.liftsUp).toBe(0);
    expect(s.liftsCompared).toBe(2);
  });

  it("says no lift went up when as many went down as up", () => {
    const s = story({
      workouts: months(BASE, [
        ["Bench Press", 65, 8],
        ["Barbell Row", 40, 8],
        ["Barbell Squat", 70, 5],
      ]),
    })!;
    expect(["stronger", "liftUp"]).not.toContain(s.kind);
  });
});

describe("running", () => {
  const easy = (from: number, to: number, pace: number, bpm?: number) =>
    daysOn(from, to, THREE).map((n) =>
      ran(n, 6, pace, bpm ? { heartRate: { averageBpm: bpm } } : {})
    );

  it("says easy runs are faster at the same heart rate", () => {
    const s = story({
      runs: [...easy(83, 28, 370, 143), ...easy(27, 0, 358, 144)],
    })!;
    expect(s.kind).toBe("running");
    expect(s.run).toMatchObject({
      kind: "easyPace",
      paceSecPerKm: 358,
      beforePaceSecPerKm: 370,
      runs: 12,
      beforeRuns: 12,
      bpm: 144,
    });
  });

  it("does not when the heart rate rose to pay for it", () => {
    const s = story({
      runs: [...easy(83, 28, 370, 143), ...easy(27, 0, 358, 151)],
    })!;
    expect(s.run).toBeNull();
    expect(s.kind).toBe("everyWeek");
  });

  it("does not for a change the wind could make", () => {
    expect(
      story({ runs: [...easy(83, 28, 362), ...easy(27, 0, 359)] })!.run
    ).toBeNull();
  });

  it("puts a fastest 5K before an easier pace", () => {
    const five = (n: number, seconds: number) =>
      ran(n, 5, seconds / 5, {
        activityType: "race",
        bestEfforts: [{ distance: 5000, time: seconds }],
      });
    const s = story({
      runs: [
        five(70, 1520),
        five(49, 1498),
        ...easy(69, 28, 370),
        ...easy(27, 6, 358),
        five(4, 1471),
      ],
    })!;
    expect(s.run).toMatchObject({
      kind: "fastest",
      km: 5,
      seconds: 1471,
      beforeSeconds: 1498,
      beforeDate: storyDay(49),
    });
  });

  it("waits for every run before it says yet or longest", () => {
    const runs = [
      ...daysOn(83, 9, [2]).map((n) => ran(n, 10, 370)),
      ran(3, 14, 375, { activityType: "long" }),
    ];
    expect(story({ runs })!.run).toMatchObject({
      kind: "longest",
      distanceM: 14_000,
      beforeDistanceM: 10_000,
    });
    expect(story({ runs, allRunsKnown: false })!.run).toBeNull();
  });

  it("leaves a treadmill's typed distance out of the paces", () => {
    const s = story({
      runs: [
        ...easy(83, 28, 370),
        ...easy(27, 0, 340).map((r) => ({ ...r, place: "treadmill" })),
      ],
    })!;
    expect(s.run).toBeNull();
  });

  it("tells both halves when the lifts went up too", () => {
    const s = story({
      workouts: months(BASE, [
        ["Bench Press", 65, 8],
        ["Barbell Row", 55, 8],
        ["Barbell Squat", 85, 5],
      ]),
      runs: [...easy(83, 28, 370), ...easy(27, 0, 358)],
    })!;
    expect(s.kind).toBe("both");
    expect(s.run?.kind).toBe("easyPace");
    expect(s.liftsUp).toBe(3);
  });
});

describe("time away", () => {
  it("says where they left off after two weeks", () => {
    const s = story({
      workouts: daysOn(80, 14, THREE).map((n) => lifted(n, BASE)),
    })!;
    expect(s.kind).toBe("away");
    expect(s.lastDate).toBe(storyDay(15));
    expect(s.lastSets.map((l) => l.name)).toEqual(BASE.map(([name]) => name));
  });

  it("does not yet at thirteen days", () => {
    const s = story({
      workouts: [83, 80, 69, 62, 55, 48, 41, 34, 27, 20, 13].map((n) =>
        lifted(n, BASE)
      ),
    })!;
    expect(s.kind).not.toBe("away");
  });

  it("welcomes them back, with the lifts that held and how many there were", () => {
    const s = story({
      workouts: [
        ...daysOn(83, 30, THREE).map((n) => lifted(n, BASE)),
        ...[6, 3, 1].map((n) =>
          lifted(n, [BASE[0], BASE[1], ["Barbell Squat", 70, 5]])
        ),
      ],
    })!;
    expect(s.kind).toBe("back");
    expect(s.back).toEqual({ date: storyDay(6), daysOff: 24, sessions: 3 });
    expect(s.lifts.map((l) => l.name)).toEqual(["Bench Press", "Barbell Row"]);
    expect(s.liftsCompared).toBe(3);
  });
});

describe("a month without a gain", () => {
  it("says the strength was kept while losing weight on purpose", () => {
    const weightDown = { kg: 1.8, sinceKey: storyDay(27) };
    const workouts = months(BASE, BASE);
    expect(story({ workouts, weightDown })!.kind).toBe("keptOnCut");
    // The same month without that goal is not given the weight.
    expect(story({ workouts })!.weightDown).toBeNull();
  });

  it("says every week was kept, from the eighth", () => {
    const from = (days: number) =>
      story({ workouts: daysOn(days, 0, THREE).map((n) => lifted(n, BASE)) })!;
    expect(from(60)).toMatchObject({ kind: "everyWeek", weeksInARow: 10 });
    expect(from(44).kind).toBe("held");
  });

  it("shows the lifts that came down under a kept run of weeks", () => {
    const s = story({
      workouts: months(BASE, [
        ["Bench Press", 55, 8],
        ["Barbell Row", 45, 8],
        ["Barbell Squat", 72.5, 5],
      ]),
    })!;
    expect(s.kind).toBe("everyWeek");
    expect(s.lifts.every((l) => l.direction === "down")).toBe(true);
    expect(s.lifts).toHaveLength(3);
  });

  it("calls a month with far fewer sessions quieter, and shows what dropped", () => {
    const s = story({
      workouts: months(
        BASE,
        [
          ["Bench Press", 55, 8],
          ["Barbell Row", 45, 8],
          ["Barbell Squat", 72.5, 5],
        ],
        [23, 16, 9, 2]
      ),
    })!;
    expect(s.kind).toBe("quieter");
    expect(s.sessions).toBe(4);
    expect(s.sessionsBefore).toBe(12);
    expect(s.lifts).toHaveLength(3);
  });

  it("says a month the lifts went down was tougher", () => {
    // A week off in between, so there is no run of weeks to lead with.
    const s = story({
      workouts: months(
        BASE,
        [
          ["Bench Press", 55, 8],
          ["Barbell Row", 45, 8],
          ["Barbell Squat", 72.5, 5],
        ],
        [27, 26, 25, 24, 23, 21, 19, 17, 9, 7, 5, 3, 1]
      ),
    })!;
    expect(s.kind).toBe("dipped");
    expect(s.lifts.every((l) => l.direction === "down")).toBe(true);
  });

  it("never sets a month before the account existed beside this one", () => {
    const s = story({
      workouts: daysOn(40, 0, THREE).map((n) => lifted(n, BASE)),
    })!;
    expect(s.sessionsBefore).toBeNull();
  });

  it("draws no week from long before the first session", () => {
    const s = story({
      workouts: daysOn(60, 0, THREE).map((n) => lifted(n, BASE)),
    })!;
    const weeks = s.picture.kind === "weeks" ? s.picture.weeks : [];
    expect(weeks).toHaveLength(10);
    expect(weeks.every((w) => w.lifts > 0)).toBe(true);
    expect(weeks.at(-1)!.current).toBe(true);
  });
});

it("reads nothing dated after today", () => {
  expect(story({ workouts: [lifted(-2, BASE)] })).toBeNull();
});

/* A list that didn't load is handed over empty with its name. The story is
   then about the other one alone: it never counts sessions, weeks or a
   break, which the missing list could change (owner, 26 December 2026,
   §14bb). */
describe("when one of the two lists didn't load", () => {
  const UP: Sets = [
    ["Bench Press", 65, 8],
    ["Barbell Row", 55, 8],
    ["Barbell Squat", 85, 5],
  ];
  const easy = (from: number, to: number, pace: number) =>
    daysOn(from, to, THREE).map((n) => ran(n, 6, pace));
  const FASTER = [...easy(83, 28, 370), ...easy(27, 0, 358)];

  it("speaks for the lifts when the runs are missing", () => {
    const s = story({ workouts: months(BASE, UP), missing: "runs" })!;
    expect(s.kind).toBe("stronger");
    expect(s.run).toBeNull();
    expect(s.missing).toBe("runs");
    expect(s.sessionsBefore).toBeNull();
  });

  it("speaks for the runs when the workouts are missing", () => {
    const s = story({ runs: FASTER, missing: "workouts" })!;
    expect(s.kind).toBe("running");
    expect(s.run?.kind).toBe("easyPace");
    expect(s.picture.kind).toBe("times");
  });

  it("says a kept month of lifting, with no count of sessions beside it", () => {
    const s = story({ workouts: months(BASE, BASE), missing: "runs" })!;
    // With both lists in, twelve weeks without a gap would lead.
    expect(story({ workouts: months(BASE, BASE) })!.kind).toBe("everyWeek");
    expect(s.kind).toBe("held");
    expect(s.sessions).toBe(0);
    expect(s.weeksInARow).toBe(0);
  });

  it("claims nothing it would need the other list for", () => {
    // No lift for three weeks is "away" only if there was no run either.
    const lapsed = daysOn(83, 28, THREE).map((n) => lifted(n, BASE));
    expect(story({ workouts: lapsed })!.kind).toBe("away");
    expect(story({ workouts: lapsed, missing: "runs" })).toBeNull();
    // Nor is a first run of the last fortnight a first session.
    expect(story({ runs: [ran(1, 5, 360)], missing: "workouts" })).toBeNull();
  });

  it("says nothing of lifts that came down rather than half a story", () => {
    expect(story({ workouts: months(UP, BASE), missing: "runs" })).toBeNull();
  });
});

/**
 * The words of Progress's story: what each step says, with the numbers it
 * says it from, in the person's own units.
 */
import { describe, expect, it } from "vitest";
import { liftsMoved, progressStory, type StoryInput } from "../progressStory";
import {
  liftsMovedLine,
  runHighlight,
  storyWords,
  type StoryUnits,
} from "../progressStoryWords";
import {
  account,
  daysOn,
  lifted,
  ran,
  storyDay,
  type Sets,
} from "@/test/storyAccount";

const METRIC: StoryUnits = {
  lift: "kg",
  distance: "km",
  bodyWeight: "kg",
  todayKey: storyDay(0),
};
const plain = (text: string) => text.replace(/\u00a0/g, " ");

function tell(over: Partial<StoryInput>, units: Partial<StoryUnits> = {}) {
  const words = storyWords(progressStory(account(over))!, {
    ...METRIC,
    ...units,
  });
  return {
    headline: plain(words.headline.map((p) => p.text).join("")),
    coloured: words.headline.filter((p) => p.sport).map((p) => p.text),
    evidence: plain(words.evidence),
    rows: words.rows.map((r) =>
      plain(
        `${r.name} | ${r.detail} | ${r.from ? `${r.from} → ` : ""}${r.to}${r.unit ? ` ${r.unit}` : ""}`
      )
    ),
    rowsTitle: words.rowsTitle,
    hrefs: words.rows.map((r) => r.href),
  };
}

const THREE = [1, 3, 5];
const BASE: Sets = [
  ["Bench Press", 60, 8],
  ["Barbell Row", 50, 8],
  ["Barbell Squat", 80, 5],
];
const DOWN: Sets = [
  ["Bench Press", 55, 8],
  ["Barbell Row", 45, 8],
  ["Barbell Squat", 72.5, 5],
];
const months = (now: Sets, nowDays = daysOn(27, 0, THREE)) => [
  ...daysOn(83, 28, THREE).map((n) => lifted(n, BASE)),
  ...nowDays.map((n) => lifted(n, now)),
];

describe("stronger", () => {
  const workouts = months([
    ["Bench Press", 65, 8],
    ["Barbell Row", 50, 10],
    ["Barbell Squat", 85, 3],
  ]);

  it("shows what each lift was and is, in the fewest true words", () => {
    const told = tell({ workouts });
    expect(told.headline).toBe("You’re stronger than a month ago");
    expect(told.coloured).toEqual(["stronger"]);
    expect(told.evidence).toBe("2 of 3 lifts went up in the last 4 weeks.");
    expect(told.rows).toEqual([
      expect.stringMatching(/^Bench Press \| 8 reps · since .+ \| 60 → 65 kg$/),
      expect.stringMatching(
        /^Barbell Row \| At 50 kg · since .+ \| 8 → 10 reps$/
      ),
    ]);
    expect(told.hrefs[0]).toBe("/history/exercise/Bench%20Press");
  });

  it("speaks pounds to someone who lifts in them", () => {
    expect(tell({ workouts }, { lift: "lbs" }).rows[0]).toMatch(
      /→ \d+(\.\d)? lb$/
    );
  });

  it("names a single lift", () => {
    const told = tell({
      workouts: months([["Bench Press", 65, 8], BASE[1], BASE[2]]),
    });
    expect(told.headline).toBe("You’re stronger on Bench Press");
    expect(told.evidence).toBe("1 of 3 lifts went up in the last 4 weeks.");
  });

  it("compares with the start for someone who has no month before", () => {
    const told = tell({
      workouts: [
        lifted(20, BASE),
        lifted(13, BASE),
        lifted(3, [
          ["Bench Press", 65, 8],
          ["Barbell Row", 55, 8],
        ]),
      ],
    });
    expect(told.headline).toBe("You’re stronger than when you started");
    expect(told.evidence).toBe("Both lifts went up since you first did them.");
  });
});

describe("running", () => {
  const easy = [
    ...daysOn(83, 28, THREE).map((n) =>
      ran(n, 6, 370, { heartRate: { averageBpm: 143 } })
    ),
    ...daysOn(27, 0, THREE).map((n) =>
      ran(n, 6, 358, { heartRate: { averageBpm: 143 } })
    ),
  ];

  it("says the effort was the same only when it was measured", () => {
    const told = tell({ runs: easy });
    expect(told.headline).toBe("Your easy runs are getting faster");
    expect(told.evidence).toBe(
      "12 easy runs at 143 bpm, no harder than the 12 before."
    );
    expect(told.rows).toEqual([
      "Easy pace | Average over 4 weeks | 6:10 → 5:58 /km",
    ]);
    expect(
      tell({ runs: easy.map((r) => ({ ...r, heartRate: undefined })) }).evidence
    ).toBe("12 easy runs in 4 weeks, against 12 in the 4 before.");
  });

  it("speaks miles to someone who runs in them", () => {
    expect(tell({ runs: easy }, { distance: "mi" }).rows[0]).toMatch(/\/mi$/);
  });

  it("says the longest run, and what it beat", () => {
    const told = tell({
      runs: [
        ...daysOn(83, 9, [2]).map((n) => ran(n, 10, 370)),
        ran(3, 14, 375, { activityType: "long" }),
      ],
    });
    expect(told.headline).toBe("Your longest run yet");
    expect(told.evidence).toBe("You ran it on Sunday 20 December.");
    expect(told.rows[0]).toMatch(
      /^Longest run \| Since .+ \| 10\.0 → 14\.0 km$/
    );
    expect(told.hrefs[0]).toBe("/run/run-3");
  });

  it("puts lifting and running in one sentence", () => {
    const told = tell({
      workouts: months([
        ["Bench Press", 65, 8],
        ["Barbell Row", 55, 8],
        ["Barbell Squat", 85, 5],
      ]),
      runs: easy,
    });
    expect(told.headline).toBe("You’re stronger and faster this month");
    expect(told.coloured).toEqual(["stronger", "faster"]);
    expect(told.evidence).toBe(
      "All 3 lifts went up in the last 4 weeks. Your easy runs got faster."
    );
    // Two lifts and the run, so both halves of the claim are on show.
    expect(told.rows).toHaveLength(3);
    expect(told.rows[2]).toMatch(/^Easy pace/);
  });
});

describe("running figures alongside lifts", () => {
  const record = {
    runId: "recent",
    date: storyDay(3),
    beforeDate: storyDay(42),
  };

  it("keeps a record distance in the chosen unit with the local day", () => {
    const longest = runHighlight(
      { ...record, kind: "longest", distanceM: 5000, beforeDistanceM: 4200 },
      { ...METRIC, distance: "mi" }
    );
    expect(longest.value).toBe("3.1");
    expect(longest.unit).toBe("mi");
    expect(plain(longest.label)).toBe("Longest run · 20 Dec");
  });

  it("keeps finish times separate from average pace", () => {
    const fastest = runHighlight(
      { ...record, kind: "fastest", km: 5, seconds: 1471, beforeSeconds: 1498 },
      METRIC
    );
    expect(fastest).toMatchObject({ value: "24:31", unit: null });
    expect(plain(fastest.label)).toBe("Fastest 5K · 20 Dec");
    const pace = runHighlight(
      {
        kind: "easyPace",
        paceSecPerKm: 358,
        beforePaceSecPerKm: 370,
        runs: 12,
        beforeRuns: 12,
        bpm: null,
      },
      METRIC
    );
    expect(pace).toEqual({
      value: "5:58",
      unit: "/km",
      label: "Average easy pace",
    });
  });
});

describe("the first weeks", () => {
  it("counts one session and several", () => {
    const one = tell({ workouts: [lifted(1, BASE)] });
    expect(one.headline).toBe("Your first session is in");
    expect(one.evidence).toBe(
      "Repeat a lift for two weeks and this page shows if it moved."
    );
    const two = tell({ workouts: [lifted(3, BASE)], runs: [ran(1, 3.2, 400)] });
    expect(two.headline).toBe("Your first 2 sessions are in");
    expect(two.rows).toEqual([
      "Bench Press | Top set · 20 December | 60 kg × 8",
      "Barbell Row | Top set · 20 December | 50 kg × 8",
      "Your run | 22 December | 3.2 km",
    ]);
  });

  it("talks to a runner about running", () => {
    expect(tell({ runs: [ran(1, 3.4, 400)] }).evidence).toBe(
      "A month of runs and this page shows what changed."
    );
  });

  it("does not ask for repeats that are already there", () => {
    expect(
      tell({ workouts: [20, 15, 8, 2].map((n) => lifted(n, BASE)) }).evidence
    ).toBe("Too early to call your lifts up or down.");
  });
});

describe("time away", () => {
  it("opens on where they left off, without scolding", () => {
    const told = tell({
      workouts: daysOn(80, 14, THREE).map((n) => lifted(n, BASE)),
    });
    expect(told.headline).toBe("Pick up where you left off");
    expect(told.evidence).toBe(
      "29 lifts so far. The last was on Tuesday 8 December."
    );
    expect(told.rows[0]).toBe("Bench Press | Top set · 8 December | 60 kg × 8");
  });

  it("counts the lifts that held after a break, and the ones that did not", () => {
    const told = tell({
      workouts: [
        ...daysOn(83, 30, THREE).map((n) => lifted(n, BASE)),
        ...[6, 3, 1].map((n) =>
          lifted(n, [BASE[0], BASE[1], ["Barbell Squat", 70, 5]])
        ),
      ],
    });
    expect(told.headline).toBe("You’re back");
    expect(told.evidence).toBe(
      "3 sessions since 17 December, after 24 days off. 2 of 3 lifts held."
    );
    expect(told.rows[0]).toBe(
      "Bench Press | Same as before the break | 60 kg × 8"
    );
  });
});

describe("a month without a gain", () => {
  it("says a kept month plainly", () => {
    const told = tell({ workouts: months(BASE) });
    expect(told.headline).toBe("You’ve trained every week for 13 weeks");
    expect(told.evidence).toBe("12 sessions in 4 weeks, 12 in the 4 before.");
    expect(told.rows[0]).toMatch(/^Bench Press \| Same as .+ \| 60 kg × 8$/);
  });

  it("never hides that the lifts came down", () => {
    expect(tell({ workouts: months(DOWN) }).evidence).toBe(
      "12 sessions in 4 weeks, 12 in the 4 before. 3 of 3 lifts came down."
    );
    const quiet = tell({ workouts: months(DOWN, [23, 16, 9, 2]) });
    expect(quiet.headline).toBe("A quieter month");
    expect(quiet.evidence).toBe(
      "4 sessions in 4 weeks, 12 in the 4 before. 3 of 3 lifts came down."
    );
    expect(quiet.rows[0]).toMatch(/60 → 55 kg$/);
  });

  it("puts the weight lost beside the strength kept, in their unit", () => {
    const cut = {
      workouts: months(BASE),
      weightDown: { kg: 1.8, sinceKey: storyDay(27) },
    };
    const told = tell(cut);
    expect(told.headline).toBe("You kept your strength while losing weight");
    expect(told.evidence).toBe(
      "Down 1.8 kg since 26 November. 3 of 3 lifts held or went up."
    );
    expect(tell(cut, { bodyWeight: "lbs" }).evidence).toMatch(
      /^Down 4\.0 lb since /
    );
  });
});

it("never sets the person beside anyone else", () => {
  const all = [
    tell({ workouts: months(BASE) }),
    tell({ workouts: months(DOWN) }),
    tell({ workouts: [lifted(1, BASE)] }),
  ];
  for (const { headline, evidence } of all)
    expect(`${headline} ${evidence}`).not.toMatch(/%|people|average|others/i);
});

describe("told from one list, because the other didn't load", () => {
  const easy = (from: number, to: number, pace: number) =>
    daysOn(from, to, [1, 3, 5]).map((n) => ran(n, 6, pace));

  it("says what the lifts are doing, and leaves the runs out of it", () => {
    const { headline, coloured, evidence } = tell({
      workouts: [
        ...daysOn(83, 28, [1, 3, 5]).map((n) =>
          lifted(n, [
            ["Bench Press", 60, 8],
            ["Barbell Row", 50, 8],
          ])
        ),
        ...daysOn(27, 0, [1, 3, 5]).map((n) =>
          lifted(n, [
            ["Bench Press", 65, 8],
            ["Barbell Row", 55, 8],
          ])
        ),
      ],
      missing: "runs",
    });
    expect(headline).toBe("You’re getting stronger this month");
    expect(coloured).toEqual(["stronger"]);
    expect(evidence).toBe("Both lifts went up in the last 4 weeks.");
  });

  it("says what the runs are doing, and leaves the lifts out of it", () => {
    const { headline, coloured, evidence } = tell({
      runs: [...easy(83, 28, 370), ...easy(27, 0, 358)],
      missing: "workouts",
    });
    expect(headline).toBe("Your easy pace has improved");
    expect(coloured).toEqual(["improved"]);
    expect(evidence).toBe(
      "12 easy runs in 4 weeks, against 12 in the 4 before."
    );
  });
});

describe("the heading over the rows", () => {
  const lifts = (now: number) => [
    ...daysOn(83, 28, [1, 3, 5]).map((n) =>
      lifted(n, [
        ["Bench Press", 60, 8],
        ["Barbell Row", 50, 8],
      ])
    ),
    ...daysOn(27, 0, [1, 3, 5]).map((n) =>
      lifted(n, [
        ["Bench Press", now, 8],
        ["Barbell Row", now, 8],
      ])
    ),
  ];

  it("says What went up only over rows that did", () => {
    expect(tell({ workouts: lifts(65) }).rowsTitle).toBe("What went up");
    expect(tell({ workouts: lifts(45) }).rowsTitle).toBe("Then and now");
  });

  it("names where someone left off, and what a first week holds", () => {
    expect(
      tell({ workouts: [lifted(30, [["Bench Press", 60, 8]])] }).rowsTitle
    ).toBe("Last time");
    expect(
      tell({ workouts: [lifted(1, [["Bench Press", 60, 8]])] }).rowsTitle
    ).toBe("So far");
  });
});

describe("the Lifting page's line", () => {
  const THREE = [1, 3, 5];
  const SETS = (bench: number, row: number, squat: number): Sets => [
    ["Bench Press", bench, 8],
    ["Barbell Row", row, 8],
    ["Barbell Squat", squat, 5],
  ];
  const twoMonths = (now: Sets) => [
    ...daysOn(55, 28, THREE).map((n) => lifted(n, SETS(60, 50, 80))),
    ...daysOn(27, 1, THREE).map((n) => lifted(n, now)),
  ];
  const line = (workouts: ReturnType<typeof twoMonths>) =>
    liftsMovedLine(liftsMoved(workouts, storyDay(0)))?.replace(
      /\u00A0/g,
      " "
    ) ?? null;

  it("gives the headline's count and says it is of best sets, an easy day since or not", () => {
    const up = twoMonths(SETS(65, 55, 80));
    const easy = [...up, lifted(0, SETS(40, 30, 50))];
    for (const workouts of [up, easy]) {
      expect(line(workouts)).toBe(
        "Your best sets went up on 2 of 3 lifts in the last 4 weeks."
      );
      const story = progressStory(account({ workouts }))!;
      expect(
        storyWords(story, {
          lift: "kg",
          distance: "km",
          bodyWeight: "kg",
          todayKey: storyDay(0),
        }).evidence.replace(/\u00A0/g, " ")
      ).toBe("2 of 3 lifts went up in the last 4 weeks.");
    }
  });

  it("says how many came down when none went up, and when all held", () => {
    expect(line(twoMonths(SETS(50, 50, 80)))).toBe(
      "Your best sets came down on 1 of 3 lifts in the last 4 weeks."
    );
    expect(line(twoMonths(SETS(60, 50, 80)))).toBe(
      "Your best sets held on all 3 lifts in the last 4 weeks."
    );
  });

  it("says one lift, and two, as people do", () => {
    const only = (now: number, n: number) =>
      twoMonths(SETS(now, now - 10, 80)).map((w) => ({
        ...w,
        exercises: w.exercises?.slice(0, n),
      }));
    expect(line(only(65, 1))).toBe(
      "Your best set went up in the last 4 weeks."
    );
    expect(line(only(65, 2))).toBe(
      "Your best sets went up on both lifts in the last 4 weeks."
    );
    expect(line(only(50, 1))).toBe(
      "Your best set came down in the last 4 weeks."
    );
  });

  it("sets a first month beside its own first sessions, and waits before that", () => {
    const first = [
      lifted(20, SETS(60, 50, 80)),
      lifted(13, SETS(60, 50, 80)),
      lifted(3, SETS(65, 55, 85)),
    ];
    expect(line(first)).toBe(
      "Your best sets went up on all 3 lifts since you first did them."
    );
    expect(line(first.slice(0, 2))).toBeNull();
  });
});

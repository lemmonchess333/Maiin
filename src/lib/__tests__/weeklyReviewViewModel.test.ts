import { describe, it, expect } from "vitest";
import { computeLoadBand } from "@/lib/performanceEngine";
import {
  buildWeeklyReview,
  weekBounds,
  inWeek,
  verdictFor,
  buildWeekPulse,
  type WeeklyReviewData,
} from "../weeklyReviewViewModel";

/* Reviewed week: Monday 2026-06-22 .. Sunday 2026-06-28, keyed by its
   Monday as `localWeekKey` keys every week. */
const WEEK = "2026-06-22";

/**
 * The week's counts as the data layer hands them over (`trainingWeek`),
 * for a fixture that gives only its sessions: no plan, eligible runs in
 * the week. A test about planned comparisons passes `week` itself.
 */
function countsOf({
  weekKey,
  workouts,
  runs,
}: Pick<WeeklyReviewData, "weekKey" | "workouts" | "runs">) {
  const counted = runs.filter((r) => r.eligible && inWeek(r.date, weekKey));
  const metres = counted.reduce((sum, r) => sum + r.distanceMeters, 0);
  return {
    lifts: {
      done: workouts.filter((w) => inWeek(w.date, weekKey)).length,
      planned: null,
    },
    runs: {
      done: counted.length,
      planned: null,
      km: Math.round(metres / 100) / 10,
    },
  };
}

function base(overrides: Partial<WeeklyReviewData> = {}): WeeklyReviewData {
  const data = {
    weekKey: WEEK,
    workouts: [],
    runs: [],
    mealDays: [],
    weighIns: [],
    prsHit: null,
    perf: null,
    prevPi: null,
    calorieTarget: null,
    adaptiveRetunedInWeek: false,
    hideWeightNumber: false,
    established: true,
    goalProfile: null,
    now: new Date("2026-06-29T10:00:00"),
    ...overrides,
  };
  return { ...data, week: overrides.week ?? countsOf(data) };
}

describe("weekBounds / inWeek", () => {
  it("runs from the key's day to the sixth day after it", () => {
    expect(weekBounds(WEEK)).toEqual({
      start: "2026-06-22",
      end: "2026-06-28",
    });
  });

  it("bounds are inclusive", () => {
    expect(inWeek("2026-06-22", WEEK)).toBe(true);
    expect(inWeek("2026-06-28", WEEK)).toBe(true);
    expect(inWeek("2026-06-21", WEEK)).toBe(false);
    expect(inWeek("2026-06-29", WEEK)).toBe(false);
  });
});

describe("eligibility (Q6 amended)", () => {
  it("empty week + NOT established → null (silence for brand-new users)", () => {
    expect(buildWeeklyReview(base({ established: false }))).toBeNull();
  });

  it("empty week + established → quiet variant, no sections (the week ahead is the page's last card)", () => {
    const r = buildWeeklyReview(base());
    expect(r?.kind).toBe("quiet");
    expect(r?.headline).toBeNull();
    expect(r?.training).toBeNull();
    expect(r?.nutrition).toBeNull();
    expect(r?.body).toBeNull();
  });

  it("a discarded/invalid run still counts as a deliberate act (no quiet framing) but not as a stat", () => {
    const r = buildWeeklyReview(
      base({
        runs: [{ date: "2026-06-24", distanceMeters: 4000, eligible: false }],
      })
    );
    expect(r?.kind).toBe("normal");
    expect(r?.training).toBeNull(); // no ELIGIBLE runs, no lifts
  });

  it("out-of-week rows are ignored (defensive re-filter)", () => {
    const r = buildWeeklyReview(
      base({
        established: false,
        workouts: [{ date: "2026-06-29", tonnageKg: 1000 }], // next week
      })
    );
    expect(r).toBeNull();
  });
});

describe("headline: the verdict in words, no number (App1 Q12)", () => {
  const perf = { pi: 68.4, loadBand: "moderate", deloadRecommended: false };

  it("collapses for a zero-training week even when a perf doc exists", () => {
    const r = buildWeeklyReview(
      base({
        mealDays: [{ date: "2026-06-23", calories: 2100 }],
        perf,
        prevPi: 60,
      })
    );
    expect(r?.kind).toBe("normal");
    expect(r?.headline).toBeNull();
  });

  it("carries the verdict and no score: the score is shown on Progress alone", () => {
    const r = buildWeeklyReview(
      base({
        workouts: [{ date: "2026-06-23", tonnageKg: 5000 }],
        perf,
        prevPi: 62,
      })
    );
    // 68.4 against 62 rounds to a change of 6, which picks the verdict.
    expect(r?.headline).toEqual({
      verdict: verdictFor({
        delta: 6,
        loadBand: "moderate",
        deloadRecommended: false,
      }),
      deload: false,
    });
  });

  it("reads no change when the prior week has no PI (no vacation spikes)", () => {
    const r = buildWeeklyReview(
      base({
        workouts: [{ date: "2026-06-23", tonnageKg: 5000 }],
        perf,
        prevPi: null,
      })
    );
    expect(r?.headline?.verdict).toBe(
      verdictFor({
        delta: null,
        loadBand: "moderate",
        deloadRecommended: false,
      })
    );
  });

  it("deload week: never claims the week was intended", () => {
    const r = buildWeeklyReview(
      base({
        workouts: [{ date: "2026-06-23", tonnageKg: 2000 }],
        perf: { pi: 50, loadBand: "deload", deloadRecommended: true },
        prevPi: 68,
      })
    );
    expect(r?.headline?.deload).toBe(true);
    /* Not framing a drop as a loss is a choice about emphasis (Rev1). The
       VERDICT must not go further and claim the week was intended: the
       app cannot know that. */
    expect(r?.headline?.verdict).not.toMatch(/by design/i);
    expect(r?.headline?.verdict).not.toMatch(/softer/i);
  });
});

describe("verdict templates (no AI)", () => {
  /* Every `loadBand` used below is one `computeLoadBand` can actually
     emit for the PI beside it, checked in the last test of this block.
     The fixtures here used to pair `pi: 50` with `loadBand: "deload"`,
     which the engine cannot produce — `computeLoadBand(50)` is
     "moderate" — so the copy was being asserted against a state no user
     can reach. */
  it("maps engine flags to fixed copy", () => {
    expect(
      verdictFor({ delta: -10, loadBand: "deload", deloadRecommended: false })
    ).toMatch(/light week/i);
    expect(
      verdictFor({ delta: 0, loadBand: "overreach", deloadRecommended: false })
    ).toMatch(/recovery/i);
    // The high band bands the whole score, not the training: it says you
    // trained more only on the week's own figures (trainedMoreThanUsual.test).
    expect(
      verdictFor({ delta: 0, loadBand: "high", deloadRecommended: false })
    ).toBe("A strong week.");
    expect(
      verdictFor({
        delta: 0,
        loadBand: "high",
        deloadRecommended: false,
        trainedMore: true,
      })
    ).toBe("A strong week. You trained more than your usual week.");
    expect(
      verdictFor({ delta: 7, loadBand: "moderate", deloadRecommended: false })
    ).toMatch(/momentum/i);
    expect(
      verdictFor({ delta: -7, loadBand: "moderate", deloadRecommended: false })
    ).toMatch(/softer/i);
    expect(
      verdictFor({ delta: 1, loadBand: "moderate", deloadRecommended: false })
    ).toMatch(/steady/i);
  });

  it("never tells the user a week was intentional", () => {
    /* The defect this replaced, and the reason it is worth a test of its
       own rather than a changed string. Both branches that produced it
       fire on data that says nothing about intent:

         deloadRecommended   the engine's FORWARD advice, and it fires on
                             SUSTAINED HIGH load — its own insight bullet
                             says so, and its plan adjustment is "reduce
                             working sets by 30-40%".
         loadBand "deload"   computeLoadBand(pi) for pi < 25 — a week with
                             almost no training, which a planned deload
                             and a missed week produce identically.

       A captured Weekly Review showed PI 92, delta +2 and "2 of 6 lifts"
       above "A lighter week by design". */
    for (const args of [
      { delta: -10, loadBand: "deload", deloadRecommended: false },
      { delta: 2, loadBand: "overreach", deloadRecommended: true },
      { delta: 0, loadBand: "moderate", deloadRecommended: true },
    ]) {
      expect(verdictFor(args), JSON.stringify(args)).not.toMatch(
        /by design|on purpose|intended|planned/i
      );
    }
  });

  it("points a recommended deload FORWARD, the way the engine words it", () => {
    /* deloadRecommended outranks the band — it is checked first — so the
       overreach pairing below is the one a real user meets: trained hard,
       engine says ease off. The verdict must not describe the week just
       gone as light. */
    const v = verdictFor({
      delta: 2,
      loadBand: "overreach",
      deloadRecommended: true,
      trainedMore: true,
    });
    // About the person and their usual week, never "load" (house voice).
    expect(v).toBe(
      "You trained more than your usual week, so this is a good week to ease off."
    );
    expect(v).not.toMatch(/a light week|lighter week|load/i);
    /* The flag also fires on a high score with sessions or food well off
       plan (adherence under 50), at or under the usual week: then only
       the advice is said. */
    const unproven = verdictFor({
      delta: 2,
      loadBand: "high",
      deloadRecommended: true,
    });
    expect(unproven).toBe("This is a good week to ease off.");
  });

  it("never says ease off, or watch your recovery, to a week that missed its plan", () => {
    /* "2 of 6 lifts" stood over "You trained more than your usual week, so
       this is a good week to ease off." (audit, 23 December 2026). */
    for (const loadBand of ["overreach", "high", "moderate"]) {
      const args = { delta: 2, loadBand, deloadRecommended: true };
      expect(verdictFor({ ...args, trainedMore: true, planMissed: true })).toBe(
        "You trained more than your usual week. The plan picks up from here."
      );
      expect(verdictFor({ ...args, planMissed: true })).toBe(
        "The plan picks up from here."
      );
    }
    expect(
      verdictFor({
        delta: 2,
        loadBand: "overreach",
        deloadRecommended: false,
        planMissed: true,
      })
    ).toBe("The plan picks up from here.");
    // A week that says nothing about backing off keeps its own words.
    expect(
      verdictFor({
        delta: 0,
        loadBand: "high",
        deloadRecommended: false,
        planMissed: true,
      })
    ).toBe("A strong week.");
  });

  it("uses only bands computeLoadBand can emit", () => {
    /* The guard that would have caught the impossible fixture. A verdict
       asserted against an unreachable (pi, band) pair is the accept-path
       fiction this repo keeps finding: the rejection cases stay honest
       while the acceptance describes a state no user can be in. */
    const reachable = new Map<string, number>([
      ["overreach", 92],
      ["high", 75],
      ["moderate", 50],
      ["low", 30],
      ["deload", 10],
    ]);
    for (const [band, pi] of reachable) {
      expect(computeLoadBand(pi), `${band} at pi ${pi}`).toBe(band);
    }
    /* …and the pairing the old fixture used is NOT one of them. */
    expect(computeLoadBand(50)).not.toBe("deload");
  });
});

/* D3: a week whose only missed runs were skipped is a choice, not a miss. */
describe("a week that missed only runs the person skipped", () => {
  const base = { delta: 0, loadBand: null, deloadRecommended: false };
  it("says the plan has moved on", () => {
    expect(verdictFor({ ...base, runsSkipped: true })).toBe(
      "A quieter week. The plan has moved on."
    );
    expect(verdictFor({ ...base, planMissed: true, runsSkipped: true })).toBe(
      "A quieter week. The plan has moved on."
    );
  });
  it("gives way to a bigger week than usual, and to a lighter week due", () => {
    for (const over of [{ trainedMore: true }, { deloadRecommended: true }])
      expect(verdictFor({ ...base, ...over, runsSkipped: true })).toBe(
        verdictFor({ ...base, ...over })
      );
  });
});

describe("training lanes", () => {
  it("takes the runs from the week's counts, the longest from the runs that count", () => {
    const r = buildWeeklyReview(
      base({
        runs: [
          { date: "2026-06-23", distanceMeters: 5210, eligible: true },
          { date: "2026-06-25", distanceMeters: 10480, eligible: true },
          // Longer, and saved anyway: it is not the week's longest run.
          { date: "2026-06-26", distanceMeters: 21000, eligible: false },
        ],
        week: {
          lifts: { done: 0, planned: null },
          // A third run marked done by hand, with no distance to add.
          runs: { done: 3, planned: null, km: 15.7 },
        },
      })
    );
    expect(r?.training?.runs).toEqual({
      count: 3,
      km: 15.7,
      longestKm: 10.5,
      planned: null, // freeform → done-only framing
    });
  });

  it("planned comparisons pass through only when a plan exists", () => {
    const r = buildWeeklyReview(
      base({
        workouts: [
          { date: "2026-06-23", tonnageKg: 5000.4 },
          { date: "2026-06-25", tonnageKg: 4999.8 },
        ],
        runs: [{ date: "2026-06-24", distanceMeters: 8000, eligible: true }],
        week: {
          lifts: { done: 2, planned: 4 },
          runs: { done: 1, planned: 3, km: 8 },
        },
      })
    );
    expect(r?.training?.lifts).toEqual({
      done: 2,
      planned: 4,
      tonnageKg: 10000,
    });
    expect(r?.training?.runs?.planned).toBe(3);
  });

  it("lanes collapse independently", () => {
    const r = buildWeeklyReview(
      base({ workouts: [{ date: "2026-06-23", tonnageKg: 3000 }] })
    );
    expect(r?.training?.lifts?.done).toBe(1);
    expect(r?.training?.runs).toBeNull();
  });

  it("carries the week's best moment through, or none", () => {
    const best = {
      exerciseId: "bench-press",
      exerciseName: "Bench Press",
      weight: 80,
      reps: 8,
      date: "2026-06-25",
      previous: { weight: 77.5, reps: 8, date: "2026-06-04" },
    };
    const withBest = buildWeeklyReview(
      base({
        workouts: [{ date: "2026-06-25", tonnageKg: 3000 }],
        prsHit: 1,
        bestMoment: best,
      })
    );
    expect(withBest?.training?.best).toEqual(best);
    const without = buildWeeklyReview(
      base({ workouts: [{ date: "2026-06-25", tonnageKg: 3000 }] })
    );
    expect(without?.training?.best).toBeNull();
  });
});

describe("nutrition (adherence-neutral)", () => {
  it("averages logged days and carries the retune flag", () => {
    const r = buildWeeklyReview(
      base({
        mealDays: [
          { date: "2026-06-23", calories: 2000 },
          { date: "2026-06-24", calories: 2300 },
        ],
        calorieTarget: 2200,
        adaptiveRetunedInWeek: true,
      })
    );
    expect(r?.nutrition).toEqual({
      daysLogged: 2,
      avgCalories: 2150,
      target: 2200,
      retuned: true,
    });
  });

  /* The count is the days with food logged, as Home's week and the review
     email count them (owner, 29 November 2026); the average stays over the
     days logged in full. */
  it("counts every day with food logged and averages only the days logged in full", () => {
    // Five days at 2,000 and two rest days with one 150 kcal coffee each.
    // Averaged in, the coffees read the week as (5 x 2000 + 2 x 150) / 7 =
    // 1,471 against a 2,000 target. A day is averaged from 800 kcal, the
    // adaptive estimator's floor.
    const days = [
      "2026-06-22",
      "2026-06-23",
      "2026-06-24",
      "2026-06-25",
      "2026-06-26",
    ];
    const r = buildWeeklyReview(
      base({
        mealDays: [
          ...days.map((date) => ({ date, calories: 2000 })),
          { date: "2026-06-27", calories: 150 },
          { date: "2026-06-28", calories: 150 },
        ],
        calorieTarget: 2000,
      })
    );
    expect(r?.nutrition).toMatchObject({ daysLogged: 7, avgCalories: 2000 });
  });

  it("averages a day at the floor and not one under it", () => {
    const r = buildWeeklyReview(
      base({
        mealDays: [
          { date: "2026-06-23", calories: 800 },
          { date: "2026-06-24", calories: 799 },
        ],
      })
    );
    expect(r?.nutrition).toMatchObject({ daysLogged: 2, avgCalories: 800 });
  });

  it("counts a week with food logged but no day in full, with no average", () => {
    const r = buildWeeklyReview(
      base({ mealDays: [{ date: "2026-06-23", calories: 150 }] })
    );
    expect(r?.nutrition).toMatchObject({ daysLogged: 1, avgCalories: null });
    expect(r?.kind).not.toBe("quiet");
  });

  it("collapses when nothing was logged", () => {
    const r = buildWeeklyReview(
      base({ workouts: [{ date: "2026-06-23", tonnageKg: 100 }] })
    );
    expect(r?.nutrition).toBeNull();
  });
});

describe("body (trend + projection reuse + hide-the-number)", () => {
  // Daily weigh-ins for ~6 weeks (clears the T3 ≥1-month confidence
  // window), trending down toward the goal; ends inside the reviewed week.
  const history = Array.from({ length: 40 }, (_, i) => {
    const d = new Date(2026, 4, 20 + i); // 20 May → 28 Jun 2026
    const pad = (n: number) => String(n).padStart(2, "0");
    return {
      date: `2026-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      weight: 80 - i * 0.07,
    };
  });

  it("renders delta + direction from the shared EMA, projection when confident", () => {
    const r = buildWeeklyReview(
      base({
        weighIns: history,
        // The user's own goal: 75 kg at half a kilo a week.
        goalProfile: {
          goalWeightKg: 75,
          weeklyRateKg: -0.5,
          program: { goal: "cut" },
        },
      })
    );
    expect(r?.body).not.toBeNull();
    expect(r?.body?.hidden).toBe(false);
    expect(r?.body?.direction).toBe("down");
    expect(typeof r?.body?.deltaKg).toBe("number");
    expect(r?.body?.projectionDate).toBeTruthy();
  });

  it("names no date for drifting back to a goal already passed", () => {
    // Losing to 80, past it, and back up half a kilo a week.
    const back = history.map((h, i) => ({ ...h, weight: 76 + i * 0.07 }));
    const r = (goalWeightKg: number, weeklyRateKg: number, goal: string) =>
      buildWeeklyReview(
        base({
          weighIns: back,
          goalProfile: { goalWeightKg, weeklyRateKg, program: { goal } },
        })
      )?.body?.projectionDate;
    expect(r(80, -0.5, "cut")).toBeNull();
    // The same weigh-ins are on the way there for someone gaining.
    expect(r(80, 0.5, "lean bulk")).toBeTruthy();
  });

  it("hideWeightNumber → no figure, direction only", () => {
    const r = buildWeeklyReview(
      base({
        weighIns: history,
        hideWeightNumber: true,
        goalProfile: {
          goalWeightKg: 75,
          weeklyRateKg: -0.5,
          program: { goal: "cut" },
        },
      })
    );
    expect(r?.body?.hidden).toBe(true);
    expect(r?.body?.deltaKg).toBeNull();
    expect(r?.body?.direction).toBe("down");
  });

  it("reads a weight that wanders by a tenth as steady", () => {
    const steady = history.map((h, i) => ({
      ...h,
      weight: i < 33 ? 80 : 80.2,
    }));
    const body = buildWeeklyReview(
      base({ weighIns: steady, hideWeightNumber: true })
    )?.body;
    expect(body?.direction).toBe("stable");
  });

  it("collapses without a weigh-in IN the week", () => {
    const older = history.filter((h) => h.date < "2026-06-22");
    const r = buildWeeklyReview(
      base({
        weighIns: older,
        workouts: [{ date: "2026-06-23", tonnageKg: 100 }],
      })
    );
    expect(r?.body).toBeNull();
  });

  it("collapses with fewer than 3 total weigh-ins (EMA floor)", () => {
    const r = buildWeeklyReview(
      base({
        weighIns: [
          { date: "2026-06-23", weight: 80 },
          { date: "2026-06-25", weight: 79.8 },
        ],
      })
    );
    expect(r?.body).toBeNull();
  });
});

describe("buildWeekPulse (Rev1 PR2)", () => {
  const counts = (
    lifts: { done: number; planned: number | null },
    runs: { done: number; planned: number | null; km: number } = {
      done: 0,
      planned: null,
      km: 0,
    }
  ) => ({ lifts, runs });

  // The completion screens mount this card BEFORE dispatching their save, and
  // the lift screen unmounts as soon as the save resolves — so a user who had
  // just finished the week's first session was shown "0 of 6 lifts", and it
  // never corrected. `pendingLifts` is how the caller counts that session.
  it("counts a finished-but-unsaved session via pendingLifts", () => {
    const p = buildWeekPulse({
      week: counts({ done: 0, planned: 6 }),
      streak: 0,
      pendingLifts: 1,
    });
    expect(p?.lifts).toEqual({ done: 1, planned: 6 });
  });

  it("adds pendingLifts to already-saved sessions rather than replacing them", () => {
    const p = buildWeekPulse({
      week: counts({ done: 2, planned: 6 }),
      streak: 0,
      pendingLifts: 1,
    });
    expect(p?.lifts).toEqual({ done: 3, planned: 6 });
  });

  it("omitting pendingLifts is unchanged behaviour", () => {
    const p = buildWeekPulse({
      week: counts({ done: 1, planned: 6 }),
      streak: 0,
    });
    expect(p?.lifts).toEqual({ done: 1, planned: 6 });
  });

  it("returns both lanes with planned comparisons when plans exist", () => {
    const p = buildWeekPulse({
      week: counts({ done: 2, planned: 4 }, { done: 1, planned: 3, km: 8.2 }),
      streak: 12,
    });
    expect(p).toEqual({
      lifts: { done: 2, planned: 4 },
      runs: { count: 1, km: 8.2, planned: 3 },
      streak: 12,
    });
  });

  it("freeform: run lane is done-only (planned null) and hides when empty", () => {
    const p = buildWeekPulse({
      week: counts({ done: 1, planned: 3 }),
      streak: 2,
    });
    expect(p?.lifts).toEqual({ done: 1, planned: 3 });
    expect(p?.runs).toBeNull();
  });

  it("has nothing to say for a week with nothing done or planned", () => {
    const p = buildWeekPulse({
      week: counts({ done: 0, planned: null }),
      streak: 5,
    });
    expect(p).toBeNull();
  });

  it("zero streak hides the streak line", () => {
    const p = buildWeekPulse({
      week: counts({ done: 1, planned: null }),
      streak: 0,
    });
    expect(p?.streak).toBeNull();
  });
});

describe("the week the account began", () => {
  const perf = { pi: 63, loadBand: "moderate", deloadRecommended: false };

  it("is reviewed from the start day, with a first-week verdict", () => {
    // Joined on the Friday: three days of the week.
    const r = buildWeeklyReview(
      base({
        startKey: "2026-06-26",
        workouts: [{ date: "2026-06-26", tonnageKg: 5000 }],
        perf,
      })
    );
    expect(r?.firstDays).toEqual({ start: "2026-06-26", count: 3 });
    // The review names no score (App1 Q12), so the first week's verdict
    // says what the next weeks build rather than calling it a first score.
    expect(r?.headline?.verdict).toBe(
      "Your usual week takes shape over the next few weeks."
    );
  });

  it("is an ordinary week when the account began on its first day or before", () => {
    for (const startKey of ["2026-06-22", "2026-06-02", null]) {
      const r = buildWeeklyReview(
        base({
          startKey,
          workouts: [{ date: "2026-06-23", tonnageKg: 5000 }],
          perf,
        })
      );
      expect(r?.firstDays).toBeNull();
      expect(r?.headline?.verdict).toBe(
        verdictFor({
          delta: null,
          loadBand: "moderate",
          deloadRecommended: false,
        })
      );
    }
  });
});

describe("verdict words (house voice)", () => {
  it("is about you, never about load", () => {
    /* App1 Q12's rule for the review: a line is about the person, never
       about load. The high band read "A strong week, with training load
       running high.", a metric as the actor. Every band and flag. */
    for (const loadBand of [
      "deload",
      "low",
      "moderate",
      "high",
      "overreach",
      null,
    ]) {
      for (const delta of [-10, 0, 10, null]) {
        for (const deloadRecommended of [false, true]) {
          const args = { delta, loadBand, deloadRecommended };
          expect(verdictFor(args), JSON.stringify(args)).not.toMatch(
            /\bload\b/i
          );
        }
      }
    }
  });

  it("joins two statements with a full stop, never an em dash", () => {
    for (const args of [
      { delta: -10, loadBand: "deload", deloadRecommended: false },
      { delta: -7, loadBand: "moderate", deloadRecommended: false },
      { delta: 2, loadBand: "overreach", deloadRecommended: true },
    ]) {
      expect(verdictFor(args), JSON.stringify(args)).not.toMatch(/\u2014/);
    }
    expect(
      verdictFor({ delta: -10, loadBand: "deload", deloadRecommended: false })
    ).toBe("A light week. The plan picks up from here.");
    expect(
      verdictFor({ delta: -7, loadBand: "moderate", deloadRecommended: false })
    ).toBe("A softer week. This week’s plan resets the rhythm.");
  });
});

/* "2 of 6 sessions" under the week's first figure (owner, 26 December 2026),
   only where what was done is a part of what the week planned. */
describe("the week's planned sessions", () => {
  const ofPlanned = (
    lifts: { done: number; planned: number | null },
    runs: { done: number; planned: number | null }
  ) =>
    buildWeeklyReview(
      base({
        workouts: [{ date: "2026-06-22", tonnageKg: 2000 }],
        week: { lifts, runs: { ...runs, km: 5 } } as WeeklyReviewData["week"],
      })
    )?.training?.ofPlanned;

  it("counts lifts and runs together, a sport with none done included", () => {
    expect(ofPlanned({ done: 1, planned: 3 }, { done: 0, planned: 3 })).toBe(6);
    expect(ofPlanned({ done: 2, planned: 3 }, { done: 0, planned: null })).toBe(
      3
    );
  });

  it("says nothing with no plan, a plan met, or a session beyond it", () => {
    const none = { done: 0, planned: null };
    expect(ofPlanned({ done: 1, planned: null }, none)).toBeNull();
    expect(ofPlanned({ done: 3, planned: 3 }, none)).toBeNull();
    // One lift more than planned and one run fewer: "3 of 4" would hide
    // the lift that was extra.
    expect(
      ofPlanned({ done: 3, planned: 2 }, { done: 0, planned: 2 })
    ).toBeNull();
    // A run no plan asked for, beside a plan of lifts.
    expect(
      ofPlanned({ done: 1, planned: 3 }, { done: 1, planned: null })
    ).toBeNull();
  });
});

/* "2 more than the week before" on an up week, "As many as the week
   before" on a level one, and nothing on a week down (§14n rule 47). */
describe("the week before", () => {
  const twoLifts = [
    { date: "2026-06-22", tonnageKg: 2000 },
    { date: "2026-06-24", tonnageKg: 2000 },
  ];
  /** The week before this one (Monday 15 June) and its sessions. */
  const before = (sessions: number) => ({ weekKey: "2026-06-15", sessions });
  const review = (overrides: Partial<WeeklyReviewData>) =>
    buildWeeklyReview(base({ workouts: twoLifts, ...overrides }));

  it("says how many more sessions the week had than the one before", () => {
    expect(
      review({ weekBefore: before(0) })?.training?.moreThanWeekBefore
    ).toBe(2);
    expect(
      review({ weekBefore: before(1) })?.training?.moreThanWeekBefore
    ).toBe(1);
  });

  it("says a level week is level", () => {
    expect(
      review({ weekBefore: before(2) })?.training?.moreThanWeekBefore
    ).toBe(0);
  });

  it("says nothing of a week down", () => {
    expect(
      review({ weekBefore: before(5) })?.training?.moreThanWeekBefore
    ).toBeNull();
  });

  it("says nothing when the week before could not be read", () => {
    expect(
      review({ weekBefore: null })?.training?.moreThanWeekBefore
    ).toBeNull();
    expect(review({})?.training?.moreThanWeekBefore).toBeNull();
  });

  it("sets a week only against a full week the account had", () => {
    // The account's first days: there is no week before.
    expect(
      review({ startKey: "2026-06-24", weekBefore: before(0) })?.training
        ?.moreThanWeekBefore
    ).toBeNull();
    // Begun inside the week before: its first days were not a week.
    expect(
      review({ startKey: "2026-06-17", weekBefore: before(0) })?.training
        ?.moreThanWeekBefore
    ).toBeNull();
    // Begun on its Monday: a whole week, and the week is up on it.
    expect(
      review({ startKey: "2026-06-15", weekBefore: before(0) })?.training
        ?.moreThanWeekBefore
    ).toBe(2);
  });
});

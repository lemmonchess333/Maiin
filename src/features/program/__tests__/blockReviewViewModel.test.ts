/**
 * Block review view model (PROGRAM-BLOCK-01) — pins.
 *
 *   - window filtering (start inclusive, exclusive end)
 *   - per-week bucketing and consistency (capped at 1)
 *   - anchor first-half vs second-half best-set delta; anchors with
 *     no block data are omitted
 *   - thin data: empty block → calm verdict, never an error
 *   - no bodyweight anywhere in the model (locked: weight is not a
 *     block metric)
 */
import { describe, it, expect } from "vitest";
import { buildBlockReview } from "../blockReviewViewModel";
import type { ReviewWorkoutDoc } from "../blockReviewViewModel";
import type { LighterThan } from "../fullLoad";
import type { TrainingBlock } from "../trainingBlock";

const block: TrainingBlock = {
  id: "2026-07-06-strength_foundation",
  preset: "strength_foundation",
  title: "Strength Foundation",
  startDate: "2026-07-06",
  durationWeeks: 4,
  weeklyLiftTarget: 3,
  anchorExerciseIds: ["bench-press", "squat"],
  why: "",
  status: "active",
  createdAt: 1,
};

function lift(date: string, weightKg = 60): ReviewWorkoutDoc {
  return {
    date,
    exercises: [
      {
        exerciseId: "bench-press",
        exerciseName: "Bench Press",
        sets: [{ reps: 5, weightKg }],
      },
    ],
  };
}

describe("buildBlockReview", () => {
  it("filters to the block window (inclusive start, exclusive end)", () => {
    const review = buildBlockReview(block, [
      lift("2026-07-05"), // before
      lift("2026-07-06"), // week 1
      lift("2026-08-02"), // week 4 (last day)
      lift("2026-08-03"), // exclusive end — out
    ]);
    expect(review.completedLifts).toBe(2);
    expect(review.weeklyCounts).toEqual([1, 0, 0, 1]);
  });

  it("computes consistency against target, capped at 1", () => {
    const review = buildBlockReview(block, [
      lift("2026-07-06"),
      lift("2026-07-07"),
      lift("2026-07-08"),
    ]);
    expect(review.plannedLifts).toBe(12);
    expect(review.consistency).toBeCloseTo(3 / 12);

    const overachiever = buildBlockReview(
      { ...block, weeklyLiftTarget: 1, durationWeeks: 4 },
      [
        "2026-07-06",
        "2026-07-07",
        "2026-07-13",
        "2026-07-20",
        "2026-07-27",
      ].map((d) => lift(d))
    );
    expect(overachiever.consistency).toBe(1);
  });

  it("reports anchor first-half vs second-half best-set delta", () => {
    const review = buildBlockReview(block, [
      lift("2026-07-06", 60), // week 1 (first half)
      lift("2026-07-14", 62.5), // week 2 (first half, mid=2)
      lift("2026-07-21", 65), // week 3 (second half)
      lift("2026-08-01", 67.5), // week 4
    ]);
    expect(review.anchors).toHaveLength(1);
    expect(review.anchors[0]).toMatchObject({
      exerciseId: "bench-press",
      exerciseName: "Bench Press",
      startBestKg: 62.5,
      endBestKg: 67.5,
      deltaKg: 5,
    });
  });

  it("leaves out what the plan itself had lighter", () => {
    // A block opened the week after a marathon: the way back to 65 kg is no
    // gain, and a session taken easier or lifted heavier anyway still counts.
    const under = (
      date: string,
      weightKg: number,
      own: Partial<LighterThan> = {}
    ): ReviewWorkoutDoc => ({
      date,
      exercises: [
        {
          ...lift(date, weightKg).exercises[0],
          lighterThan: { weightKg: 65, reps: 5, ...own },
        },
      ],
    });
    const anchor = (...docs: ReviewWorkoutDoc[]) =>
      buildBlockReview(block, docs).anchors[0];
    const climb = [
      under("2026-07-06", 32.5),
      under("2026-07-14", 57.5, { climbing: true }),
    ];
    expect(anchor(...climb, lift("2026-08-01", 65))).toMatchObject({
      startBestKg: null,
      startE1rm: null,
      endBestKg: 65,
      deltaKg: null,
    });
    expect(
      anchor(under("2026-07-06", 57.5, { easier: true }), ...climb)
    ).toMatchObject({ startBestKg: 57.5 });
    expect(anchor(under("2026-07-06", 70), ...climb)).toMatchObject({
      startBestKg: 70,
    });
  });

  it("omits anchors with no block data (squat never trained)", () => {
    const review = buildBlockReview(block, [lift("2026-07-06")]);
    expect(review.anchors.map((a) => a.exerciseId)).toEqual(["bench-press"]);
  });

  it("half-only anchor data yields null delta, not a fake number", () => {
    const review = buildBlockReview(block, [lift("2026-07-06", 60)]);
    expect(review.anchors[0].startBestKg).toBe(60);
    expect(review.anchors[0].endBestKg).toBeNull();
    expect(review.anchors[0].deltaKg).toBeNull();
  });

  it("an empty block gets a calm verdict, never an error", () => {
    const review = buildBlockReview(block, []);
    expect(review.isEmpty).toBe(true);
    expect(review.consistency).toBe(0);
    expect(review.verdict).toMatch(/quiet block/i);
    expect(review.weeklyCounts).toEqual([0, 0, 0, 0]);
  });

  it("verdicts scale with consistency and never shame", () => {
    const high = buildBlockReview(
      { ...block, weeklyLiftTarget: 1 },
      ["2026-07-06", "2026-07-13", "2026-07-20", "2026-07-27"].map((d) =>
        lift(d)
      )
    );
    expect(high.verdict).toMatch(/showed up/i);
    const low = buildBlockReview(block, [lift("2026-07-06")]);
    expect(low.verdict).not.toMatch(/fail|behind|only|should/i);
  });

  it("never surfaces bodyweight — weight is not a block metric", () => {
    const review = buildBlockReview(block, [lift("2026-07-06")]);
    expect(JSON.stringify(review)).not.toMatch(/bodyweight|weightLoss/i);
  });
});

/* ─── The strength readout (handoff 12) ──────────────────────────────────
   The anchor slot's only metric was `bestSetKg` — the heaviest bar touched,
   which ignores reps entirely and therefore ranks 100 kg × 1 above 95 kg × 10.
   That is a real fact about the block and it stays, but it is not a strength
   readout: the second of those is the stronger performance.

   These pin the e1RM half. Note the ranking/display split — the SET is chosen
   by the point estimate (bands overlap, and overlapping bands have no order),
   while what gets shown is the band. ── */
describe("buildBlockReview — anchor e1RM (handoff 12)", () => {
  const withSets = (
    date: string,
    sets: Array<{ reps: number; weightKg: number }>
  ): ReviewWorkoutDoc => ({
    date,
    exercises: [
      { exerciseId: "bench-press", exerciseName: "Bench Press", sets },
    ],
  });

  it("picks the best set by estimated 1RM, not by the heaviest bar", () => {
    // 100x1 = 100 e1RM; 95x10 = 126.7. The heavier bar is the weaker set, and
    // this is exactly the case `bestSetKg` gets backwards.
    const review = buildBlockReview(block, [
      withSets("2026-07-06", [
        { reps: 1, weightKg: 100 },
        { reps: 10, weightKg: 95 },
      ]),
    ]);
    const anchor = review.anchors.find((a) => a.exerciseId === "bench-press")!;
    expect(anchor.startBestKg).toBe(100); // heaviest bar — unchanged
    expect(anchor.startE1rm!.point).toBe(127); // strongest performance
  });

  it("carries the band, not just the point", () => {
    const review = buildBlockReview(block, [
      withSets("2026-07-06", [{ reps: 10, weightKg: 95 }]),
    ]);
    const e = review.anchors[0].startE1rm!;
    expect(e.low).toBeLessThan(e.point);
    expect(e.high).toBeGreaterThan(e.point);
  });

  it("declines rather than guessing when the best set is a high-rep one", () => {
    // Above ~15 reps the %1RM map has broken down (Schoenfeld p.92). The row
    // still appears — the load fields are real — but the estimate is absent.
    const review = buildBlockReview(block, [
      withSets("2026-07-06", [{ reps: 25, weightKg: 40 }]),
    ]);
    expect(review.anchors[0].startBestKg).toBe(40);
    expect(review.anchors[0].startE1rm).toBeNull();
  });

  it("gives both halves independently, so a gain is computable", () => {
    const review = buildBlockReview(block, [
      withSets("2026-07-06", [{ reps: 5, weightKg: 90 }]), // week 1
      withSets("2026-07-27", [{ reps: 5, weightKg: 100 }]), // week 4
    ]);
    const a = review.anchors[0];
    expect(a.startE1rm!.point).toBe(105);
    expect(a.endE1rm!.point).toBe(117);
    expect(a.endE1rm!.point - a.startE1rm!.point).toBeGreaterThan(0);
  });

  it("degrades gracefully — a half with no data is null, not zero", () => {
    // The locked constraint: thin data produces a usable review, never an
    // error state. Zero would render as "your 1RM is 0 kg".
    const review = buildBlockReview(block, [
      withSets("2026-07-06", [{ reps: 5, weightKg: 90 }]),
    ]);
    expect(review.anchors[0].endE1rm).toBeNull();
  });
});

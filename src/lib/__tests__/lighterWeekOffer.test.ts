/**
 * The one lighter-week decision (whole-app grill Q11): the engine's
 * recommendation, for lifting, running and both, with words for the
 * reason that fired in the sport that carried the week.
 *
 * What the old banner got wrong, each held here: a lifting-only week the
 * engine flagged was never offered one (`loadFromRunning`, Lift4 (9)),
 * and every offer said "Your running load has been high, with signs of
 * reduced recovery", whichever reason fired.
 *
 * The guards it keeps are P1d pin 2's ("taper IS the deload; no
 * double-deload") and Lift4 (9)'s "only a lighter week that can be
 * taken". The fixtures use a 16-week marathon because its phase
 * boundaries are pinned by `taperCap.test.ts`: race=15, taper=12/13/14,
 * build/base below.
 */
import { describe, it, expect } from "vitest";
import {
  easeOffFits,
  lighterWeekOffer,
  lighterWeekOfferCanStand,
  lighterWeekTrigger,
  type LighterWeekDoc,
} from "../lighterWeekOffer";
import { shouldRecommendDeload } from "../performanceEngine";

const MARATHON = { totalWeeks: 16, distance: "marathon" as const };
const NO_RACE = {
  currentWeek: undefined,
  totalWeeks: undefined,
  distance: undefined,
};
/** The sessions a week the plan holds: what `doc` does, unless it says. */
const HYBRID_PLAN = { lifts: 3, runs: 3 };

/** A writer-shaped document: the usual week is 10,000 kg and 20 km. */
function doc(
  overrides: {
    deloadIndex?: number;
    deload?: boolean;
    recovery?: number;
    adherence?: number;
    lift?: [sessions: number, kg: number];
    run?: [sessions: number, km: number];
  } = {}
): LighterWeekDoc {
  const [liftSessions, liftTonnage] = overrides.lift ?? [3, 10000];
  const [runSessions, runKm] = overrides.run ?? [3, 20];
  /* Built as the writer stores it, adherence included, though the
     decision no longer reads it (Eng1 call 7). */
  const written = {
    performanceIndex: overrides.deloadIndex ?? 82,
    deloadIndex: overrides.deloadIndex ?? 82,
    deloadRecommended: overrides.deload ?? true,
    breakdown: {
      liftLoadScore: 80,
      runLoadScore: 80,
      recoveryScore: overrides.recovery ?? 60,
      adherenceScore: overrides.adherence ?? 80,
    },
    aggregates: { liftSessions, liftTonnage, runSessions, runKm },
    baseline: { liftTonnage: 10000, runKm: 20, weeksUsed: 4 },
  };
  return written;
}

function offer(
  week: LighterWeekDoc | null,
  extra: Partial<Parameters<typeof lighterWeekOffer>[0]> = {}
) {
  return lighterWeekOffer({
    week,
    plan: HYBRID_PLAN,
    lighterWeekAllowed: true,
    ...NO_RACE,
    ...extra,
  });
}

describe("one decision for both sports (Q11)", () => {
  it("offers a lifting-only week one, which Lift4 (9) never did", () => {
    const lifted = doc({ recovery: 40, lift: [4, 13000], run: [0, 0] });
    const answer = offer(lifted, { plan: { lifts: 4, runs: 0 } });
    expect(answer).not.toBeNull();
    expect(answer!.reason).toBe(
      "You lifted 30% more than your usual week, and your recovery score is low. A lighter week halves your sets, at the same weights."
    );
  });

  it("offers a running-only week one, in running's words", () => {
    const ran = doc({ recovery: 40, lift: [0, 0], run: [4, 26] });
    const answer = offer(ran, { plan: { lifts: 0, runs: 4 } });
    expect(answer!.reason).toBe(
      "You ran 30% more than your usual week, and your recovery score is low. A lighter week makes each run left a step shorter."
    );
  });

  it("names the sport furthest over its usual week in a week of both", () => {
    const both = doc({ recovery: 40, lift: [3, 11000], run: [3, 25] });
    expect(offer(both)!.reason).toBe(
      "You ran 25% more than your usual week, and your recovery score is low. A lighter week halves your sets and shortens your runs."
    );
  });

  it("never says running for a week with no runs", () => {
    for (const recovery of [40, 60]) {
      const lifted = doc({
        recovery,
        deloadIndex: recovery === 40 ? 82 : 72,
        lift: [4, 13000],
        run: [0, 0],
      });
      const answer = offer(lifted, { plan: { lifts: 4, runs: 0 } });
      expect(answer!.reason).toMatch(/^You lifted/);
      expect(answer!.reason).not.toMatch(/\bran\b|\bruns?\b|running/);
    }
  });

  it("never invents an offer the engine did not make", () => {
    expect(offer(doc({ deload: false, recovery: 40 }))).toBeNull();
    expect(offer(null)).toBeNull();
  });
});

describe("its words match the reason that fired", () => {
  it("recovery: a high week with a low recovery score", () => {
    const week = doc({ deloadIndex: 82, recovery: 40 });
    expect(lighterWeekTrigger(week, null, null)).toBe("recovery");
  });

  it("sustained: high two weeks running, once", () => {
    const week = doc({ deloadIndex: 88, run: [4, 26] });
    const previous = doc({ deloadIndex: 86 });
    expect(lighterWeekTrigger(week, previous, null)).toBe("sustained");
    expect(offer(week, { previous })!.reason).toBe(
      "You’ve run well above your usual week two weeks in a row. A lighter week halves your sets and shortens your runs."
    );
  });

  it("names no reason for missed targets: the engine has none (Eng1 call 7)", () => {
    /* "Slipping" (70 or more while the plan's targets were missed) went
       with the engine's branch, LIFT-EV-09. A stored week flagged before
       then, at a reading only that branch could flag, says the week. */
    const week = doc({ deloadIndex: 74, adherence: 40, lift: [3, 12000] });
    expect(lighterWeekTrigger(week, null, null)).toBeNull();
    expect(offer(week)!.reason).toBe(
      "You lifted 20% more than your usual week. A lighter week halves your sets and shortens your runs."
    );
    expect(offer(week)!.reason).not.toMatch(/target/);
  });

  it("follows the engine's order when more than one reason holds", () => {
    // Recovery is the engine's first branch, so it names the week.
    const week = doc({ deloadIndex: 88, recovery: 40, adherence: 40 });
    expect(lighterWeekTrigger(week, doc({ deloadIndex: 86 }), null)).toBe(
      "recovery"
    );
  });

  it("agrees with the engine on every reading it finds a reason for", () => {
    /* The branches are found by asking the engine's own function with
       the other two held off, so a reason this names is one the engine
       recommends on. Swept over its scales. */
    for (const idx of [60, 70, 75, 80, 84, 85, 90, 99]) {
      for (const recovery of [30, 44, 45, 60]) {
        for (const adherence of [30, 49, 50, 80]) {
          for (const prev of [undefined, 80, 86]) {
            const week = doc({ deloadIndex: idx, recovery, adherence });
            const previous =
              prev === undefined ? null : doc({ deloadIndex: prev });
            const trigger = lighterWeekTrigger(week, previous, null);
            // Adherence is swept to show it no longer moves either.
            const engine = shouldRecommendDeload(idx, recovery, prev);
            expect(
              trigger !== null,
              `${idx}/${recovery}/${adherence}/${prev}`
            ).toBe(engine);
          }
        }
      }
    }
  });

  it("reads the figure the engine asks in, the score where it is absent", () => {
    // A document from before `deloadIndex` was stored.
    const legacy = { ...doc({ recovery: 40 }), deloadIndex: undefined };
    expect(lighterWeekTrigger(legacy, null, null)).toBe("recovery");
  });

  it("says the week, not a reason, when the phone cannot tell which fired", () => {
    // An older document with no sub-scores and no week before it.
    const bare: LighterWeekDoc = {
      ...doc({ deloadIndex: 74, lift: [3, 12000] }),
      breakdown: undefined,
    };
    const answer = offer(bare);
    expect(answer!.trigger).toBeNull();
    expect(answer!.reason).toBe(
      "You lifted 20% more than your usual week. A lighter week halves your sets and shortens your runs."
    );
  });

  it("speaks of what the person did, never of load (CODING_STANDARDS)", () => {
    const reasons = [
      offer(doc({ recovery: 40 })),
      offer(doc({ deloadIndex: 88 }), { previous: doc({ deloadIndex: 86 }) }),
      offer(doc({ deloadIndex: 74, lift: [3, 12000] })),
    ].map((o) => o!.reason);
    for (const reason of reasons) {
      expect(reason, reason).not.toMatch(/\b(load|volume|baseline|index)\b/i);
      for (const sentence of reason.split(/(?<=\.) /)) {
        expect(sentence.split(" ").length, sentence).toBeLessThanOrEqual(15);
      }
    }
  });
});

/* The audit's week (23 December 2026): 2 of 6 planned lifts and two runs
   the plan never asked for, 25% over the usual kilometres. Train offered
   to halve the sets, and the review said to ease off. The engine
   compares a week with the usual one, so it is the offer that has to read
   the plan. */
describe("a week that missed its plan is not eased", () => {
  const RECOVERY = { recovery: 40 };

  it("is quiet when most of the lifts were missed and running went up", () => {
    const week = doc({ ...RECOVERY, lift: [2, 9000], run: [2, 25] });
    expect(offer(week, { plan: { lifts: 6, runs: 0 } })).toBeNull();
  });

  it("is quiet when the sport that went up missed most of its own plan", () => {
    const week = doc({ ...RECOVERY, lift: [2, 13000], run: [0, 0] });
    expect(offer(week, { plan: { lifts: 6, runs: 0 } })).toBeNull();
    // Half is still most of a week to come; over half is a week trained.
    const half = doc({ ...RECOVERY, lift: [3, 13000], run: [0, 0] });
    expect(offer(half, { plan: { lifts: 6, runs: 0 } })).toBeNull();
    const done = doc({ ...RECOVERY, lift: [4, 13000], run: [0, 0] });
    expect(offer(done, { plan: { lifts: 6, runs: 0 } })).not.toBeNull();
  });

  it("never halves the sets for running the plan does not hold", () => {
    const week = doc({ ...RECOVERY, lift: [4, 10000], run: [4, 30] });
    expect(offer(week, { plan: { lifts: 4, runs: 0 } })).toBeNull();
    // With lifting over its usual week too, the words are lifting's.
    const both = doc({ ...RECOVERY, lift: [4, 12000], run: [4, 30] });
    expect(offer(both, { plan: { lifts: 4, runs: 0 } })!.why).toMatch(
      /^You lifted 20% more/
    );
  });

  it("STILL offers one to a runner over their plan who skipped the lifts", () => {
    const week = doc({ ...RECOVERY, lift: [0, 0], run: [4, 36] });
    expect(offer(week, { plan: { lifts: 4, runs: 4 } })!.why).toMatch(
      /^You ran 80% more/
    );
  });

  it("with neither sport over its usual week, reads the whole plan", () => {
    const week = doc({ ...RECOVERY, lift: [2, 10000], run: [1, 20] });
    expect(offer(week, { plan: { lifts: 4, runs: 3 } })).toBeNull();
    expect(offer(week, { plan: { lifts: 2, runs: 2 } })).not.toBeNull();
  });

  it("counts a circuit as a lift done, as adherence does", () => {
    const week = doc({ ...RECOVERY, lift: [1, 13000], run: [0, 0] });
    const circuits = {
      ...week,
      aggregates: { ...week.aggregates, circuitSessions: 2 },
    };
    expect(offer(week, { plan: { lifts: 4, runs: 0 } })).toBeNull();
    expect(offer(circuits, { plan: { lifts: 4, runs: 0 } })).not.toBeNull();
  });

  it("does not guess at a document with no session counts", () => {
    const week = doc({ ...RECOVERY, lift: [2, 13000] });
    const uncounted = {
      ...week,
      aggregates: { liftTonnage: 13000, runKm: 20 },
    };
    expect(offer(uncounted, { plan: { lifts: 6, runs: 0 } })).not.toBeNull();
  });

  /* The review says "ease off" as advice, not as a cut to the plan, so it
     stands for running the plan does not hold, once the plan was done. */
  it("the review's own advice holds for a free runner who did the lifts", () => {
    const week = doc({ ...RECOVERY, lift: [4, 10000], run: [4, 30] });
    const lifts = (done: number) => ({ done, planned: 4 });
    const runs = { done: 4, planned: null };
    expect(easeOffFits(week, { lifts: lifts(4), runs })).toBe(true);
    expect(easeOffFits(week, { lifts: lifts(1), runs })).toBe(false);
    // Nothing planned is nothing missed.
    const none = { done: 0, planned: null };
    expect(easeOffFits(week, { lifts: none, runs })).toBe(true);
  });
});

describe("only a lighter week that can be taken", () => {
  it("is not offered when Train's menu could not take one (Lift4 (9))", () => {
    // Its button sends the menu's command (`applyDeloadWeek`), which the
    // server refuses on a lighter week, the week straight after one and a
    // first week back.
    expect(
      offer(doc({ recovery: 40 }), { lighterWeekAllowed: false })
    ).toBeNull();
  });

  it("is not offered through a race's taper or race week (P1d pin 2)", () => {
    for (const currentWeek of [12, 13, 14, 15]) {
      expect(
        offer(doc({ recovery: 40 }), { currentWeek, ...MARATHON }),
        `week ${currentWeek}`
      ).toBeNull();
    }
  });

  it("STILL offers one during base and build: the over-guard direction", () => {
    for (const currentWeek of [0, 5, 11]) {
      expect(
        offer(doc({ recovery: 40 }), { currentWeek, ...MARATHON }),
        `week ${currentWeek}`
      ).not.toBeNull();
    }
  });

  it("tolerates a partial race plan without suppressing", () => {
    // Mid-regeneration a plan can carry some fields and not others; a
    // half-written plan is not evidence of a taper.
    expect(
      offer(doc({ recovery: 40 }), {
        currentWeek: 13,
        totalWeeks: undefined,
        distance: "marathon",
      })
    ).not.toBeNull();
  });

  /* Train asks this of the plan alone, before the week's figures are
     read, to know whether an offer it drew earlier in the week could
     still be there (`lighterWeekOfferMemory`). It has to give the answer
     the decision itself gives for a week the engine flagged. */
  it("says from the plan alone whether an offer could stand", () => {
    const plans = [
      { lighterWeekAllowed: true, ...NO_RACE },
      { lighterWeekAllowed: false, ...NO_RACE },
      ...[0, 5, 11, 12, 13, 14, 15].map((currentWeek) => ({
        lighterWeekAllowed: true,
        currentWeek,
        ...MARATHON,
      })),
      {
        lighterWeekAllowed: true,
        currentWeek: 13,
        totalWeeks: undefined,
        distance: "marathon" as const,
      },
    ];
    for (const plan of plans) {
      expect(lighterWeekOfferCanStand(plan), JSON.stringify(plan)).toBe(
        offer(doc({ recovery: 40 }), plan) !== null
      );
    }
    expect(lighterWeekOfferCanStand(plans[0])).toBe(true);
    expect(lighterWeekOfferCanStand(plans[1])).toBe(false);
  });
});

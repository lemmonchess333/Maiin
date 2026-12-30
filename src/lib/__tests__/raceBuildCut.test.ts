/**
 * G2: who is asked to slow a cut through a race build, what it saves, and
 * the way back after the race. The runner is the build list's: a woman of
 * 62 kg, 165 cm, 33, resting burn 1,325 kcal.
 */
import { describe, expect, it } from "vitest";
import type { UserProfile } from "../auth";
import {
  buildGoalWeightPersistPayload,
  buildKeptGoalPayload,
  type GoalWeightProfileInputs,
} from "../goalWeightPlan";
import {
  raceCutWords,
  resumeCutOffer,
  runningLeavesLittle,
  slowCutOffer,
  type NextRunWeek,
} from "../raceBuildCut";
import {
  activityLevelForTraining,
  type TrainingBody,
} from "../trainingActivityLevel";
import { group } from "@/test/localeGrouping";

const TODAY = "2026-11-16";
const RACE = "2027-02-21";

/** Someone whose target is set for `runKm` a week, losing `rate` kg a week. */
function runner({
  runKm,
  rate,
  over = {},
}: {
  runKm: number;
  rate: number;
  over?: Partial<TrainingBody> & Partial<UserProfile>;
}): UserProfile {
  const body = {
    weightKg: 62,
    heightCm: 165,
    age: 33,
    sex: "female" as const,
    ...over,
  };
  const base = {
    ...body,
    runMode: "race_prep",
    raceGoal: { distance: "marathon", targetDate: RACE },
    activityLevel: activityLevelForTraining({
      ...(body as TrainingBody),
      liftDays: 0,
      weeklyRunKm: runKm,
    }),
  };
  const { payload } = buildGoalWeightPersistPayload({
    profile: base as GoalWeightProfileInputs,
    currentKg: body.weightKg,
    targetKg: rate > 0 ? body.weightKg - 8 : body.weightKg,
    rateKgPerWeek: rate,
  });
  return { ...base, ...payload } as unknown as UserProfile;
}

const build = (runKm: number): NextRunWeek => ({ runKm, phase: "build" });
const slow = (
  profile: UserProfile,
  over: Partial<Parameters<typeof slowCutOffer>[0]> = {}
) =>
  slowCutOffer({
    profile,
    target: profile.targetCalories!,
    learned: false,
    today: TODAY,
    next: build(65),
    ...over,
  });

describe("the offer to slow the cut", () => {
  it("is made at 62 kg, 0.5 kg a week and 65 km a week", () => {
    const profile = runner({ runKm: 65, rate: 0.5 });
    const offer = slow(profile)!;
    expect(offer).toMatchObject({ kind: "slow", from: 0.5, to: 0.25 });
    expect(offer.race).toBe(RACE);
    // 0.25 kg a week is 270 kcal a day where 0.5 is 550.
    expect(offer.nextTarget - profile.targetCalories!).toBe(280);
    expect(offer.payload.weeklyRateKg).toBe(-0.25);
    expect(offer.payload.goalWeightKg).toBe(profile.goalWeightKg);
    // And taking it is an answer: the running no longer leaves too little.
    expect(runningLeavesLittle(profile, offer.nextTarget, 65)).toBe(false);
  });

  it("is not made at 25 km a week and maintenance, nor at any distance there", () => {
    for (const km of [25, 45, 65, 81])
      expect(
        slow(runner({ runKm: km, rate: 0 }), { next: build(km) }),
        `${km} km`
      ).toBeNull();
  });

  it("is not made where the running is a small part of the day", () => {
    // The cut alone takes this one under resting burn; 12 km a week for a 5K
    // is not why.
    const profile = runner({ runKm: 12, rate: 0.5 });
    expect(profile.targetCalories!).toBeLessThan(1325);
    expect(slow(profile, { next: build(12) })).toBeNull();
    const heavier = runner({
      runKm: 15,
      rate: 0.5,
      over: { weightKg: 110, heightCm: 180, sex: "male", age: 45 },
    });
    expect(slow(heavier, { next: build(15) })).toBeNull();
  });

  it("is not made at the slowest pace, while gaining, or for a typed target", () => {
    expect(slow(runner({ runKm: 65, rate: 0.25 }))).toBeNull();
    const gaining = {
      ...runner({ runKm: 65, rate: 0.5 }),
      weeklyRateKg: 0.5,
      program: { goal: "lean bulk", currentPhase: "base" },
    } as UserProfile;
    expect(slow(gaining)).toBeNull();
    expect(
      slow({ ...runner({ runKm: 65, rate: 0.5 }), customCalorieTarget: 1500 })
    ).toBeNull();
  });

  it("needs a race ahead and a week of its build", () => {
    const profile = runner({ runKm: 65, rate: 0.5 });
    expect(slow(profile, { next: null })).toBeNull();
    expect(slow(profile, { next: { runKm: 65, phase: null } })).toBeNull();
    expect(slow(profile, { next: { runKm: 65, phase: "race" } })).toBeNull();
    expect(slow(profile, { today: "2027-02-22" })).toBeNull();
    expect(slow({ ...profile, runMode: "freeform" })).toBeNull();
  });

  it("leaves the taper alone, which already pauses the cut", () => {
    const profile = runner({ runKm: 65, rate: 0.5 });
    const next: NextRunWeek = { runKm: 45, phase: "taper" };
    expect(slow(profile, { next })).toBeNull();
  });

  it("moves a learned target by the change in the cut", () => {
    const profile = {
      ...runner({ runKm: 65, rate: 0.5 }),
      adaptiveCapState: {
        lastApplied: 1700,
        lastAppliedAt: "2026-11-10T08:00:00.000Z",
      },
    } as unknown as UserProfile;
    const offer = slow(profile, { target: 1700, learned: true })!;
    expect(offer.nextTarget).toBe(1980);
    expect(offer.payload.adaptiveCapState?.lastApplied).toBe(1980);
  });
});

describe("the offer to go back", () => {
  const slowed = runner({ runKm: 65, rate: 0.25 });
  const answers = { slowedFrom: 0.5, race: RACE };
  const back = (
    today: string,
    profile = slowed,
    said: Parameters<typeof resumeCutOffer>[0]["answers"] = answers,
    paused = false
  ) =>
    resumeCutOffer({
      profile,
      target: profile.targetCalories!,
      learned: false,
      today,
      answers: said,
      paused,
      planned: null,
    });

  it("waits for the race and the week after it", () => {
    expect(back("2027-02-20")).toBeNull();
    expect(back("2027-02-21")).toBeNull();
    expect(back("2027-02-28")).toBeNull();
    const offer = back("2027-03-01")!;
    expect(offer).toMatchObject({ kind: "resume", from: 0.25, to: 0.5 });
    expect(slowed.targetCalories! - offer.nextTarget).toBe(280);
  });

  it("comes at once when the race has gone from the plan, and holds for another", () => {
    expect(back(TODAY, { ...slowed, runMode: "freeform" })).not.toBeNull();
    expect(
      back("2027-03-05", {
        ...slowed,
        raceGoal: { distance: "marathon", targetDate: "2027-06-06" },
      } as UserProfile)
    ).toBeNull();
  });

  it("counts from the race that was run, not the one it was slowed for", () => {
    const ran = (targetDate: string) =>
      ({
        ...slowed,
        raceGoal: { distance: "marathon", targetDate },
      }) as UserProfile;
    // Moved a month later, or a second race booked after the first.
    expect(back("2027-03-22", ran("2027-03-21"))).toBeNull();
    expect(back("2027-03-28", ran("2027-03-21"))).toBeNull();
    expect(back("2027-03-29", ran("2027-03-21"))).not.toBeNull();
    // Moved a month earlier.
    expect(back("2027-01-25", ran("2027-01-24"))).toBeNull();
    expect(back("2027-02-01", ran("2027-01-24"))).not.toBeNull();
  });

  it("is never made while something hurts or they are ill", () => {
    const off = { ...slowed, runMode: "freeform" } as UserProfile;
    expect(back(TODAY, off, answers, true)).toBeNull();
    expect(back("2027-03-05", slowed, answers, true)).toBeNull();
    expect(back("2027-03-05", slowed, answers, false)).not.toBeNull();
  });

  it("asks nothing of a pace changed since, or one answered", () => {
    expect(back("2027-03-05", runner({ runKm: 65, rate: 0.5 }))).toBeNull();
    expect(
      back("2027-03-05", slowed, { ...answers, slowedFrom: null })
    ).toBeNull();
    expect(back("2027-03-05", slowed, {})).toBeNull();
  });
});

describe("going back to a pace the day has room for", () => {
  // 0.75 a week leaves 1,459 at 62 kg and 65 km a week, 1,734 at 0.5.
  const quiet = runner({ runKm: 25, rate: 0.25 });
  const back = (was: number) =>
    resumeCutOffer({
      profile: quiet,
      target: quiet.targetCalories!,
      learned: false,
      today: "2027-03-01",
      answers: { slowedFrom: was, race: RACE },
      planned: null,
      paused: false,
    });

  it("offers nothing where every faster one is under rest", () => {
    // 1,822 less 550 is under her 1,325.
    expect(back(0.5)).toBeNull();
    expect(back(0.75)).toBeNull();
  });

  it("offers the fastest one that is not, and says what the pace was", () => {
    const profile = runner({ runKm: 45, rate: 0.25 });
    const made = resumeCutOffer({
      profile,
      target: profile.targetCalories!,
      learned: false,
      today: "2027-03-01",
      answers: { slowedFrom: 0.75, race: RACE },
      planned: null,
      paused: false,
    })!;
    expect(made).toMatchObject({ to: 0.5, was: 0.75 });
    const words = raceCutWords(made, "kg");
    expect(words.line).toBe(
      "You were losing 0.75 kg a week. Lose 0.5 kg a week now?"
    );
    expect(words.accept).toBe("Lose 0.5 kg a week");
  });
});

describe("the words", () => {
  const offer = slow(runner({ runKm: 65, rate: 0.5 }))!;

  it("name the running, the food and the pace, and no health", () => {
    const words = raceCutWords(offer, "kg");
    expect(words.heading).toBe(
      "Your daily target is low for next week’s running."
    );
    expect(words.line).toBe("Lose weight more slowly until the race?");
    expect(words.target).toBe(
      `You would eat ${group(offer.nextTarget)} kcal a day and lose 0.25 kg a week in place of 0.5 kg.`
    );
    expect([words.accept, words.keep]).toEqual(["Slow it down", "Keep it"]);
  });

  it("name the pace the lowest target gives, not the one picked", () => {
    // 50 kg and 155 cm on a level she chose: 0.75 a week would take her
    // under 1,200 kcal, and 1,200 loses a third of a kilo.
    const body = runner({
      runKm: 45,
      rate: 0.75,
      over: { weightKg: 50, heightCm: 155 },
    });
    const small: UserProfile = {
      ...body,
      activityLevel: "light",
      goalWeightKg: 46,
      weeklyRateKg: -0.75,
      program: { ...body.program!, goal: "cut" },
    };
    small.targetCalories = buildKeptGoalPayload(small).payload.targetCalories;
    expect(small.targetCalories).toBe(1200);
    const offer = slow(small, { next: build(45) })!;
    expect(offer.from).toBe(0.75);
    expect(raceCutWords(offer, "kg").target).toBe(
      `You would eat ${group(offer.nextTarget)} kcal a day and lose 0.25 kg a week in place of about 0.3 kg.`
    );
  });

  it("give the pace in pounds to a reader in pounds or stone", () => {
    for (const unit of ["lbs", "st"] as const)
      expect(raceCutWords(offer, unit).target).toContain(
        "lose 0.55 lb a week in place of 1.10 lb."
      );
  });
});

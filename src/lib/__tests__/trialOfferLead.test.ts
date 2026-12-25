import { describe, expect, it } from "vitest";
import {
  TRIAL_OFFER_COPY,
  trialOfferLater,
  trialOfferLead,
  trialOfferRaceLine,
  trialOfferReasons,
} from "../trialOffer";
import { PRO_JOB_LINES } from "@/components/paywall/proIncludesCopy";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";

const lead = (over: Partial<Parameters<typeof trialOfferLead>[0]> = {}) =>
  trialOfferLead({
    proRace: "half",
    lifts: true,
    freeWeekUsed: false,
    ...over,
  });

describe("trialOfferLead: what stays free, said truly", () => {
  it("the whole plan, for every plan that is free throughout", () => {
    for (const proRace of [null, undefined, "5k", "10k"])
      expect(lead({ proRace })).toBe(TRIAL_OFFER_COPY.lead);
  });

  it("the lifting and week 1, for a half marathon or longer", () => {
    expect(lead()).toBe(
      "Your lifting plan stays free, and so does week 1 of your half marathon plan. Pro adds:"
    );
    expect(lead({ proRace: "50mi" })).toContain(
      "week 1 of your 50-mile race plan."
    );
  });

  it("no lifting for a plan with none, and no week 1 once it is used", () => {
    expect(lead({ lifts: false })).toBe(
      "Week 1 of your half marathon plan stays free. Pro adds:"
    );
    expect(lead({ freeWeekUsed: true })).toBe(
      "Your lifting plan stays free, and so does race day of your half marathon plan. Pro adds:"
    );
    expect(lead({ lifts: false, freeWeekUsed: true })).toBe(
      "Race day of your half marathon plan stays free. Pro adds:"
    );
  });
});

describe("trialOfferReasons: three, each true of this person", () => {
  const reasons = (
    over: Partial<Parameters<typeof trialOfferReasons>[0]> = {}
  ) =>
    trialOfferReasons({
      proRace: null,
      freeWeekUsed: false,
      macrosShift: true,
      planMacros: false,
      pinnedTarget: false,
      ...over,
    });

  it("is three for everyone, no line twice", () => {
    for (const proRace of [null, "10k", "marathon"])
      for (const freeWeekUsed of [true, false])
        for (const macrosShift of [true, false])
          for (const pinnedTarget of [true, false]) {
            const said = reasons({
              proRace,
              freeWeekUsed,
              macrosShift,
              pinnedTarget,
            });
            expect(new Set(said).size).toBe(3);
          }
  });

  it("the meals, the macros and the target where macros would move", () => {
    expect(reasons()).toEqual([
      TRIAL_OFFER_COPY.meals,
      PRO_JOB_LINES.training_macros,
      TRIAL_OFFER_COPY.target,
    ]);
    expect(reasons({ planMacros: true })[1]).toBe(TRIAL_OFFER_COPY.planMacros);
  });

  it("the charts in the macros' place where they would not", () => {
    expect(reasons({ macrosShift: false })).toEqual([
      TRIAL_OFFER_COPY.meals,
      TRIAL_OFFER_COPY.target,
      TRIAL_OFFER_COPY.charts,
    ]);
  });

  it("a race plan whose first week is free is not on it", () => {
    expect(reasons({ proRace: "marathon" })).toEqual(reasons());
  });

  it("a race plan that waits on Pro today leads it", () => {
    expect(reasons({ proRace: "marathon", freeWeekUsed: true })[0]).toBe(
      "Your full marathon plan"
    );
  });

  it("sells no adapting to someone who set their target by hand", () => {
    const pinned = reasons({ macrosShift: false, pinnedTarget: true });
    expect(pinned).toEqual([
      TRIAL_OFFER_COPY.meals,
      TRIAL_OFFER_COPY.charts,
      PRO_JOB_LINES.readiness,
    ]);
    // Nothing left for the small print to say of it.
    expect(trialOfferLater(pinned, true)).toBeNull();
    expect(trialOfferLater(reasons({ pinnedTarget: true }), true)).toBe(
      TRIAL_OFFER_COPY.laterReadiness
    );
  });

  it("names the daily cap", () => {
    expect(TRIAL_OFFER_COPY.meals).toContain(
      `up to ${DAILY_AI_LIMITS.pro} a day`
    );
  });
});

describe("what waits is said to wait", () => {
  it("the lead over the three promises none of them for day one", () => {
    expect(TRIAL_OFFER_COPY.lead).not.toMatch(/day one|today/i);
  });

  it("the small print says the target needs two weeks and what readiness reads", () => {
    const later = trialOfferLater([TRIAL_OFFER_COPY.charts], false);
    expect(later).toMatch(/two weeks of meals and weigh-ins/);
    expect(later).toMatch(/sleep in Apple Health/);
    // The charts are said once, in the reasons or here.
    expect(later).not.toMatch(/charts/);
    const withoutCharts = trialOfferLater([], false);
    expect(withoutCharts).toMatch(/two weeks of meals and weigh-ins/);
    expect(withoutCharts).toMatch(/charts go back past your last 3 months/);
  });
});

describe("trialOfferRaceLine: the day a long race plan needs Pro", () => {
  // 4 January 2027 is a Monday.
  const line = (over: Partial<Parameters<typeof trialOfferRaceLine>[0]> = {}) =>
    trialOfferRaceLine({
      proRace: "marathon",
      freeWeekUsed: false,
      runPlan: {},
      today: "2027-01-06",
      withTrial: true,
      ...over,
    });

  it("names the second week and its Monday, inside the trial", () => {
    expect(line()).toBe(
      "From week 2, on 11 January, your marathon plan is part of Pro."
    );
  });

  it("a plan that starts next Monday reaches week 2 after the trial, and it says so", () => {
    expect(line({ today: "2027-01-08", runPlan: { leadInWeek: "x" } })).toBe(
      "From week 2, on 18 January, your marathon plan is part of Pro. A trial started today ends by then."
    );
    // A Monday's trial ends on the Monday week 2 starts.
    expect(line({ today: "2027-01-04" })).toMatch(/ends by then\.$/);
  });

  it("says nothing of a trial where none is offered", () => {
    expect(line({ today: "2027-01-04", withTrial: false })).not.toMatch(
      /trial/
    );
  });

  it("no day while the plan is read, and no line where there is no such week", () => {
    expect(line({ runPlan: null })).toBe(
      "From week 2, your marathon plan is part of Pro."
    );
    expect(line({ proRace: "10k" })).toBeNull();
    expect(line({ freeWeekUsed: true })).toBeNull();
  });
});

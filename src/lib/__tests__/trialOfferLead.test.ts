import { describe, expect, it } from "vitest";
import {
  TRIAL_OFFER_COPY,
  trialOfferDayOne,
  trialOfferLead,
  trialOfferRaceLine,
} from "../trialOffer";
import { PRO_JOB_LINES } from "@/components/paywall/proIncludesCopy";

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
      "Your lifting plan stays free, and so does week 1 of your half marathon plan. From day one, Pro adds:"
    );
    expect(lead({ proRace: "50mi" })).toContain(
      "week 1 of your 50-mile race plan."
    );
  });

  it("no lifting for a plan with none, and no week 1 once it is used", () => {
    expect(lead({ lifts: false })).toBe(
      "Week 1 of your half marathon plan stays free. From day one, Pro adds:"
    );
    expect(lead({ freeWeekUsed: true })).toBe(
      "Your lifting plan stays free, and so does race day of your half marathon plan. From day one, Pro adds:"
    );
    expect(lead({ lifts: false, freeWeekUsed: true })).toBe(
      "Race day of your half marathon plan stays free. From day one, Pro adds:"
    );
  });
});

describe("trialOfferDayOne: what Pro does today, and nothing that waits", () => {
  const dayOne = (over: Partial<Parameters<typeof trialOfferDayOne>[0]> = {}) =>
    trialOfferDayOne({
      proRace: null,
      freeWeekUsed: false,
      macrosShift: true,
      planMacros: false,
      ...over,
    });

  it("a race plan whose first week is free is not on it", () => {
    expect(dayOne({ proRace: "marathon" })).toEqual(dayOne());
  });

  it("a race plan that waits on Pro today leads it", () => {
    expect(dayOne({ proRace: "marathon", freeWeekUsed: true })[0]).toBe(
      "Your full marathon plan"
    );
  });

  it("with no macros to move, the meals alone, and no readiness", () => {
    expect(dayOne({ macrosShift: false })).toEqual([PRO_JOB_LINES.ai_meals]);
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

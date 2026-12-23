import { describe, expect, it } from "vitest";
import { TRIAL_OFFER_COPY, trialOfferLead } from "../trialOffer";

const lead = (over: Partial<Parameters<typeof trialOfferLead>[0]> = {}) =>
  trialOfferLead({
    proRace: "half",
    lifts: true,
    freeWeekUsed: false,
    ...over,
  });

describe("trialOfferLead: what stays free, said truly", () => {
  it("the whole plan, for every plan with no Pro weeks in it", () => {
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
      "Your lifting plan stays free, and so do the taper and race day of your half marathon plan. From day one, Pro adds:"
    );
    expect(lead({ lifts: false, freeWeekUsed: true })).toBe(
      "The taper and race day of your half marathon plan stay free. From day one, Pro adds:"
    );
  });
});

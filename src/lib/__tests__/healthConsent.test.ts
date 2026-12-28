/**
 * The stored health-details agreement, read for Settings › Social &
 * privacy's line (Priv1 call 1): the day it was given, by the server's
 * clock, or that it was given while that date is still on its way.
 */
import { describe, expect, it } from "vitest";
import {
  HEALTH_CONSENT_COPY,
  HEALTH_CONSENT_DECLINED_COPY,
  HEALTH_CONSENT_DECLINED_SIGNED_OUT_COPY,
  HEALTH_CONSENT_SETTINGS_COPY,
  HEALTH_DATA_CONSENT_VERSION,
  hasCurrentHealthConsent,
  healthConsentAgreedAt,
  healthConsentSettingsLine,
} from "@/lib/healthConsent";
import { formatDayMonthYear } from "@/utils/formatters";

const day = new Date(2026, 10, 21, 10, 30);
const stamped = { toDate: () => day };

describe("healthConsentAgreedAt", () => {
  it("reads the server's time", () => {
    expect(
      healthConsentAgreedAt({
        at: stamped,
        version: HEALTH_DATA_CONSENT_VERSION,
      })
    ).toEqual(day);
  });

  it("is null while the time is on its way, and for no agreement", () => {
    expect(
      healthConsentAgreedAt({ at: null, version: HEALTH_DATA_CONSENT_VERSION })
    ).toBeNull();
    expect(healthConsentAgreedAt(undefined)).toBeNull();
    expect(healthConsentAgreedAt({ at: stamped, version: 0 })).toBeNull();
    expect(
      healthConsentAgreedAt({
        at: { toDate: () => new Date(Number.NaN) },
        version: HEALTH_DATA_CONSENT_VERSION,
      })
    ).toBeNull();
  });
});

describe("healthConsentSettingsLine", () => {
  it("says the day, and how to withdraw", () => {
    expect(
      healthConsentSettingsLine(
        { at: stamped, version: HEALTH_DATA_CONSENT_VERSION },
        formatDayMonthYear
      )
    ).toBe(
      `Agreed on ${formatDayMonthYear(day)}. ${HEALTH_CONSENT_SETTINGS_COPY.withdraw}`
    );
  });

  it("says it was agreed while the day is on its way", () => {
    expect(
      healthConsentSettingsLine(
        { at: null, version: HEALTH_DATA_CONSENT_VERSION },
        formatDayMonthYear
      )
    ).toBe(`Agreed. ${HEALTH_CONSENT_SETTINGS_COPY.withdraw}`);
  });

  it("says nothing for an account with no agreement", () => {
    expect(healthConsentSettingsLine(undefined, formatDayMonthYear)).toBeNull();
  });
});

/* The list is what the person agrees to: a detail added later means a new
   version and everyone asked again, so it names everything Tropos stores
   now. Optional step counts are compared only on the phone. */
describe("what the agreement names", () => {
  const STORED = [
    "weight",
    "height",
    "injuries",
    "the food you log",
    "the heart rate from your runs",
  ];

  it("lists the health details Tropos stores", () => {
    for (const detail of STORED)
      expect(HEALTH_CONSENT_COPY.stored).toContain(detail);
  });

  it("separates optional on-device steps from the data Tropos stores", () => {
    expect(HEALTH_CONSENT_COPY.stored).not.toMatch(/\bstep(s)?\b/i);
    expect(HEALTH_CONSENT_COPY.use).toContain(
      "If you allow it, Tropos reads steps from Apple Health on your phone to check your activity level."
    );
    expect(HEALTH_CONSENT_COPY.use).toContain(
      "Tropos never saves your step count or sends it off your phone."
    );
    for (const declined of [
      HEALTH_CONSENT_DECLINED_COPY,
      HEALTH_CONSENT_DECLINED_SIGNED_OUT_COPY,
    ]) {
      expect(declined.body).toContain(
        "Connecting steps from Apple Health is optional."
      );
    }
  });

  it("says what is stored when someone says they are ill, and what it does", () => {
    expect(HEALTH_CONSENT_COPY.stored).toContain(
      "If you say you’re ill, it stores whether it’s a cold or more, and the dates. That can change your plan, food targets, reminders and streak. Other people aren’t shown it."
    );
  });

  // The streak holds the days (restDays.ts), a day's food follows the layout
  // with them out (useEffectiveTargets) and no reminder comes for them.
  it("never says the details are used for the plan alone", () => {
    expect(Object.values(HEALTH_CONSENT_COPY).join(" ")).not.toMatch(
      /only (changes|for) your plan/
    );
  });

  it("asks everyone who agreed before illness was named again", () => {
    expect(hasCurrentHealthConsent({ at: stamped, version: 1 })).toBe(false);
  });

  it("names the same details when it says why on Not now", () => {
    for (const detail of [
      "weight",
      "height",
      "injuries",
      "steps",
      "food",
      "runs",
    ])
      expect(HEALTH_CONSENT_DECLINED_COPY.body).toContain(detail);
  });
});

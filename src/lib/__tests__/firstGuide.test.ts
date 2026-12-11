import { describe, it, expect } from "vitest";
import {
  FIRST_SET_BODY_BODYWEIGHT,
  FIRST_SET_BODY_BODYWEIGHT_NO_AUTO_REST,
  FIRST_SET_BODY_NO_AUTO_REST,
  FOOD_COMPOSER_BODY_FREE,
  firstSetBody,
  foodComposerBody,
  GUIDE_HINTS,
  guideAllowed,
  hintDue,
  hintSeenKey,
} from "../firstGuide";

describe("guideAllowed", () => {
  it("shows for people and stays away from automation", () => {
    expect(guideAllowed({ webdriver: false }, null)).toBe(true);
    expect(guideAllowed(undefined, null)).toBe(true);
    expect(guideAllowed({ webdriver: true }, null)).toBe(false);
  });

  it("shows under automation only when a capture spec turns it on", () => {
    expect(guideAllowed({ webdriver: true }, "on")).toBe(true);
    expect(guideAllowed({ webdriver: true }, "1")).toBe(false);
  });
});

describe("hintDue", () => {
  const due = { allowed: true, owed: true, closed: false };

  it("is due when the account is owed the hint", () => {
    expect(hintDue(due)).toBe(true);
  });

  it("isn't due once closed, where the guide can't show, or once seen", () => {
    expect(hintDue({ ...due, closed: true })).toBe(false);
    expect(hintDue({ ...due, allowed: false })).toBe(false);
    expect(hintDue({ ...due, owed: false })).toBe(false);
  });
});

describe("the guide's words", () => {
  const every = [
    ...Object.values(GUIDE_HINTS),
    { title: "", body: FIRST_SET_BODY_NO_AUTO_REST },
    { title: "", body: FOOD_COMPOSER_BODY_FREE },
  ];

  it("are in the house voice: no cheer, and the app never says I", () => {
    for (const { title, body } of every) {
      expect(`${title} ${body}`).not.toMatch(/!/);
      expect(`${title} ${body}`).not.toMatch(/\bI(’|')?(m|ll)?\b/);
    }
  });

  // Lift4: the starting weights are an estimate, and the first set is the
  // one place that says so, with or without the automatic rest timer.
  it("calls starting weights estimates and explains how to choose a safe load", () => {
    for (const body of [
      GUIDE_HINTS["first-set"].body,
      FIRST_SET_BODY_NO_AUTO_REST,
    ])
      expect(body).toContain(
        "Weights are estimates. Start light: use a weight you can control for every rep, with a few more left."
      );
  });

  it("keys each hint's seen flag by the hint", () => {
    expect(hintSeenKey("first-set")).toBe("tropos-guide-hint:first-set");
  });
});

describe("the first-set hint in a session with no weight to pick", () => {
  it("says nothing about weights", () => {
    for (const autoRest of [true, false]) {
      const body = firstSetBody({ autoRest, nothingToLoad: true });
      expect(body).toBe(
        autoRest
          ? FIRST_SET_BODY_BODYWEIGHT
          : FIRST_SET_BODY_BODYWEIGHT_NO_AUTO_REST
      );
      expect(body).not.toMatch(/weight/i);
    }
  });

  it("keeps the weights hint where a lift takes one", () => {
    expect(firstSetBody({ autoRest: true, nothingToLoad: false })).toBe(
      undefined
    );
    expect(firstSetBody({ autoRest: false, nothingToLoad: false })).toBe(
      FIRST_SET_BODY_NO_AUTO_REST
    );
  });
});

describe("foodComposerBody", () => {
  it("guides Free users to typing or barcode scanning and keeps Pro default copy", () => {
    expect(foodComposerBody(false)).toBe(FOOD_COMPOSER_BODY_FREE);
    expect(FOOD_COMPOSER_BODY_FREE).toContain("barcode");
    expect(foodComposerBody(true)).toBeUndefined();
  });
});

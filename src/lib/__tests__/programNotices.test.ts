import { describe, it, expect } from "vitest";
import {
  deloadDismissKey,
  levelSuggestionWaits,
  pickLiftAdvice,
} from "../programNotices";

const none = { deload: false, easier: false };

describe("pickLiftAdvice — one advice notice at a time", () => {
  it("shows nothing when nothing applies", () => {
    expect(pickLiftAdvice(none)).toBeNull();
  });

  it("puts the week's recommendation ahead of today's", () => {
    // "Go easier today" is offered on the same high-load signal that
    // recommends the deload, so together they said one thing twice.
    expect(pickLiftAdvice({ ...none, deload: true, easier: true })).toBe(
      "deload"
    );
  });

  it("offers today's lighter session when nothing week-level applies", () => {
    expect(pickLiftAdvice({ ...none, easier: true })).toBe("easier");
  });
});

describe("levelSuggestionWaits — moving up a level can wait", () => {
  const ordinary = {
    weekNotice: false,
    raceWeek: undefined,
    inRecovery: false,
  };

  it("gives way to the week's own notice", () => {
    expect(levelSuggestionWaits(ordinary)).toBe(false);
    expect(levelSuggestionWaits({ ...ordinary, weekNotice: true })).toBe(true);
  });

  it("gives way to a race from its taper to the end of its recovery", () => {
    for (const raceWeek of ["taper", "race", "after"] as const)
      expect(levelSuggestionWaits({ ...ordinary, raceWeek }), raceWeek).toBe(
        true
      );
    expect(levelSuggestionWaits({ ...ordinary, inRecovery: true })).toBe(true);
    for (const raceWeek of ["build", "back"] as const)
      expect(levelSuggestionWaits({ ...ordinary, raceWeek }), raceWeek).toBe(
        false
      );
  });
});

describe("the dismissal keys", () => {
  it("are one per week", () => {
    expect(deloadDismissKey("w3")).toBe("tropos-pgm-deload-dismissed:w3");
    expect(deloadDismissKey("w3")).not.toBe(deloadDismissKey("w4"));
  });
});

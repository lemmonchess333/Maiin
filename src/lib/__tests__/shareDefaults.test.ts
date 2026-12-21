/**
 * The saved sharing default: what the finish screen reads from the
 * account's answers, and what answering its one question saves. Where the
 * answer lives, end to end, is `shareDefaultsAccount.test.tsx`.
 */
import { describe, it, expect } from "vitest";
import {
  savedShareDefault,
  answerShareQuestion,
  finishShareStart,
  type ShareDefaults,
} from "../shareDefaults";

describe("savedShareDefault — the account's answer, as the finish screen reads it", function () {
  it("is the stored answer", function () {
    for (const answer of ["followers", "public", "never"] as const) {
      expect(savedShareDefault({ run: answer }, "run")).toBe(answer);
    }
  });

  it("is null (ask) when never answered, cleared, or unreadable", function () {
    expect(savedShareDefault(undefined, "run")).toBeNull();
    expect(savedShareDefault(null, "run")).toBeNull();
    expect(savedShareDefault({}, "run")).toBeNull();
    expect(savedShareDefault({ run: null }, "run")).toBeNull();
    expect(
      savedShareDefault({ run: "crews" } as unknown as ShareDefaults, "run")
    ).toBeNull();
    expect(
      savedShareDefault("public" as unknown as ShareDefaults, "run")
    ).toBeNull();
  });

  it("reads one type without the other", function () {
    const saved: ShareDefaults = { run: "never", workout: "public" };
    expect(savedShareDefault(saved, "run")).toBe("never");
    expect(savedShareDefault(saved, "workout")).toBe("public");
  });
});

describe("finishShareStart — what the finish screen does on save", function () {
  it("asks when no default is saved", function () {
    expect(finishShareStart(null, false)).toEqual({ kind: "ask" });
    expect(finishShareStart(null, true)).toEqual({ kind: "ask" });
  });

  it("posts with the saved audience, with no sheet", function () {
    expect(finishShareStart("followers", false)).toEqual({
      kind: "post",
      visibility: "followers",
    });
    expect(finishShareStart("public", false)).toEqual({
      kind: "post",
      visibility: "public",
    });
  });

  it("holds on 'never'", function () {
    expect(finishShareStart("never", false)).toEqual({
      kind: "hold",
      reason: "never",
    });
    expect(finishShareStart("never", true)).toEqual({
      kind: "hold",
      reason: "never",
    });
  });

  it("never posts for an account the rules will refuse (unverified email)", function () {
    for (const saved of ["followers", "public"] as const) {
      expect(finishShareStart(saved, true)).toEqual({
        kind: "hold",
        reason: "verify",
      });
    }
  });
});

describe("answerShareQuestion — the one question, asked once", function () {
  it("answers for runs and workouts together when neither has a default", function () {
    expect(answerShareQuestion(undefined, "workout", "followers")).toEqual({
      run: "followers",
      workout: "followers",
    });
  });

  it("never overwrites a default the user already chose for the other type", function () {
    expect(answerShareQuestion({ run: "never" }, "workout", "public")).toEqual({
      workout: "public",
    });
  });

  it("treats a cleared type ('Ask') as having no answer", function () {
    expect(
      answerShareQuestion({ run: null, workout: null }, "run", "never")
    ).toEqual({ run: "never", workout: "never" });
  });

  it("always answers the type it asked about", function () {
    expect(
      answerShareQuestion(
        { run: "followers", workout: "never" },
        "run",
        "public"
      )
    ).toEqual({ run: "public" });
  });

  it("'Don’t share' saves never, so the question is not asked again", function () {
    const answers = answerShareQuestion(undefined, "run", "never");
    expect(finishShareStart(savedShareDefault(answers, "run"), false)).toEqual({
      kind: "hold",
      reason: "never",
    });
    expect(
      finishShareStart(savedShareDefault(answers, "workout"), false)
    ).toEqual({ kind: "hold", reason: "never" });
  });
});

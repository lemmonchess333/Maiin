import { describe, expect, it } from "vitest";
import { minutesToLastSet } from "../liftLength";

const done = (minutes: number) => ({ completed: true, doneAtS: minutes * 60 });
const open = { completed: false };

describe("a workout's length to its last ticked set", () => {
  it("is that set's time, wherever the set stands in the session", () => {
    expect(
      minutesToLastSet(
        [
          [done(5), done(64)],
          [done(20), open],
        ],
        660
      )
    ).toBe(64);
  });

  it("is not offered under half an hour after it", () => {
    expect(minutesToLastSet([[done(40), open]], 69)).toBeNull();
    expect(minutesToLastSet([[done(40), open]], 70)).toBe(40);
  });

  it("leaves out a set ticked and unticked again", () => {
    expect(
      minutesToLastSet([[done(40), { ...done(650), completed: false }]], 660)
    ).toBe(40);
  });

  it("has no answer when no set says when it was done", () => {
    expect(minutesToLastSet([], 660)).toBeNull();
    expect(minutesToLastSet([[open]], 660)).toBeNull();
    expect(minutesToLastSet([[{ completed: true }]], 660)).toBeNull();
  });
});

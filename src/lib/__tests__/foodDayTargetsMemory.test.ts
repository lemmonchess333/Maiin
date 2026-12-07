// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  foodDayTargetRowsExpected,
  keepFoodDayTargetRows,
} from "../foodDayTargetsMemory";

afterEach(() => localStorage.clear());

describe("the Food page's target rows, held or not", () => {
  it("expects the rows on a first visit, with nothing kept", () => {
    expect(foodDayTargetRowsExpected("alice", "1M")).toBe(true);
  });

  it("stops holding their places once a read found no day to judge", () => {
    keepFoodDayTargetRows("alice", "1M", false);
    expect(foodDayTargetRowsExpected("alice", "1M")).toBe(false);
  });

  it("holds them again once a read finds days to judge", () => {
    keepFoodDayTargetRows("alice", "1M", false);
    keepFoodDayTargetRows("alice", "1M", true);
    expect(foodDayTargetRowsExpected("alice", "1M")).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it("is one range's: a week with none says nothing of the month", () => {
    keepFoodDayTargetRows("alice", "1W", false);
    expect(foodDayTargetRowsExpected("alice", "1M")).toBe(true);
  });

  it("is one account's: the next to sign in on the phone starts with the rows expected", () => {
    keepFoodDayTargetRows("alice", "1M", false);
    expect(foodDayTargetRowsExpected("bob", "1M")).toBe(true);
  });

  it("expects the rows with no account to read for", () => {
    expect(foodDayTargetRowsExpected(null, "1M")).toBe(true);
  });
});

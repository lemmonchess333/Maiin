// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { keepTrainCard, rememberedTrainCard } from "../trainCardMemory";
import type { UserProfile } from "../auth";

const FRIDAY = 5;
const SATURDAY = 6;

type Day = NonNullable<UserProfile["weekSchedule"]>[number]["type"];
const week = (...types: Day[]) => types.map((type, day) => ({ day, type }));
const RUNS = week("run", "rest", "run", "rest", "run", "rest", "rest");
const BOTH = week("run", "lift", "run", "lift", "both", "rest", "rest");

beforeEach(() => localStorage.clear());

describe("the card Train opened on", () => {
  it("is the one it had last time on this weekday", () => {
    const profile = { uid: "u1", weekSchedule: BOTH };
    keepTrainCard("u1", FRIDAY, "tall");
    expect(rememberedTrainCard(profile, FRIDAY)).toBe("tall");
    keepTrainCard("u1", FRIDAY, "short");
    expect(rememberedTrainCard(profile, FRIDAY)).toBe("short");
  });

  it("goes by the profile on a weekday it has not seen: tall for a week with no lift", () => {
    keepTrainCard("u1", FRIDAY, "tall");
    expect(
      rememberedTrainCard({ uid: "u1", weekSchedule: BOTH }, SATURDAY)
    ).toBe("short");
    expect(
      rememberedTrainCard({ uid: "u1", weekSchedule: RUNS }, SATURDAY)
    ).toBe("tall");
    expect(rememberedTrainCard({ uid: "u1" }, SATURDAY)).toBe("short");
    expect(rememberedTrainCard(null, SATURDAY)).toBe("short");
  });

  it("is each account's own", () => {
    keepTrainCard("u1", FRIDAY, "tall");
    expect(rememberedTrainCard({ uid: "u2" }, FRIDAY)).toBe("short");
  });
});

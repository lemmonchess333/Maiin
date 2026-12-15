import { describe, expect, it } from "vitest";
import type { FoodWeekDay } from "@/lib/foodWeek";
import { FOOD_DAY_KCAL } from "@/lib/foodDay";
import { computeWeeklyCalorieBank } from "../weeklyCalorieBank";

function day(overrides: Partial<FoodWeekDay> = {}): FoodWeekDay {
  return {
    key: "2026-12-07",
    isToday: false,
    isSelected: false,
    isFuture: false,
    isSelectable: true,
    eaten: 0,
    target: 2200,
    progress: 0,
    over: 0,
    beforeJoined: false,
    ...overrides,
  };
}

describe("computeWeeklyCalorieBank", () => {
  it("returns null when fewer than two days have logged calories", () => {
    expect(computeWeeklyCalorieBank([])).toBeNull();
    expect(
      computeWeeklyCalorieBank([
        day({ key: "2026-12-07", eaten: 2100 }),
        day({ key: "2026-12-08", eaten: 0 }),
        day({ key: "2026-12-09", isFuture: true, target: null }),
      ])
    ).toBeNull();
  });

  it("ignores unlogged gap days, future days, and pre-join days instead of counting them as deficits", () => {
    const bank = computeWeeklyCalorieBank([
      day({ key: "2026-12-07", beforeJoined: true, eaten: 0, target: null }),
      day({ key: "2026-12-08", eaten: 2050, target: 2200 }),
      day({ key: "2026-12-09", eaten: 0, target: 2200 }), // unlogged gap
      day({ key: "2026-12-10", eaten: 2390, target: 2200 }),
      day({ key: "2026-12-11", isFuture: true, eaten: 0, target: null }),
    ]);

    expect(bank).toEqual({
      loggedDays: 2,
      eatenTotal: 4440,
      targetTotal: 4400,
      delta: 40,
      dailyAvgDelta: 20,
      status: "on-track",
      fillRatio: 1,
      remainingDaysInWeek: 1,
      suggestedRemainingDailyKcal: null,
    });
  });

  it("excludes partial coffee-only days below the canonical food-day floor instead of faking a deficit", () => {
    const partial = FOOD_DAY_KCAL - 1;
    expect(
      computeWeeklyCalorieBank([
        day({ key: "2026-12-07", eaten: 2200, target: 2200 }),
        day({ key: "2026-12-08", eaten: partial, target: 2200 }),
      ])
    ).toBeNull();

    const bank = computeWeeklyCalorieBank([
      day({ key: "2026-12-07", eaten: 2200, target: 2200 }),
      day({ key: "2026-12-08", eaten: 250, target: 2200 }), // coffee only
      day({ key: "2026-12-09", eaten: 2220, target: 2200 }),
    ]);

    expect(bank).toEqual({
      loggedDays: 2,
      eatenTotal: 4420,
      targetTotal: 4400,
      delta: 20,
      dailyAvgDelta: 10,
      status: "on-track",
      fillRatio: 1,
      remainingDaysInWeek: 0,
      suggestedRemainingDailyKcal: null,
    });
  });

  it("excludes today in progress and days marked incomplete from weekly variance", () => {
    const bank = computeWeeklyCalorieBank(
      [
        day({ key: "2026-12-07", eaten: 2000, target: 2200 }),
        day({ key: "2026-12-08", eaten: 1100, target: 2200 }), // marked incomplete
        day({ key: "2026-12-09", eaten: 2100, target: 2200 }),
        day({ key: "2026-12-10", isToday: true, eaten: 900, target: 2200 }),
        day({ key: "2026-12-11", isFuture: true, eaten: 0, target: null }),
      ],
      ["2026-12-08"]
    );

    expect(bank).not.toBeNull();
    expect(bank?.loggedDays).toBe(2);
    expect(bank?.eatenTotal).toBe(4100);
    expect(bank?.targetTotal).toBe(4400);
    expect(bank?.delta).toBe(-300);
    expect(bank?.remainingDaysInWeek).toBe(2);
    expect(bank?.suggestedRemainingDailyKcal).toBe(2350);
  });

  it("reports under target when cumulative variance is below the tolerance band", () => {
    const bank = computeWeeklyCalorieBank([
      day({ key: "2026-12-07", eaten: 2000, target: 2200 }),
      day({ key: "2026-12-08", eaten: 2050, target: 2200 }),
      day({ key: "2026-12-09", eaten: 2210, target: 2200 }),
    ]);

    expect(bank).not.toBeNull();
    expect(bank?.loggedDays).toBe(3);
    expect(bank?.eatenTotal).toBe(6260);
    expect(bank?.targetTotal).toBe(6600);
    expect(bank?.delta).toBe(-340);
    expect(bank?.dailyAvgDelta).toBe(-113);
    expect(bank?.status).toBe("under");
    expect(bank?.fillRatio).toBeCloseTo(6260 / 6600, 4);
  });

  it("reports over target when cumulative variance exceeds +50 kcal/day", () => {
    const bank = computeWeeklyCalorieBank([
      day({ key: "2026-12-07", eaten: 2400, target: 2200 }),
      day({ key: "2026-12-08", eaten: 2350, target: 2200 }),
      day({ key: "2026-12-09", eaten: 2300, target: 2200 }),
    ]);

    expect(bank).not.toBeNull();
    expect(bank?.delta).toBe(450);
    expect(bank?.dailyAvgDelta).toBe(150);
    expect(bank?.status).toBe("over");
    expect(bank?.fillRatio).toBe(1);
  });

  it("uses each day's own historical target snapshot when targets changed mid-week", () => {
    const bank = computeWeeklyCalorieBank([
      day({ key: "2026-12-07", eaten: 2100, target: 2100 }),
      day({ key: "2026-12-08", eaten: 2500, target: 2500 }),
    ]);

    expect(bank?.targetTotal).toBe(4600);
    expect(bank?.delta).toBe(0);
    expect(bank?.status).toBe("on-track");
  });

  it("caps daily rollover adjustment to +-300 kcal around baseDailyTarget", () => {
    // 1000 kcal over across Mon-Tue with 1 remaining day: without the cap, Wed
    // would crash from 2200 to 1200 kcal. With the cap, it clamps to 1900 kcal.
    const overBank = computeWeeklyCalorieBank([
      day({ key: "2026-12-07", eaten: 2700, target: 2200 }),
      day({ key: "2026-12-08", eaten: 2700, target: 2200 }),
      day({ key: "2026-12-09", isToday: true, eaten: 0, target: 2200 }),
    ]);
    expect(overBank?.suggestedRemainingDailyKcal).toBe(1900);

    // 1000 kcal under across Mon-Tue with 1 remaining day: caps surplus at +300 kcal.
    const underBank = computeWeeklyCalorieBank([
      day({ key: "2026-12-07", eaten: 1700, target: 2200 }),
      day({ key: "2026-12-08", eaten: 1700, target: 2200 }),
      day({ key: "2026-12-09", isToday: true, eaten: 0, target: 2200 }),
    ]);
    expect(underBank?.suggestedRemainingDailyKcal).toBe(2500);
  });
});

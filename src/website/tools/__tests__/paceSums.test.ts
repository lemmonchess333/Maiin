/** The pace calculator gives the app's own paces and splits. */
import { describe, expect, it } from "vitest";
import { RACE_DISTANCE_PRESETS } from "@/lib/raceStrategy";
import { formatClock } from "@/utils/formatters";
import { PACES } from "@/website/data/paces";
import { RACE_DAY } from "@/website/data/raceDay";
import {
  PACE_ADDRESS,
  RACES,
  paceAnswer,
  steppedTime,
  type PaceAnswer,
} from "@/website/tools/pace";
import { splitsFor } from "@/website/tools/splits";

const answer = (...args: Parameters<typeof paceAnswer>): PaceAnswer => {
  const got = paceAnswer(...args);
  if ("error" in got) throw new Error(got.error);
  return got;
};

describe("the pace calculator", () => {
  it("answers a 5K in 25:00", () => {
    const got = answer("5k", "25:00");
    expect(got.easy.map(formatClock)).toEqual(["6:11", "6:57"]);
    expect(got.tempo.map(formatClock)).toEqual(["5:16", "5:22"]);
    expect(got.interval.map(formatClock)).toEqual(["4:45", "4:53"]);
    expect(formatClock(got.times["10k"])).toBe("52:07");
    expect(formatClock(got.times.half)).toBe("1:55:00");
    expect(formatClock(got.times.marathon)).toBe("3:59:47");
    expect(formatClock(got.marathonSlowS ?? 0)).toBe("4:11:46");
  });

  it("agrees with every pace the Running page prints", () => {
    for (const row of PACES) {
      const got = answer("10k", formatClock(row.tenKS));
      // The app keeps a typed race's fitness to one decimal; the printed
      // rows are worked out before that rounding, so an edge can differ by
      // a second a kilometre.
      for (const run of ["easy", "marathon", "tempo", "interval"] as const)
        for (const edge of [0, 1] as const)
          expect(
            Math.abs(got[run][edge] - row[run][edge]),
            `${run} at ${String(row.tenKS)} s`
          ).toBeLessThanOrEqual(1);
      expect(got.times).toMatchObject({
        "5k": row.predicted["5k"],
        half: row.predicted.half,
        marathon: row.predicted.marathon,
      });
    }
  });

  it("has the app's races, with their limits", () => {
    expect(RACES.map(({ value, ...race }) => ({ id: value, ...race }))).toEqual(
      RACE_DISTANCE_PRESETS
    );
  });

  it("splits a race as the race day on the site does", () => {
    const day = RACE_DAY["10k"];
    const plan = splitsFor("10k", day.targetS, "negative", "km");
    expect(plan?.firstHalfS).toBe(day.firstHalfS);
    expect(plan?.splits.map((s) => s.cumulativeS)).toEqual(
      day.splits.map((s) => s.atS)
    );
    expect(splitsFor("10k", 60, "even", "km")).toBeNull();
  });

  it("steps a time to the next round one, inside the race's limits", () => {
    expect(steppedTime("10k", "55:00", 1)).toBe("55:30");
    expect(steppedTime("10k", "55:07", -1)).toBe("55:00");
    expect(steppedTime("marathon", "4:00:00", -1)).toBe("3:59:00");
    expect(steppedTime("5k", "13:00", -1)).toBe("13:00");
    expect(steppedTime("5k", "soon", 1)).toBe("25:00");
  });

  it("says no to a time that is not one, or not that race's", () => {
    expect(paceAnswer("5k", "25")).toEqual({ error: "format" });
    expect(paceAnswer("marathon", "25:00")).toEqual({ error: "implausible" });
  });

  it("keeps what was typed in its address", () => {
    const { example, read, write } = PACE_ADDRESS;
    expect(write(example)).toBe("10k=55:00");
    const other = {
      race: "half",
      time: "1:45:00",
      unit: "mi",
      next: "marathon",
      pacing: "negative",
      goal: "3:45:00",
    } as const;
    expect(read(new URLSearchParams(write(other)))).toEqual(other);
    expect(read(new URLSearchParams("next=moon&per=mile"))).toEqual(example);
    for (const { value } of RACES)
      expect(read(new URLSearchParams(`${value}=1:00:00`)).race).toBe(value);
  });
});

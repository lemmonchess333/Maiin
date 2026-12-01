/**
 * The lifter's kit, client and server (engine audit, 30 November 2026, S6
 * to S8): functions/lib/loadKit.js against src/features/program/loadSteps.ts.
 * The server moves a load to new reps for a training block and for a lift
 * added or replaced on Train (`represcribe.js`), and the weight it writes
 * is the one Train shows, so its kit has to be the app's: the same
 * equipment for each lift, the same rack, bells, plates and stack in kg and
 * lb, the same bar, and the same lighter weight.
 */
import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { EXERCISES } from "@/lib/exercises";
import { barWeight, lighterOnTheKit, loadGridFor } from "../loadSteps";

const require = createRequire(import.meta.url);
const cf = require("../../../../functions/lib/loadKit") as {
  LOADED_EQUIPMENT_BY_ID: Record<string, string>;
  barWeight: (unit: string) => number;
  lighterOnTheKit: (
    exerciseId: string | undefined,
    from: number,
    to: number,
    unit?: string,
    smallPlates?: boolean
  ) => number;
  loadGridFor: (
    exerciseId: string | undefined,
    smallPlates: boolean,
    unit?: string
  ) => {
    above(w: number): number;
    below(w: number): number;
    nearest(w: number): number;
  };
};

const LOADED = [
  "Barbell",
  "Dumbbells",
  "Kettlebell",
  "Machine",
  "Cable Machine",
];
/** Every catalogue lift, and one the catalogue doesn't hold. */
const IDS = [...EXERCISES.map((e) => e.id), undefined, "not-a-lift"];
const UNITS = ["kg", "lbs"] as const;
/** Weights from nothing to past every rack's top, off and on the steps. */
const WEIGHTS = Array.from({ length: 420 }, (_, i) => i * 0.37);

describe("the lifter's kit, server and app", () => {
  it("names the catalogue's equipment for every loaded lift", () => {
    const canonical: Record<string, string> = {};
    for (const e of EXERCISES)
      if (LOADED.includes(e.equipment)) canonical[e.id] = e.equipment;
    expect(cf.LOADED_EQUIPMENT_BY_ID).toEqual(canonical);
  });

  it("has the same bar", () => {
    for (const unit of UNITS) expect(cf.barWeight(unit)).toBe(barWeight(unit));
  });

  it("gives every lift the same grid", () => {
    const differ: string[] = [];
    for (const id of IDS)
      for (const unit of UNITS)
        for (const smallPlates of [false, true]) {
          const app = loadGridFor(id, smallPlates, unit);
          const server = cf.loadGridFor(id, smallPlates, unit);
          for (const w of WEIGHTS)
            for (const side of ["above", "below", "nearest"] as const)
              if (app[side](w) !== server[side](w))
                differ.push(`${String(id)} ${unit} ${side}(${w})`);
        }
    expect(differ).toEqual([]);
  });

  it("puts a lighter weight in the same place", () => {
    const differ: string[] = [];
    for (const id of IDS)
      for (const unit of UNITS)
        for (const smallPlates of [false, true])
          for (const from of WEIGHTS.filter((_, i) => i % 7 === 0))
            for (const share of [0.6, 0.85, 0.95]) {
              const app = lighterOnTheKit(
                id,
                from,
                from * share,
                unit,
                smallPlates
              );
              const server = cf.lighterOnTheKit(
                id,
                from,
                from * share,
                unit,
                smallPlates
              );
              if (app !== server)
                differ.push(`${String(id)} ${unit} ${from}→${from * share}`);
            }
    expect(differ).toEqual([]);
  });
});

/**
 * Lift18: kettlebells keep their kg sizes, and an lb lifter reads a bell in
 * whole lb, as they are labelled where lb is the unit. A bell typed as it
 * reads stays the bell. Every other load reads to a tenth off the lb kit.
 */
import { describe, it, expect } from "vitest";
import {
  formatKitLoad,
  formatTargetLoad,
  kitLoadIn,
  kitLoadToKg,
  targetLoadIn,
  targetLoadKg,
} from "../loadSteps";
import { lbToKg } from "@/lib/weightUnits";

const BELL = "kettlebell-swing";
const BAR = "bench-press";
const DB = "db-curl";

describe("a kettlebell in lb", () => {
  it("reads in whole lb", () => {
    expect(kitLoadIn(16, "lbs", BELL)).toBe(35);
    expect(kitLoadIn(24, "lbs", BELL)).toBe(53);
    expect(formatKitLoad(32, "lbs", BELL)).toBe("71 lb");
  });

  it("typed as it reads, is the bell, not the lb it converts to", () => {
    expect(kitLoadToKg(35, "lbs", BELL)).toBe(16);
    expect(kitLoadToKg(53, "lbs", BELL)).toBe(24);
  });

  it("a number that names no bell is the exact kg it converts to", () => {
    expect(kitLoadToKg(25, "lbs", BELL)).toBeCloseTo(lbToKg(25), 6);
  });

  it("is the kg bell in kg", () => {
    expect(kitLoadIn(16, "kg", BELL)).toBe(16);
    expect(kitLoadToKg(16, "kg", BELL)).toBe(16);
  });
});

describe("everything else", () => {
  it("reads to a tenth off the lb kit, and converts exactly", () => {
    expect(kitLoadIn(16, "lbs", BAR)).toBe(35.3);
    expect(kitLoadIn(60, "lbs", undefined)).toBe(132.3);
    expect(kitLoadToKg(35, "lbs", BAR)).toBeCloseTo(lbToKg(35), 6);
  });
});

describe("prescribed target loads in lb snap to loadable kit steps", () => {
  it("rounds barbell targets to 5 lb steps, or 2.5 lb with small plates", () => {
    // 80 kg = 176.37 lb → 175 lb standard, 177.5 lb with small plates.
    expect(targetLoadIn(80, "lbs", BAR)).toBe(175);
    expect(formatTargetLoad(80, "lbs", BAR)).toBe("175 lb");
    expect(targetLoadIn(80, "lbs", BAR, true)).toBe(177.5);
    expect(targetLoadKg(80, "lbs", BAR)).toBeCloseTo(lbToKg(175), 6);
  });

  it("snaps dumbbell targets to the lb dumbbell rack", () => {
    // 10 kg = 22.05 lb → 20 lb; 12.5 kg = 27.56 lb → 30 lb.
    expect(targetLoadIn(10, "lbs", DB)).toBe(20);
    expect(targetLoadIn(12.5, "lbs", DB)).toBe(30);
  });

  it("keeps kettlebell targets in whole lb of the kg bell and leaves kg untouched", () => {
    expect(targetLoadIn(16, "lbs", BELL)).toBe(35);
    expect(targetLoadKg(16, "lbs", BELL)).toBe(16);
    expect(targetLoadIn(80, "kg", BAR)).toBe(80);
    expect(targetLoadKg(80, "kg", BAR)).toBe(80);
  });

  it("never snaps a tiny positive loaded target down to zero", () => {
    expect(targetLoadIn(0.5, "lbs", DB)).toBe(3);
  });
});

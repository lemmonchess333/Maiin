/**
 * How a plate is drawn: the colour a competition plate of its weight is
 * painted, so the drawing matches the rack, and its size on the bar (owner,
 * 26 December 2026, DESIGN_DECISIONS §14bd). The paints are in
 * `components.css` (`data-plate-paint`): they are the gym's colours and not
 * the app's, so they are the same in both themes, bar the white and the grey
 * ones, which have to stand off the card.
 */
import type { LiftUnit } from "./liftLoad";

export type PlatePaint = "red" | "blue" | "yellow" | "green" | "white" | "grey";

export interface PlateLook {
  paint: PlatePaint;
  /** Its height and its thickness, in the drawing's own units. */
  height: number;
  width: number;
}

const KG: Record<string, PlateLook> = {
  "25": { paint: "red", height: 136, width: 36 },
  "20": { paint: "blue", height: 136, width: 32 },
  "15": { paint: "yellow", height: 112, width: 28 },
  "10": { paint: "green", height: 92, width: 24 },
  "5": { paint: "white", height: 74, width: 21 },
  "2.5": { paint: "grey", height: 56, width: 13 },
  "1.25": { paint: "grey", height: 44, width: 10 },
};
const LB: Record<string, PlateLook> = {
  "45": { paint: "blue", height: 136, width: 34 },
  "35": { paint: "yellow", height: 120, width: 30 },
  "25": { paint: "green", height: 104, width: 26 },
  "10": { paint: "white", height: 80, width: 22 },
  "5": { paint: "grey", height: 62, width: 14 },
  "2.5": { paint: "grey", height: 48, width: 11 },
};
/** The small ones a home rack adds: 0.625 kg, 1.25 lb. */
const SMALLEST: PlateLook = { paint: "grey", height: 36, width: 8 };

export function plateLook(plate: number, unit: LiftUnit): PlateLook {
  return (unit === "lbs" ? LB : KG)[String(plate)] ?? SMALLEST;
}

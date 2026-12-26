import type { PlanKey } from "@/website/data/types";

/** How far each race is, in kilometres, for a line drawn to scale. */
export const RACE_KM: Readonly<Record<PlanKey, number>> = {
  "5k": 5,
  "10k": 10,
  half: 21.0975,
  marathon: 42.195,
};

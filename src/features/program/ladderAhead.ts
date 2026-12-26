/**
 * What is ahead on the run and walk ladder after a bone injury (D2): the
 * stage, and what the next ones wait on. The plan's own weeks stand still
 * under it, so "The weeks ahead" named long runs and intervals for someone
 * running a few minutes at a time, as if the ladder were over by Monday.
 */
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { RunPause } from "@/lib/runPause";
import { clampStarterStage, STARTER_STAGES } from "./starterPlan";

export interface LadderAhead {
  /** "Stage 3 of 9". */
  stage: string;
  body: string;
  /** Said where a stage a week from here ends after the race. */
  pastRace: string | null;
}

/** Null for any pause but the ladder. */
export function ladderAhead(
  pause: RunPause | null | undefined,
  raceDate: string | null | undefined,
  /** Local "YYYY-MM-DD". */
  today: string
): LadderAhead | null {
  if (pause?.kind !== "ladder") return null;
  const stage = clampStarterStage(pause.stage ?? 1);
  const left = STARTER_STAGES - stage + 1;
  const planBack = localDateString(
    addLocalDays(parseLocalDate(localWeekKey(parseLocalDate(today))), left * 7)
  );
  return {
    stage: `Stage ${stage} of ${STARTER_STAGES}`,
    body:
      stage >= STARTER_STAGES
        ? "This is the last stage. Your plan comes back after it, starting easy."
        : "Two runs done in full on different days move you on a stage, a week at a time at the quickest. Your plan’s own runs come back after the last one.",
    pastRace:
      raceDate && raceDate >= today && raceDate < planBack
        ? "The stages run past your race. Moving it gives you time to build back up."
        : null,
  };
}

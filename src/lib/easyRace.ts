/**
 * "Run it easy" (D3): someone back from a break with no build week left says
 * they will run their race as an easy run. Kept on the programme as the
 * race's date (`ProgramState.easyRaceOn`), so moving the race or setting
 * another one ends it by itself. Train then shows the race day without a
 * goal time or splits.
 */
import type { ProgramState } from "@/features/program/programTypes";

/** Said once it is saved. */
export const EASY_RACE_SAVED = "Race day is now an easy run.";

export const EASY_RACE_UNDONE = "Your race-day plan is back.";

/** Whether the race on `raceDate` is to be run easy. */
export function easyRaceChosen(
  programState: Pick<ProgramState, "easyRaceOn"> | null | undefined,
  raceDate: string | null | undefined
): boolean {
  return !!raceDate && programState?.easyRaceOn === raceDate;
}

import { repairRunPrescriptions } from "./runPrescriptionRepair";
import type { UserProfile } from "@/lib/auth";
import { localDateString, localWeekKey } from "@/lib/dateHelpers";
import { normalizeProgramState, type ProgramState } from "./programTypes";
import {
  backfillWeekScheduleIfMissing,
  migrateProgramState,
} from "./migrations";
import { sameStoredValue } from "./stateTransition";
import { withLegsBeforeRace } from "./beforeRace";
import {
  raceWeekNeedsBuilding,
  starterWeekNeedsBuilding,
  weekRolloverAnchor,
} from "./programMaintenance";

/** Read/shape repair only. Generation and editing stay in the deferred
 *  engine; `needsMaintenance` asks the engine's own questions
 *  (programMaintenance.ts) to say when Home has to load it, and
 *  `sessionPending` whether what it will do can change today's session. A
 *  plan that only wants its shape stored is drawn as it is: setup and a
 *  rebuild save one without `skipped` on its days, and Home held a blank
 *  card on a new account's first visit while the engine wrote it. */
export function homeProgramSnapshot(
  raw: ProgramState | null,
  profile: UserProfile,
  today = localDateString()
) {
  if (!raw)
    return { programState: null, needsMaintenance: true, sessionPending: true };
  const week = localWeekKey(new Date(`${today}T12:00:00`));
  const programState = migrateProgramState(
    normalizeProgramState(raw, { primaryGoal: profile.primaryGoal }),
    week
  );
  const repaired = repairRunPrescriptions(programState, profile, today);
  const anchor = weekRolloverAnchor(repaired, profile)?.weekKey;
  const sessionPending =
    !!backfillWeekScheduleIfMissing(profile) ||
    !!(anchor && anchor < week) ||
    raceWeekNeedsBuilding(programState, profile, today) ||
    starterWeekNeedsBuilding(programState, profile);
  return {
    // Drawn here and not waited for: nothing Home does needs it stored.
    programState: withLegsBeforeRace(repaired, profile.weekSchedule, today),
    needsMaintenance:
      sessionPending ||
      repaired !== programState ||
      // A race left as not run: a run of it saved late lays its week again
      // (`weekAsRaceSaid`), and only the engine reads the runs.
      !!programState.raceUnrun ||
      !sameStoredValue(raw, programState),
    sessionPending,
  };
}

import { useSyncExternalStore } from "react";
import type { UserProfile } from "@/lib/auth";
import { queuedWritesVersion, subscribeQueuedWrites } from "@/lib/offlineQueue";
import { liftBesideCarried, liftBesideCarriedLine } from "./carriedLifts";
import { liftSessionVersion, subscribeLiftSession } from "./openLiftSession";
import type { ProgramState } from "./programTypes";
import { liftUnderWay } from "./sessionsOnPhone";

/**
 * What the offer to do Sunday's long run on Monday says of that day's lift
 * (`liftBesideCarried`), and says again as a lift is opened, finished or
 * saved on this phone: the plan's order stays while one is.
 */
export function useMondayLiftLine(
  programState: ProgramState | null | undefined,
  profile: UserProfile | null | undefined,
  todayKey: string
): string | null {
  useSyncExternalStore(
    subscribeQueuedWrites,
    queuedWritesVersion,
    queuedWritesVersion
  );
  useSyncExternalStore(
    subscribeLiftSession,
    liftSessionVersion,
    liftSessionVersion
  );
  return liftBesideCarriedLine(
    liftBesideCarried(
      programState,
      todayKey,
      profile?.weekSchedule,
      !!programState && liftUnderWay(profile?.uid, programState)
    )
  );
}

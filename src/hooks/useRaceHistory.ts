import { useEffect, useState } from "react";
import { readRaceRuns } from "@/lib/savedRuns";
import {
  raceHistory,
  type RaceGhostRun,
  type RaceHistory,
} from "@/lib/raceGhost";
import { isPaceEligible } from "@/lib/runStatsEligibility";

/**
 * A completed catalogue goal-race run's history against the runner's own
 * earlier editions of the same race (`raceEventSpaceId`, Run32 step 3).
 *
 * Reads only the runner's runs with that `raceEventSpaceId` (`readRaceRuns`,
 * single-field equality) and lazily resolves the official race name from the
 * space catalogue so `RunDetail` never pulls `spaceDefs` eagerly.
 *
 * Returns null while loading, on error, when offline/cached (count could be
 * short), or when this run has no earlier edition of the same race.
 */
export function useRaceHistory(
  uid: string | null | undefined,
  run: RaceGhostRun | null
): RaceHistory | null {
  const wanted =
    uid && run && run.raceEventSpaceId && isPaceEligible(run) ? run : null;
  const eventSpaceId = wanted?.raceEventSpaceId ?? null;

  const [settled, setSettled] = useState<{
    uid: string;
    runId: string;
    eventSpaceId: string;
    history: RaceHistory | null;
  } | null>(null);

  useEffect(() => {
    if (!uid || !wanted || !eventSpaceId) return;
    let cancelled = false;
    void Promise.all([
      readRaceRuns(uid, eventSpaceId),
      import("@/features/spaces/spaceDefs")
        .then((m) => m.spaceDef(eventSpaceId)?.name ?? "")
        .catch(() => ""),
    ]).then(([{ runs, known }, raceName]) => {
      if (cancelled) return;
      setSettled((prev) =>
        !known &&
        prev?.uid === uid &&
        prev.runId === wanted.id &&
        prev.eventSpaceId === eventSpaceId
          ? prev
          : {
              uid,
              runId: wanted.id,
              eventSpaceId,
              history: known ? raceHistory(wanted, runs, raceName) : null,
            }
      );
    });
    return () => {
      cancelled = true;
    };
  }, [uid, wanted, eventSpaceId]);

  return settled &&
    wanted &&
    eventSpaceId &&
    settled.uid === uid &&
    settled.runId === wanted.id &&
    settled.eventSpaceId === eventSpaceId
    ? settled.history
    : null;
}

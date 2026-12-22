import { useEffect, useState } from "react";
import { readRunTraces } from "@/lib/savedRuns";
import {
  isRouteRun,
  routeDistanceBand,
  routeHistory,
  type RouteHistory,
  type RouteRun,
} from "@/lib/runGhost";

/**
 * A saved run's place on its route (Run32): how many times the route has
 * been run, and the best and last runs before this one, which its Replay
 * and 3D flyover race as the ghost (`runGhost.ts`).
 *
 * Read once per run opened, and only for a run that can be raced
 * (`isRouteRun`): the runner's own runs within a tenth of its distance
 * (`readRunTraces`), each with its kept trace, so an account with hundreds
 * of runs reads the few of about the same length rather than all of them.
 * The route itself is matched on the phone.
 *
 * Null while the read is out, when it fails, when it may be incomplete
 * (offline, or answered from this phone's cache, as the run placings
 * treat it: a count of the times run would be short), and for a run with
 * no earlier run on its route. `run` should keep its identity between
 * renders (the page's Replay re-renders twenty times a second): a new one
 * reads again, and the same run read anew (renamed, or cropped) keeps what
 * was found for it until the new read answers, so the line under the stats
 * does not go and come back.
 */
export function useRouteHistory(
  uid: string | null | undefined,
  run: RouteRun | null
): RouteHistory | null {
  const wanted = uid && run && isRouteRun(run) ? run : null;
  const [settled, setSettled] = useState<{
    uid: string;
    runId: string;
    history: RouteHistory | null;
  } | null>(null);

  useEffect(() => {
    if (!uid || !wanted) return;
    let cancelled = false;
    void readRunTraces(uid, routeDistanceBand(wanted.distance)).then(
      ({ runs, known }) => {
        if (cancelled) return;
        setSettled((prev) =>
          // A read that may be short says nothing new of a run already
          // placed on its route.
          !known && prev?.uid === uid && prev.runId === wanted.id
            ? prev
            : {
                uid,
                runId: wanted.id,
                history: known ? routeHistory(wanted, runs) : null,
              }
        );
      }
    );
    return () => {
      cancelled = true;
    };
  }, [uid, wanted]);

  return settled && wanted && settled.uid === uid && settled.runId === wanted.id
    ? settled.history
    : null;
}

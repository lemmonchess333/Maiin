import { useEffect, useState } from "react";
import type { GPSPoint } from "@/lib/gps";
import { readRecentRunTraces } from "@/lib/savedRuns";

/** The newest of a few: a treadmill run or two keep no trace. */
const LOOK_BACK = 4;

/**
 * The trace of this account's last run outside: where a map stands before
 * the phone knows where it is (Finding GPS), and what a private zone would
 * take out (Location privacy). Null until read, and for an account with
 * none. Read once, and only while it is wanted; offline it comes from what
 * the phone already holds.
 */
export function useLastRunTrace(
  uid: string | null | undefined,
  wanted: boolean
): GPSPoint[] | null {
  const [read, setRead] = useState<{
    uid: string;
    points: GPSPoint[] | null;
  } | null>(null);
  const mine = read && read.uid === uid ? read : null;
  const due = wanted && !!uid && !mine;
  useEffect(() => {
    if (!due || !uid) return;
    let current = true;
    // A read that failed comes back as no runs, and the map waits.
    void readRecentRunTraces(uid, LOOK_BACK).then(({ runs }) => {
      if (!current) return;
      // One saved on this phone and not yet synced is laid on at the end.
      const [last] = runs
        .map((run) => run.points)
        .filter((points) => points.length > 1)
        .sort((a, b) => b[0].timestamp - a[0].timestamp);
      setRead({ uid, points: last ?? null });
    });
    return () => {
      current = false;
    };
  }, [due, uid]);
  return mine?.points ?? null;
}

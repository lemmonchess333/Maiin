import { useEffect, useMemo, useState } from "react";
import { readDailyStepTotals } from "@/lib/healthKit";
import { lastFullStepWeek } from "@/lib/stepActivity";
import type { DailyValue } from "@/lib/bodySignals";
import { useSteps } from "./useSteps";

/** Both activity offers compare the same complete local week. Only an
 *  existing connection is read. No step count is sent or persisted. */
export function useActivityWeek(uid: string | null, today: string) {
  const steps = useSteps(!!uid);
  const week = useMemo(() => lastFullStepWeek(today), [today]);
  const connected =
    !!uid &&
    !steps.pending &&
    (steps.status === "connected" || steps.status === "ambiguous");
  const [read, setRead] = useState<{
    uid: string;
    weekKey: string;
    days: DailyValue[] | null;
  } | null>(null);
  useEffect(() => {
    if (!uid || !connected) return;
    let alive = true;
    void readDailyStepTotals(week.start, week.end).then((days) => {
      if (alive) setRead({ uid, weekKey: week.weekKey, days });
    });
    return () => {
      alive = false;
    };
  }, [connected, uid, week]);
  const result =
    connected && read?.uid === uid && read.weekKey === week.weekKey
      ? read
      : null;
  return {
    week,
    connected,
    days: result?.days ?? null,
    pending: !!uid && (steps.pending || (connected && !result)),
    failed:
      (steps.status === "unprompted" && !steps.ready) || result?.days === null,
  };
}

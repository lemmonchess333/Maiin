import { useEffect, useState } from "react";
import type { UserProfile } from "@/lib/auth";
import type { ProgramState } from "@/features/program/programTypes";
import type { NextRunWeek } from "@/lib/raceBuildCut";
import { logger } from "@/lib/logger";
import type { RunRow } from "./useTrainingFuelData";

export interface NextRunWeekView {
  /** Null while it is worked out, and with no such week. */
  week: NextRunWeek | null;
  /** Not known yet: the plan or the runs are being read, or the walk runs. */
  pending: boolean;
}

/**
 * The running next week's plan holds (`nextRunWeek`), for Food. The rollover
 * behind it is loaded in its own chunk after the first paint. The days run
 * lately say whether the runner has been away, since a week after a break
 * is planned smaller.
 */
export function useNextRunWeek(
  profile: UserProfile | null | undefined,
  program: ProgramState | null | undefined,
  /** Null until they are read. */
  runs: readonly RunRow[] | null,
  today: string
): NextRunWeekView {
  const [worked, setWorked] = useState<{
    key: readonly unknown[];
    week: NextRunWeek | null;
  } | null>(null);

  useEffect(() => {
    if (!profile || !program || !runs) return;
    let cancelled = false;
    void Promise.all([
      import("@/features/program/planShape"),
      import("@/features/program/layoffDetection"),
    ])
      .then(([{ nextRunWeek }, { absenceFromDays }]) => {
        if (cancelled) return;
        setWorked({
          key: [profile, program, runs, today],
          week: nextRunWeek({
            profile,
            programState: program,
            recentLayoff: absenceFromDays(
              runs.map((run) => run.day),
              today
            ).layoff,
            today,
          }),
        });
      })
      .catch((err) => {
        logger.error("[nextRunWeek] could not be read", err);
        // No week to say, rather than one still being worked out.
        if (!cancelled)
          setWorked({ key: [profile, program, runs, today], week: null });
      });
    return () => {
      cancelled = true;
    };
  }, [profile, program, runs, today]);

  const current = [profile, program, runs, today];
  const known =
    worked !== null && worked.key.every((part, i) => part === current[i]);
  return {
    week: known ? worked.week : null,
    pending: !!profile && !known,
  };
}

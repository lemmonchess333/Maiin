import { useEffect, useState } from "react";

/**
 * Whether a screen should still keep its placeholder for an answer that
 * decides what it says, such as whether today's session is already done.
 *
 * It holds from `waiting` until `ready`, for `patienceMs` at most, and only
 * the first time: a refresh asks the same questions again, and a screen
 * already drawn stays drawn. With no signal an answer may never come, so
 * after that the screen is drawn from what there is.
 */
export function useHeldBack({
  waiting,
  ready,
  patienceMs,
}: {
  /** The rest of the screen is here, so this answer is all it waits for. */
  waiting: boolean;
  ready: boolean;
  patienceMs: number;
}): boolean {
  const [over, setOver] = useState(false);
  if (!over && waiting && ready) setOver(true);
  useEffect(() => {
    if (over || !waiting) return;
    const timer = setTimeout(() => setOver(true), patienceMs);
    return () => clearTimeout(timer);
  }, [over, waiting, patienceMs]);
  return waiting && !ready && !over;
}

import { useCallback, useSyncExternalStore } from "react";
import {
  getIncompleteFoodDaysSnapshot,
  subscribeIncompleteFoodDays,
} from "@/lib/incompleteFoodDays";

const EMPTY: ReadonlySet<string> = new Set();

export function useIncompleteFoodDays(uid: string | null): ReadonlySet<string> {
  const listen = useCallback(
    (notify: () => void) =>
      uid ? subscribeIncompleteFoodDays(uid, notify) : () => {},
    [uid]
  );
  const snapshot = useCallback(
    () => (uid ? getIncompleteFoodDaysSnapshot(uid) : EMPTY),
    [uid]
  );
  return useSyncExternalStore(listen, snapshot, () => EMPTY);
}

import { useSyncExternalStore } from "react";
import { onStoredSessionChecked, uncheckedSession } from "@/lib/authLaunch";

/** Whether this account was opened from the phone's store and the launch's
 *  check of it is still on its way (`authLaunch.ts`), a few seconds at most. */
export function useSessionUnchecked(uid: string | null | undefined): boolean {
  const unchecked = useSyncExternalStore(
    onStoredSessionChecked,
    uncheckedSession,
    () => null
  );
  return !!uid && unchecked === uid;
}

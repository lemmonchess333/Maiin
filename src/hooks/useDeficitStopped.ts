import { useSyncExternalStore } from "react";
import { isDeficitStopUnsaid } from "@/lib/deficitStopped";
import { subscribeLocalStore } from "@/lib/localStore";

/** Whether a weigh-in has moved this account's loss to maintenance and Home
 *  has still to say so. */
export function useDeficitStopped(uid: string | null | undefined): boolean {
  return useSyncExternalStore(
    subscribeLocalStore,
    () => !!uid && isDeficitStopUnsaid(uid),
    () => false
  );
}

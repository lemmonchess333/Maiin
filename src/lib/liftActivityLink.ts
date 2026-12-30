import { PUBLIC_APP_ORIGIN } from "@/lib/publicLinks";
import { isNativePlatform } from "@/lib/platform";
import { readString, remove, scopedKey, writeString } from "@/lib/localStore";
import { liveActivitiesOn } from "@/lib/liveActivitySetting";

/** ActivityKit hands the URL to its own host. Keep workout data out of
 * the address. The session is resolved on the device after sign-in. */
export const LIFT_ACTIVITY_LINK =
  PUBLIC_APP_ORIGIN + "/program?from=lift-activity";

const key = (uid: string) => scopedKey("tropos.liftActivity", uid);
let mountedOwner: string | undefined;
let openDial: (() => void) | undefined;
let returning: { uid: string; id: string; until: number } | undefined;

/** The marker survives iOS reclaiming the process. Leaving the session
 * normally clears it. Never guess from the newest of several drafts. */
export function markLiftSession(uid: string, id: string) {
  if (!isNativePlatform()) return;
  mountedOwner = uid;
  returning = undefined;
  writeString(key(uid), id);
  return () => {
    mountedOwner = undefined;
    if (readString(key(uid)) === id) remove(key(uid));
  };
}

export function listenForLiftTap(open: () => void) {
  if (!isNativePlatform()) return;
  openDial = open;
  return () => {
    if (openDial === open) openDial = undefined;
  };
}

/** A cold launch passes through exactly the same Resume path as Home.
 * The draft reader rejects finished, expired and other accounts' sessions.
 * Defer the workout modules until a tap actually needs to resume one. */
export async function openLiftActivity(uid: string, current: () => boolean) {
  if (!liveActivitiesOn()) return;
  if (mountedOwner) {
    if (mountedOwner === uid) openDial?.();
    return;
  }
  const id = readString(key(uid));
  if (!id) return;
  const [{ listWorkoutDrafts }, { unfinishedWorkout }] = await Promise.all([
    import("@/hooks/useWorkoutDraft"),
    import("@/lib/unfinishedWorkout"),
  ]);
  if (!current() || readString(key(uid)) !== id || !liveActivitiesOn()) return;
  const draft = listWorkoutDrafts(uid).find((d) => d.completionId === id);
  if (!draft) return;
  const { resumeTarget } = unfinishedWorkout(draft);
  // The plan may have changed. Do not let a failed resume request pop
  // open a dial on a future visit, even to the same session.
  returning = { uid, id, until: Date.now() + 30_000 };
  return resumeTarget;
}

export function returningToLift(uid: string | undefined, id: string) {
  return (
    !!returning &&
    returning.uid === uid &&
    returning.id === id &&
    Date.now() < returning.until
  );
}

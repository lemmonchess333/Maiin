/**
 * A weigh-in under a BMI of 18.5 that moved a loss to maintenance
 * (`weighInProfilePatch`), until Home has said so (`DeficitStoppedSheet`).
 *
 * Kept on the phone that took the weigh-in, per account: Home, Food and
 * Settings can each take one, and Home may not be on screen when it saves.
 */
import { readString, remove, scopedKey, writeString } from "@/lib/localStore";

/** Sent once the stored plan has moved either way, so the app reads the
 *  profile again: the weigh-in writes it on the server, not in the app. */
export const PLAN_MOVED_EVENT = "tropos:plan-moved";

const key = (uid: string) => scopedKey("tropos-deficit-stopped", uid);

export const isDeficitStopUnsaid = (uid: string): boolean =>
  readString(key(uid)) === "1";

/** A weigh-in, or its undo, has saved the plan at this goal. */
export function notePlanMoved(uid: string, goal: string): void {
  if (goal === "recomp") writeString(key(uid), "1");
  else remove(key(uid));
  window.dispatchEvent(new Event(PLAN_MOVED_EVENT));
}

export const markDeficitStopSaid = (uid: string): void => {
  remove(key(uid));
};

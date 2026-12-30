/**
 * ONE-TIME: moves what a phone kept for itself to the person's account.
 *
 * Until 30 December 2026 the exercises a person made, their rides and swims,
 * their interval workouts and their shoes' roles were in this phone's web
 * storage and nowhere else, so a new phone had none of them. Each account's
 * old lists are moved the next time the app is opened signed in to it and
 * online; until then the phone shows them as it did.
 *
 * An item goes up only where the account has no document for it, live or
 * deleted, and leaves the phone's old list once the account has it. So a run
 * cut short goes on from where it stopped, a second phone with the same list
 * adds nothing and brings nothing back, and an empty list is the end of it:
 * no flag says it ran.
 *
 * It can go, with `shoeRolesCopyUp.ts` and `owed` in `accountList.ts`, once
 * every phone that had the app before that day has opened a build with this
 * in it.
 */
import { crossTrainingList } from "@/lib/crossTraining";
import { customExerciseList } from "@/lib/customExercises";
import { customIntervalList } from "@/lib/customIntervals";
import { flushOnAppResume } from "@/lib/flushOnAppResume";
import { logger } from "@/lib/logger";
import { copyShoeRolesUp } from "@/lib/shoeRolesCopyUp";

const running = new Map<string, Promise<void>>();

/** Moves what waits, one item at a time. Nothing waiting, nothing asked. */
export function copyPhoneListsUp(uid: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return Promise.resolve();
  const already = running.get(uid);
  if (already) return already;
  const run = (async () => {
    // The exercises first: workouts already in the account name them.
    await customExerciseList.copyUp(uid);
    await customIntervalList.copyUp(uid);
    await crossTrainingList.copyUp(uid);
    await copyShoeRolesUp(uid);
  })()
    .catch((err) => logger.warn("[phoneListsCopyUp] stopped", err))
    .finally(() => running.delete(uid));
  running.set(uid, run);
  return run;
}

/** Now, and each time the connection or the person comes back. */
export function keepCopyingUp(uid: string): () => void {
  const run = () => void copyPhoneListsUp(uid);
  run();
  window.addEventListener("online", run);
  const stopResume = flushOnAppResume(run);
  return () => {
    window.removeEventListener("online", run);
    stopResume();
  };
}

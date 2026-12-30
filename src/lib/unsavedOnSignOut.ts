/**
 * What signing out deletes from this phone. The account's run and workout
 * drafts are cleared so the next person here never sees them
 * (`revokeOutgoingAccountDeviceState`), and one that was never saved is
 * nowhere else, so the question before signing out names it. A run or a
 * workout already saved is kept, sent or not.
 */
import { countedSets } from "@/features/program/setLabels";
import { listWorkoutDrafts } from "@/hooks/useWorkoutDraft";
import { readStoredRunSummary } from "@/lib/runResumeStorage";

const REMINDERS = "Reminders stop on this phone until you sign in again.";

/** The line under "Sign out?" for this account, on this phone, now. */
export function signOutDescription(uid: string): string {
  const run = readStoredRunSummary(uid) !== null;
  const workouts = listWorkoutDrafts(uid).filter((draft) =>
    countedSets(draft.setLogs.flat()).some((set) => set.completed)
  ).length;
  const lost = [
    ...(run ? ["run"] : []),
    ...(workouts > 0 ? [workouts === 1 ? "workout" : "workouts"] : []),
  ];
  return lost.length === 0
    ? `Your data stays in your account. ${REMINDERS}`
    : `Your unsaved ${lost.join(" and ")} will be deleted. The rest of your data stays in your account. ${REMINDERS}`;
}

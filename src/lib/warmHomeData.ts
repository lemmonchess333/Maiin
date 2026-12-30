import { customExerciseList } from "./customExercises";
import { localDateString } from "./dateHelpers";
import { lingerStream } from "./sharedStreamRegistry";
import { subscribeProgramState } from "./programStateStore";
import { subscribeAdaptiveEvidence } from "@/hooks/useAdaptiveEvidence";
import { subscribeTrainingFuel } from "@/hooks/useTrainingFuelData";
import { warmWaterLog } from "@/hooks/useWaterLog";

/**
 * Starts reading what Home draws first, as soon as the account is known.
 *
 * Firestore answers from the phone's copy one question at a time, in the
 * order they are asked, and Home used to ask only once its whole tree had
 * been drawn and committed: the plan and the food came in behind a dozen
 * other reads, over placeholders. These are the shared streams Home reads,
 * in the order its first screen needs them: the plan, the month's meals with
 * the weigh-ins the target learns from, the exercises the person made, the
 * lifts, which name them, and runs, and the water.
 * By the time Home draws most have answered.
 *
 * Each is held as a stream a screen has just left is: live, for a few
 * minutes, and closed at once when the account changes.
 */
export function warmHomeData(uid: string): void {
  const today = localDateString();
  const unread = () => {};
  const hold = (stop: () => void) => lingerStream({}, uid, () => stop());
  hold(subscribeProgramState(uid, unread));
  hold(subscribeAdaptiveEvidence(uid, today, unread));
  hold(customExerciseList.subscribe(uid, unread));
  hold(subscribeTrainingFuel(uid, today, unread));
  warmWaterLog(uid, today);
}

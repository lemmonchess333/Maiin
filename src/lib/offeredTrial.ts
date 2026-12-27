/**
 * B7, B2: an easy run the plan offers a time trial in place of, whose choice
 * is the runner's on the day (`trainingBasis`, "trialOffer" and "trial").
 * The offer was the last line of the closed "Why this run", and told them to
 * look for a control by a name the screen didn't show.
 */
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { easyInPlaceOf } from "@/features/program/returnWeek";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";

export interface OfferedTrial {
  trialId: string;
  /** As a sentence holds it: "5K time trial". */
  trialName: string;
  /** Whether they have swapped it in. */
  taken: boolean;
  /** The run the button puts on the day. */
  swapTo: string;
  label: string;
}

/** The trial `run` offers, or null: only while the run is still to be done,
 *  and only while the day holds the easy run or the trial itself. The easy run
 *  put back in the trial's place is the offer standing again: "Run easy
 *  instead" took the way back to the trial off the day. */
export function offeredTrial(
  run: ScheduledRunDay | null | undefined
): OfferedTrial | null {
  const basis = run?.trainingBasis;
  if (
    !run ||
    (basis?.reason !== "trial" && basis?.reason !== "trialOffer") ||
    run.completed ||
    (run.status && run.status !== "planned")
  )
    return null;
  const trial = RUN_TEMPLATES.find((t) => t.id === basis.originalTemplateId);
  if (!trial?.config.timeTrial) return null;
  const taken = run.userOverride === trial.id;
  const easy = easyInPlaceOf(trial.id);
  if (run.userOverride && !taken && run.userOverride !== easy) return null;
  return {
    trialId: trial.id,
    trialName: trial.name,
    taken,
    swapTo: taken ? easy : trial.id,
    label: taken ? "Run easy instead" : "Run the trial instead",
  };
}

/** A run's name with the trial it offers: "Easy 40 or 5K time trial". */
export function nameWithOffer(
  name: string,
  run: ScheduledRunDay | null | undefined
): string {
  const offer = offeredTrial(run);
  return offer && !offer.taken ? `${name} or ${offer.trialName}` : name;
}

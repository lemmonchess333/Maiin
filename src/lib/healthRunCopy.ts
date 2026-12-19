/**
 * Runs from Apple Health (Run31): the words, in one place. The question is
 * the lock's own ("Found 3 runs. Add them?"); the rest are the house
 * voice: what was found or added, with its number, and no cheer.
 */
import {
  distanceIn,
  distanceUnitLabel,
  type DistanceUnit,
} from "./distanceUnits";
import { HEALTH_RUN_LOOK_BACK_DAYS } from "./healthRunRecord";
import { formatClock, formatShortWeekdayDayMonth } from "@/utils/formatters";

const runs = (count: number) => (count === 1 ? "1 run" : `${count} runs`);

export const HEALTH_RUNS_COPY = {
  /** Home's offer, before the person has answered. */
  offerKicker: "Recorded on a watch?",
  offerTitle: "Add your runs from Apple Health",
  offerDismiss: "Don’t add runs from Apple Health",
  /** While iOS asks and Health is read, and while the runs are saved. */
  healthKicker: "Apple Health",
  lookingTitle: "Looking for runs…",
  addingTitle: "Adding your runs…",
  /** Under the question's list. */
  foundBody: `From the last ${HEALTH_RUN_LOOK_BACK_DAYS} days. After this, new runs are added as they arrive.`,
  decline: "No thanks",
  declined: "Not added. You can turn this on in Settings, Apple Health.",
  /** Beside a run no Apple Watch or iPhone recorded, and under the list. */
  ownRecordTag: "Counts for you only",
  ownRecordNote:
    "A run typed in or from another app counts for you, not in leagues or challenges.",
  sampleNote: "A sample. Apple Health is read in the iPhone app.",
  sampleAdded: "A sample: on your iPhone this adds your runs.",
  /** Home's line for runs that arrived by themselves, and its sheet. */
  addedKicker: "Added from Apple Health",
  addedDismiss: "Hide this",
  addedBody: "In your history and your totals.",
  remove: "Remove",
  done: "Done",
  removeTitle: "Remove this run?",
  removeBody:
    "It comes out of Tropos and your totals, and stays in Apple Health. Tropos won’t add it again.",
  removed: "Run removed. It stays in Apple Health.",
  removeFailed: "Couldn’t remove the run. Try again.",
  unreadable: "Couldn’t read Apple Health. Try again.",
  addFailed: "Couldn’t add your runs. Try again.",
  noneYet: `No runs found in Apple Health from the last ${HEALTH_RUN_LOOK_BACK_DAYS} days. Tropos will ask when one arrives.`,
  onNoneYet: "On. New runs are added as they arrive.",
  /** Settings, Apple Health. */
  settingsHeading: "Runs",
  settingsLabel: "Add runs from Apple Health",
  settingsBody:
    "Runs from your watch or other apps are added to your history as they arrive. One counts in leagues and challenges only when an Apple Watch or iPhone recorded it.",
  settingsNotHere: "Not available here",
  settingsWeb: "Apple Health is read in the Tropos iPhone app.",
  settingsSample: "See a sample",
  settingsSampleShown: "The sample is on Home.",
  /** A run's own page. */
  sourceLabel: "From Apple Health",
  sourceOwnRecord: "Counts for you, not in leagues or challenges.",
} as const;

/** The question, naming what was found (Run31 call 1). */
export function foundTitle(count: number): string {
  return count === 1
    ? "Found 1 run. Add it?"
    : `Found ${count} runs. Add them?`;
}

export function addLabel(count: number): string {
  return `Add ${runs(count)}`;
}

export function addedToast(count: number): string {
  return `${runs(count)} added`;
}

/** "5.0 km" in the person's unit. */
export function runDistance(metres: number, unit: DistanceUnit): string {
  return `${distanceIn(metres, unit).toFixed(1)} ${distanceUnitLabel(unit)}`;
}

/** Which run: "5.0 km run · Tue 15 Dec". */
export function runLine(
  run: { distance: number; startedAt: number },
  unit: DistanceUnit
): string {
  return `${runDistance(run.distance, unit)} run · ${formatShortWeekdayDayMonth(new Date(run.startedAt))}`;
}

/** Under a run in the list: how long it took, when known, and what
 *  recorded it ("26:10 · Apple Watch"). */
export function runMeta(run: {
  duration?: number;
  sourceName: string;
  recordedByDevice: boolean;
}): string {
  return [
    run.duration ? formatClock(run.duration) : "",
    run.sourceName.trim(),
    run.recordedByDevice ? "" : HEALTH_RUNS_COPY.ownRecordTag,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Home's line for the runs that arrived by themselves: the run when it
 *  is one, the count when it is more. */
export function addedTitle(
  added: readonly { distance: number; startedAt: number }[],
  unit: DistanceUnit
): string {
  return added.length === 1 ? runLine(added[0], unit) : runs(added.length);
}

/** A run's page: "From Apple Health · Apple Watch". The Health app's own
 *  entries name their source "Health", which the label already says. */
export function sourceLine(sourceName: string): string {
  const name = sourceName.trim();
  return name && name.toLowerCase() !== "health"
    ? `${HEALTH_RUNS_COPY.sourceLabel} · ${name}`
    : HEALTH_RUNS_COPY.sourceLabel;
}

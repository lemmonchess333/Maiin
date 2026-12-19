/**
 * The words of the muscle maps (Hist7): the workout card's sentence and
 * its rows' week, and Progress's line for the weeks. Pure, so each card
 * draws what these say and the tests read them without a render.
 *
 * Muscles are named as Sets per muscle names them
 * (`JUDGEMENT_MUSCLE_LABEL`), in a plain list: "Quads, hamstrings and
 * lats". Nothing here calls a muscle behind (CODING_STANDARDS' measured
 * rules keep that word off a bad day): a week still going has sets "to
 * go", a finished one is "short", and a range is "below" or "above".
 */
import {
  JUDGEMENT_MUSCLE_LABEL,
  classifyVolume,
  type JudgementMuscle,
  type VolumeLandmark,
  type VolumeStatus,
} from "@/features/program/volumeModel";

/** One decimal only when there is one: "12", "7.5". */
export function setsText(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** "3 sets", "1 set", "2.5 sets". */
export function setsCount(n: number): string {
  return `${setsText(n)} ${n === 1 ? "set" : "sets"}`;
}

/** A range as the rows print it: "8–16". */
export function rangeText(landmark: VolumeLandmark): string {
  return `${setsText(landmark.low)}–${setsText(landmark.high)}`;
}

/** A muscle's name inside a sentence: "front delts". */
function inSentence(muscle: JudgementMuscle): string {
  return JUDGEMENT_MUSCLE_LABEL[muscle].toLowerCase();
}

/** "a", "a and b", "a, b and c". */
export function andList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Names up to `max` of them, then how many more: "quads, lats and 2
 *  more". Capitalised, as it opens a sentence. */
function namedList(muscles: readonly JudgementMuscle[], max: number): string {
  const names = muscles.slice(0, max).map(inSentence);
  const rest = muscles.length - names.length;
  const text = andList(rest > 0 ? [...names, `${rest} more`] : names);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** How many muscles each half of the session's sentence names. */
const MAIN_NAMED = 4;
const HELPED_NAMED = 3;

/**
 * The workout card's sentence (Hist7 call 2): the muscles that did the
 * main work, then those that only helped, most sets first. "Quads,
 * hamstrings, lats and biceps did the main work. Glutes and rear delts
 * helped." A muscle that did some main work is named with the main work
 * alone. Null when the session worked nothing the model knows.
 */
export function sessionMuscleSentence(
  rows: readonly { muscle: JudgementMuscle; main: number; helping: number }[]
): string | null {
  const main = rows
    .filter((r) => r.main > 0)
    .sort((a, b) => b.main - a.main)
    .map((r) => r.muscle);
  const helped = rows
    .filter((r) => r.main === 0 && r.helping > 0)
    .sort((a, b) => b.helping - a.helping)
    .map((r) => r.muscle);
  const parts: string[] = [];
  if (main.length > 0)
    parts.push(`${namedList(main, MAIN_NAMED)} did the main work.`);
  if (helped.length > 0)
    parts.push(`${namedList(helped, HELPED_NAMED)} helped.`);
  return parts.length > 0 ? parts.join(" ") : null;
}

/** "4 main sets · 6 helping", "6 main sets", "2 helping sets". */
export function sessionSetsText(main: number, helping: number): string {
  if (main > 0 && helping > 0)
    return `${setsText(main)} main ${main === 1 ? "set" : "sets"} · ${setsText(helping)} helping`;
  if (main > 0) return `${setsText(main)} main ${main === 1 ? "set" : "sets"}`;
  return `${setsText(helping)} helping ${helping === 1 ? "set" : "sets"}`;
}

/** A muscle's week on the workout card: where it stands against its
 *  range, and whether the week is still going. */
export interface WeekVerdict {
  status: VolumeStatus;
  /** Sets to reach the floor; 0 once there. */
  short: number;
  /** "on target", "2 to go", "2 short", "above range". */
  text: string;
}

/**
 * Where a muscle's week stands (Hist7 call 2). While the week is going the
 * sets missing from the floor are still "to go"; only a week that has
 * ended can be "short".
 */
export function weekVerdict(
  weekSets: number,
  landmark: VolumeLandmark,
  { ended }: { ended: boolean }
): WeekVerdict {
  const status = classifyVolume(weekSets, landmark);
  const short = Math.max(0, landmark.low - weekSets);
  const text =
    status === "optimal"
      ? "on target"
      : status === "high"
        ? "above range"
        : ended
          ? `${setsText(short)} short`
          : `${setsText(short)} to go`;
  return { status, short, text };
}

/** Past this many below their range, Progress's line counts them rather
 *  than naming them; the rows under it name each one. */
const BELOW_NAMED = 3;

/**
 * Progress's line for the weeks (Hist7 call 3): how many muscles are on
 * target, out of all of them, then the ones below their range by name.
 * When none is below, the ones above it. "11 of 14 muscles on target.
 * Quads, calves and abs are below their range."
 */
export function muscleWeekReading(
  rows: readonly { muscle: JudgementMuscle; status: VolumeStatus }[]
): string | null {
  const total = rows.length;
  if (total === 0) return null;
  const onTarget = rows.filter((r) => r.status === "optimal").length;
  const below = rows.filter((r) => r.status === "low").map((r) => r.muscle);
  const above = rows.filter((r) => r.status === "high").map((r) => r.muscle);
  if (onTarget === total) {
    return total === 1
      ? "Your 1 muscle is on target."
      : total === 2
        ? "Both muscles on target."
        : `All ${total} muscles on target.`;
  }
  const head = `${onTarget} of ${total} ${total === 1 ? "muscle" : "muscles"} on target.`;
  const tail = (muscles: readonly JudgementMuscle[], side: string) => {
    const one = muscles.length === 1;
    const who =
      muscles.length > BELOW_NAMED
        ? `${muscles.length}`
        : namedList(muscles, BELOW_NAMED);
    return ` ${who} ${one ? "is" : "are"} ${side} ${one ? "its" : "their"} range.`;
  };
  if (below.length > 0) return head + tail(below, "below");
  if (above.length > 0) return head + tail(above, "above");
  return head;
}

/**
 * Progress before the first full week: how many muscles the sessions so
 * far have trained, out of all fourteen. "You’ve trained 6 of 14 muscles
 * so far."
 */
export function musclesSoFarReading(trained: number, total: number): string {
  return trained === total
    ? `You’ve trained all ${total} muscles so far.`
    : `You’ve trained ${trained} of ${total} ${total === 1 ? "muscle" : "muscles"} so far.`;
}

/** A below-range row's note on Progress: how far under its floor, a week. */
export function belowRangeNote(
  setsPerWeek: number,
  landmark: VolumeLandmark,
  weeks: number
): string {
  if (setsPerWeek === 0)
    return weeks === 1 ? "No sets last week" : `No sets in ${weeks} weeks`;
  const short = landmark.low - setsPerWeek;
  return `${setsCount(short)}${weeks === 1 ? "" : " a week"} short`;
}

/**
 * A planned run in its parts, for its own page: the warm-up, what is
 * repeated with the easy running between, the cool-down. It reads the steps
 * the run screen plays (`plannedSessionSegments`), so the page and the run
 * say the same thing, and it adds no step of its own: a run that is one
 * effort is given as that, its distance, its minutes and its pace.
 */
import type { DistanceUnit } from "./distanceUnits";
import { longRunDistanceLabel, paceLabel } from "./runLabels";
import {
  isWorkSegment,
  segmentTargetLabel,
  type SessionSegment,
} from "./runSegments";

/** One part's words and figures. */
export interface PlanPiece {
  /** "Warm-up", "Hard", "Uphill", "Easy jog". */
  name: string;
  how: string | null;
  /** How much of it: "10 min", "1 km". More than one where the runs of a
   *  run-walk differ. */
  amounts: string[];
  pace: string | null;
  /** "Z5 167–185 bpm", "112–147 bpm". */
  heartRate: string | null;
}

/** One bar of a repeat, as long as its part takes. */
export interface PlanBar {
  seconds: number;
  work: boolean;
}

export type PlanPart =
  /** Easy running before, after or around the work. */
  | ({ kind: "step"; at: "warmup" | "easy" | "cooldown" } & PlanPiece)
  /** One piece of work, done once: a tempo, a time trial. */
  | ({ kind: "work" } & PlanPiece)
  | {
      kind: "repeat";
      times: number;
      /** Every one is the same length, so it can be said once. */
      alike: boolean;
      work: PlanPiece;
      rest: PlanPiece | null;
      bars: PlanBar[];
    };

/** What the runner is asked to hold, as the rest of the app gives it. */
export interface PlanTargets {
  /** The run's pace (`plannedRunPace`). */
  pace: string | null;
  /** Its heart rate, short (`targetHeartRateItems`). */
  heartRate: string | null;
}

interface SessionPlanInput extends PlanTargets {
  type: "easy" | "tempo" | "intervals" | "long" | "race";
  /** The template's minutes, which time a distance with no pace. */
  estimatedMinutes: number;
  unit: DistanceUnit;
  /** The first hard run back from a break: no pace on any step (F3). */
  byFeel?: boolean;
}

/** "COMFORTABLY HARD · BLOCK 1/2" to its two halves. */
function heading(segment: SessionSegment): [effort: string, place: string] {
  const [effort = "", place = ""] = (segment.eyebrow ?? "").split(" · ");
  return [effort, place];
}

/** The Run screen's effort in a sentence's case: "5K pace", "Hard". */
function effortWord(effort: string): string {
  const said = effort.toLowerCase().replace(/(\d)k\b/g, "$1K");
  return said ? said[0].toUpperCase() + said.slice(1) : "Hard";
}

function workName(segment: SessionSegment): string {
  const [effort, place] = heading(segment);
  if (segment.type === "easy") return "Run";
  if (/^Stride\b/.test(segment.label)) return "Stride";
  if (place.startsWith("HILL")) return "Uphill";
  if (place.startsWith("CLIMB")) return "Climb";
  if (place.startsWith("DOWNHILL")) return "Downhill";
  if (segment.label.endsWith("pick-up")) return "Pick-up";
  return effortWord(effort);
}

/** What a step asks, less the effort its name already gives: "Comfortably
 *  hard, and hold it to the end" under "Comfortably hard". */
function howOf(segment: SessionSegment, name: string): string | null {
  const said = segment.instruction;
  if (!said.toLowerCase().startsWith(name.toLowerCase())) return said;
  const rest = said.slice(name.length).replace(/^[.,:]?\s*(and )?/, "");
  return rest ? rest[0].toUpperCase() + rest.slice(1) : null;
}

function restWords(segment: SessionSegment): Pick<PlanPiece, "name" | "how"> {
  if (segment.label === "Recover")
    return { name: "Easy jog", how: "Get your breath back" };
  if (segment.label === "Float" || segment.label.startsWith("Easy"))
    return { name: "Easy running", how: null };
  return { name: segment.label, how: segment.instruction };
}

const sameTarget = (a: SessionSegment, b: SessionSegment) =>
  segmentTargetLabel(a.target) === segmentTargetLabel(b.target);

/**
 * The run's parts in order, or null for a run that is one effort. A repeat
 * runs from the first step that counts itself ("Rep 1 of 6") to the last,
 * with what is between them.
 */
export function runSessionPlan(
  segments: readonly SessionSegment[],
  input: SessionPlanInput
): PlanPart[] | null {
  if (segments.length < 2) return null;
  const easyRun = input.type === "easy" || input.type === "long";

  /* A long run's part is a distance, in the reader's unit. A repeat is one
     on a track, which keeps its name in miles ("1K"), as a 5K race does. */
  const amount = ({ target }: SessionSegment): string =>
    target.kind === "distance" &&
    (easyRun || (input.unit === "km" && target.meters >= 1000))
      ? longRunDistanceLabel(target.meters / 1000, input.unit)
      : segmentTargetLabel(target);

  const paceOf = (segment: SessionSegment): string | null => {
    if (input.byFeel || segment.noPace) return null;
    if (!isWorkSegment(segment))
      return easyRun && segment.type === "easy" ? input.pace : null;
    if (!segment.paceTarget) return null;
    // The band leads, unless the pace is the prescription (`stepHeadline`).
    return segment.pacePinned || easyRun || !input.pace
      ? paceLabel(segment.paceTarget, input.unit)
      : input.pace;
  };

  const heartRateOf = (segment: SessionSegment): string | null => {
    if (input.byFeel) return null;
    const asked = easyRun ? segment.type === "easy" : isWorkSegment(segment);
    return asked ? input.heartRate : null;
  };

  const piece = (
    segment: SessionSegment,
    words: Pick<PlanPiece, "name" | "how">
  ): PlanPiece => ({
    ...words,
    amounts: [amount(segment)],
    pace: paceOf(segment),
    heartRate: heartRateOf(segment),
  });

  /* Seconds, for the bars: a distance at its own pace, or, without one, at
     what the session's minutes leave for it. */
  const timed = segments.reduce(
    (sum, s) => sum + (s.target.kind === "duration" ? s.target.seconds : 0),
    0
  );
  const metres = segments.reduce(
    (sum, s) => sum + (s.target.kind === "distance" ? s.target.meters : 0),
    0
  );
  const left = Math.max(input.estimatedMinutes * 60 - timed, 1);
  const secondsOf = ({ target, paceTarget }: SessionSegment): number =>
    target.kind === "duration"
      ? target.seconds
      : paceTarget
        ? (target.meters / 1000) * paceTarget
        : (target.meters / metres) * left;

  const counted = segments.flatMap((s, i) => (s.totalReps ? [i] : []));
  const first = counted[0] ?? -1;
  const last = counted[counted.length - 1] ?? -1;
  const isWork = (s: SessionSegment) =>
    isWorkSegment(s) || (s.type === "easy" && s.label === "Run");

  const parts: PlanPart[] = [];
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (i === first && last > first) {
      const block = segments.slice(first, last + 1);
      const work = block.filter(isWork);
      const rests = block.filter((s) => !isWork(s));
      const alike =
        work.every((s) => sameTarget(s, work[0])) &&
        rests.every((s) => sameTarget(s, rests[0]));
      const every = (steps: SessionSegment[]) =>
        steps.every((s) => sameTarget(s, steps[0]))
          ? [amount(steps[0])]
          : steps.map(amount);
      parts.push({
        kind: "repeat",
        times: work.length,
        alike,
        work: {
          ...piece(work[0], { name: workName(work[0]), how: null }),
          amounts: every(work),
        },
        rest: rests.length
          ? { ...piece(rests[0], restWords(rests[0])), amounts: every(rests) }
          : null,
        bars: block.map((s) => ({ seconds: secondsOf(s), work: isWork(s) })),
      });
      i = last;
      continue;
    }
    if (isWork(segment)) {
      const name = workName(segment);
      parts.push({
        kind: "work",
        ...piece(segment, { name, how: howOf(segment, name) }),
      });
      continue;
    }
    const at =
      segment.type === "warmup" || segment.type === "cooldown"
        ? segment.type
        : "easy";
    parts.push({
      kind: "step",
      at,
      ...piece(segment, {
        name:
          at === "warmup"
            ? "Warm-up"
            : at === "cooldown"
              ? "Cool-down"
              : "Easy running",
        how: segment.instruction,
      }),
    });
  }
  return parts;
}

import type { RunConfig } from "@/components/run/runConfigDefaults";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { longRunDistanceLabel, runTypeTitle } from "@/lib/runLabels";
import { templateSegments, type RunPlanMetadata } from "@/lib/runPlanMetadata";
import { isWorkSegment, type SessionSegment } from "@/lib/runSegments";
import {
  isScheduledRaceRunDay,
  RUN_TEMPLATES,
  type RunTemplate,
} from "@/lib/workoutTemplates";
import { formatDuration, formatWeekday } from "@/utils/formatters";

/** Compact interval summary, e.g. "5 × 1K" or "6 × 3 min". */
export function intervalSummary(
  intervals: RunConfig["intervals"]
): string | null {
  if (!intervals) return null;
  const { reps, workDistance, workDuration } = intervals;
  if (workDistance) {
    const unit =
      workDistance >= 1000 ? `${workDistance / 1000}K` : `${workDistance} m`;
    return `${reps} × ${unit}`;
  }
  if (workDuration)
    return `${reps} × ${formatDuration(workDuration, { seconds: true })}`;
  return `${reps} ${reps === 1 ? "rep" : "reps"}`;
}

/** What a planned run is called and how much of it there is, in as few
 *  words as will do: "Intervals", "6 × 400 m"; "Easy run", "30 min". */
export function plannedRunWords(
  template: RunTemplate | null,
  type: string | null,
  unit: DistanceUnit
): { name: string; detail: string | null } {
  const config = template?.config;
  if (config?.timeTrial)
    return {
      name: "Time trial",
      detail: longRunDistanceLabel(config.timeTrial.distanceKm, unit),
    };
  const name = config?.runWalk
    ? "Run-walk"
    : type
      ? runTypeTitle(type)
      : "Planned run";
  if (!template || !config) return { name, detail: null };
  if (config.intervals)
    return { name, detail: intervalSummary(config.intervals) };
  if (config.tempo) {
    const [first, ...rest] = config.tempo.workSecs;
    // Blocks of different lengths have no short name: its whole length.
    if (rest.every((s) => s === first)) {
      const block = formatDuration(first);
      return {
        name,
        detail: rest.length ? `${rest.length + 1} × ${block}` : `${block} hard`,
      };
    }
  }
  return {
    name,
    detail: config.targetDistanceKm
      ? longRunDistanceLabel(config.targetDistanceKm, unit)
      : formatDuration(template.estimatedDuration * 60),
  };
}

/** How many bars a session is drawn with (`SessionShape`). */
const BARS = 11;
const EASY = 0.5;
const REST = 0.32;

const secondsOf = ({ target }: SessionSegment) =>
  // Six minutes a kilometre: near enough to share the picture's bars out.
  target.kind === "duration" ? target.seconds : target.meters * 0.36;
const effortOf = (segment: SessionSegment) =>
  isWorkSegment(segment) ? 1 : segment.type === "recovery" ? REST : EASY;

/**
 * A planned session as a row of bars, each its effort from 0 to 1: the
 * hard parts tall, the rests short, a steady run level. A picture of the
 * session's shape and not a chart of it. A few long parts share the bars by
 * their length; many short ones take a bar each, without the warm-up and
 * cool-down.
 */
export function sessionBars(segments: readonly SessionSegment[]): number[] {
  if (segments.length < 2) return Array<number>(BARS).fill(EASY);
  if (segments.length <= 6) {
    const total = segments.reduce((sum, s) => sum + secondsOf(s), 0) || 1;
    return segments
      .flatMap((s) =>
        Array<number>(
          Math.max(1, Math.round((BARS * secondsOf(s)) / total))
        ).fill(effortOf(s))
      )
      .slice(0, BARS + 1);
  }
  const parts = segments.filter(
    (s) => s.type !== "warmup" && s.type !== "cooldown"
  );
  // A few long repeats are two bars wide each, so they look long.
  const wide = parts.length <= 5 ? 2 : 1;
  return parts
    .flatMap((s) =>
      Array<number>(isWorkSegment(s) ? wide : 1).fill(effortOf(s))
    )
    .slice(0, BARS);
}

/** The question the finish asks when a run was not the one planned. */
export interface CountQuestion {
  /** What the skip takes: the day's id, or its place in an older plan. */
  refKey: string | number;
  runDayId: string | null;
  planned: { name: string; detail: string | null; bars: number[] };
  title: string;
  /** Null for a race, which only a run logged as the race ticks off. */
  yes: { title: string; sub: string } | null;
  no: { title: string; sub: string };
  later: { title: string; sub: string };
  /** What the page says afterwards. */
  counted: string;
  skipped: string;
}

const upperFirst = (text: string) => text[0].toUpperCase() + text.slice(1);

/**
 * Whether a finished run leaves a planned one to answer for, and in what
 * words (owner, 26 December 2026, DESIGN_DECISIONS §14bc). Only a run the
 * plan did not ask for, and only while its day is still to do (`left`): a
 * free run on an easy day has counted by itself (`claimMapFor`), and the
 * page asked about it all the same, under a heading that said the easy run
 * was done.
 */
export function countQuestion({
  metadata,
  runDays,
  left,
  today,
  unit,
}: {
  metadata: RunPlanMetadata | null | undefined;
  runDays: readonly ScheduledRunDay[] | undefined;
  /** The days still to do with this run in (`runPlanFacts`). */
  left: ReadonlySet<string> | null;
  today: string;
  unit: DistanceUnit;
}): CountQuestion | null {
  if (!metadata || metadata.planMode === "freeform" || !metadata.offPlan)
    return null;
  const refKey = metadata.scheduledRunId ?? metadata.plannedRunDayIndex;
  if (refKey === null || refKey === undefined) return null;
  const day = runDays?.find((d) =>
    typeof refKey === "string" ? d.id === refKey : d.dayIndex === refKey
  );
  // Not in the plan the phone holds: there is nothing to tick off or skip.
  if (!day || !left) return null;
  if (day.id ? !left.has(day.id) : (day.status ?? "planned") !== "planned")
    return null;

  const race =
    metadata.plannedTemplateType === "race" || isScheduledRaceRunDay(day);
  const template =
    RUN_TEMPLATES.find((t) => t.id === metadata.plannedTemplateId) ?? null;
  const type = race ? "race" : metadata.plannedTemplateType;
  const { name, detail } = plannedRunWords(template, type, unit);
  const noun = name.toLowerCase();
  // "Intervals" is the one name that is more than one.
  const many = noun === "intervals";
  const [they, are, come, stay] = many
    ? ["They", "are", "come", "stay"]
    : ["It", "is", "comes", "stays"];
  const isToday = !day.date || day.date === today;
  const whose = isToday
    ? "today’s"
    : `${formatWeekday(new Date(`${day.date}T12:00:00`))}’s`;
  const skip = {
    title: `No, skip the ${noun}`,
    sub: `${they} ${come} off ${isToday ? "today’s" : "your"} plan.`,
  };
  const keep = `${they} ${stay} on your plan.`;
  return {
    refKey,
    runDayId: typeof refKey === "string" ? refKey : (day.id ?? null),
    planned: {
      name,
      detail,
      bars: sessionBars(template ? templateSegments(template, unit) : []),
    },
    title: race
      ? `Is ${whose} race still on?`
      : `Count it as ${whose} ${noun}?`,
    yes: race
      ? null
      : {
          title: "Yes, count it",
          sub: `${upperFirst(whose)} ${noun} ${are} ticked off.`,
        },
    no: skip,
    later: race
      ? { title: "Yes, keep the race", sub: keep }
      : { title: "Decide later", sub: keep },
    counted: `${name} ticked off`,
    skipped: `${name} skipped`,
  };
}

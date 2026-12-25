/**
 * What the plan's picture says (`PlanShapeBars`, `PlanShapeStrip`,
 * `PlanShapeChart`): the phases' names, a week's number, where the plan
 * stands, the link's name, a picked week's lines and the rise's timing.
 */
import type {
  PlanPhase,
  PlanShapeOutline,
  PlanShapeSlot,
  PlanShapeWeek,
} from "@/features/program/planShapeLayout";
import { LIGHTER_WEEK_EVERY } from "@/features/program/weekPrescription";
import { parseLocalDate } from "@/lib/dateHelpers";
import {
  distanceIn,
  distanceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import { raceDistanceLabel } from "@/lib/runProgrammeViewModel";
import {
  formatDuration,
  formatShortWeekdayDayMonth,
  keepTogether,
} from "@/utils/formatters";

/** The engine's phase names, as the run plan's rail says them. */
export const PHASE_NAMES: Record<Exclude<PlanPhase, "race">, string> = {
  base: "Base",
  build: "Build",
  taper: "Taper",
};

/** The delay between one week's bar and the next: about 40 ms, quicker on
 *  a long plan so the whole rise stays near a second. */
export function riseStagger(weeks: number): number {
  return Math.min(40, Math.round(600 / Math.max(1, weeks)));
}

/** What a week's number says under its bar: a lifting cycle's place in
 *  it (Train's "Week 3 of 4"), else the plan's own week. */
export function weekNumberLabel(
  outline: Pick<PlanShapeOutline, "kind">,
  slot: Pick<PlanShapeSlot, "number">
): string {
  return String(
    outline.kind === "cycle"
      ? ((slot.number - 1) % LIGHTER_WEEK_EVERY) + 1
      : slot.number
  );
}

/** The phases under a race plan's bars: each run of weeks in one phase. */
export function phaseSpans(
  slots: readonly PlanShapeSlot[]
): { phase: PlanPhase | null; start: number; length: number }[] {
  const spans: { phase: PlanPhase | null; start: number; length: number }[] =
    [];
  slots.forEach((slot, i) => {
    const last = spans.at(-1);
    if (last && last.phase === slot.phase) last.length++;
    else spans.push({ phase: slot.phase, start: i, length: 1 });
  });
  return spans;
}

/** Where the plan stands, in Train's words: "Week 6 of 16", a lifting
 *  cycle's "Week 3 of 4", a plan with no race date's "Week 7", or a
 *  lead-in's "Starts Mon 7 Dec". */
export function planShapeCount(outline: PlanShapeOutline): string {
  const now = outline.now === null ? null : outline.slots[outline.now];
  if (!now) {
    const first = outline.slots[0];
    return first
      ? `Starts ${formatShortWeekdayDayMonth(parseLocalDate(first.weekKey))}`
      : "Your plan";
  }
  if (outline.kind === "race" && outline.totalWeeks)
    return `Week ${now.number} of ${outline.totalWeeks}`;
  if (outline.kind === "cycle")
    return `Week ${weekNumberLabel(outline, now)} of ${LIGHTER_WEEK_EVERY}`;
  return `Week ${now.number}`;
}

/** The strip's name, for a screen reader: the plan and this week in it. */
export function planShapeLinkLabel(outline: PlanShapeOutline): string {
  const count = planShapeCount(outline);
  return `Your plan: ${count.charAt(0).toLowerCase()}${count.slice(1)}`;
}

/** A picked week's title: its number, its phase (race week by name) and,
 *  outside the race's own weeks, a lighter lifting week. */
export function planWeekTitle(
  outline: Pick<PlanShapeOutline, "kind">,
  week: Pick<PlanShapeWeek, "number" | "phase" | "lighter" | "easing">
): string {
  const parts = [`Week ${weekNumberLabel(outline, week)}`];
  if (week.phase === "race") parts.push("Race week");
  else if (week.easing) parts.push(week.easing);
  else if (week.phase) parts.push(PHASE_NAMES[week.phase]);
  if (
    week.lighter &&
    !week.easing &&
    week.phase !== "taper" &&
    week.phase !== "race"
  )
    parts.push("Lighter week");
  return parts.join(" · ");
}

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** A picked week's lifting: its sessions and their minutes, the minutes
 *  kept on one line. Null for a week with none. */
export function planWeekLifting(
  week: Pick<PlanShapeWeek, "liftSessions" | "liftMinutes">
): string | null {
  if (week.liftSessions === 0) return null;
  return `${count(week.liftSessions, "session", "sessions")} · ${keepTogether(formatDuration(week.liftMinutes * 60))}`;
}

/** A picked week's running: its runs and their minutes, then the race in
 *  race week, or the long run, in the reader's unit. Null for none. */
export function planWeekRunning(
  week: Pick<PlanShapeWeek, "runs" | "runMinutes" | "raceWeek" | "longKm">,
  distance: string | null,
  unit: DistanceUnit
): string | null {
  if (week.runs === 0) return null;
  const parts = [
    count(week.runs, "run", "runs"),
    keepTogether(formatDuration(week.runMinutes * 60)),
  ];
  if (week.raceWeek && distance) parts.push(raceDistanceLabel(distance));
  else if (week.longKm) {
    const value = Math.round(distanceIn(week.longKm * 1000, unit) * 10) / 10;
    parts.push(
      `Long run ${keepTogether(`${value} ${distanceUnitLabel(unit)}`)}`
    );
  }
  return parts.join(" · ");
}

/**
 * What the plan's picture says (`PlanShapeBars`, `PlanShapeStrip`): the
 * phases' names, a week's number, the link's name and the rise's timing.
 */
import type {
  PlanPhase,
  PlanShapeOutline,
  PlanShapeSlot,
} from "@/features/program/planShapeLayout";
import { LIGHTER_WEEK_EVERY } from "@/features/program/weekPrescription";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";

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

/** The strip's name, for a screen reader: the plan and this week in it. */
export function planShapeLinkLabel(outline: PlanShapeOutline): string {
  const now = outline.now === null ? null : outline.slots[outline.now];
  if (!now) {
    const first = outline.slots[0];
    return first
      ? `Your plan: starts ${formatShortWeekdayDayMonth(parseLocalDate(first.weekKey))}`
      : "Your plan";
  }
  if (outline.kind === "race" && outline.totalWeeks)
    return `Your plan: week ${now.number} of ${outline.totalWeeks}`;
  if (outline.kind === "cycle")
    return `Your plan: week ${weekNumberLabel(outline, now)} of ${LIGHTER_WEEK_EVERY}`;
  return `Your plan: week ${now.number}`;
}

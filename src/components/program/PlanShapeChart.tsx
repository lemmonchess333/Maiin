/**
 * Your plan's picture of the plan (owner, 29 November 2026; the canvas's
 * `YourPlan.dc.html`): the plan's weeks drawn tall, a ring under each
 * lighter lifting week, a key, and the week picked read out under them.
 * Train's strip opens the page, and this week is picked when it opens.
 *
 * It sits under the page's hero (the next lift), a section that steps
 * down from it (§14m): a heading at the section's size, not the canvas's
 * 36 px "Week 6 of 16", which would have been a second hero.
 *
 * Picking a week. The weeks are about 20 px apart on a phone, under the
 * 44 px a target needs (§10), so the whole chart is one control: a slider
 * over the weeks. A tap picks the week under the finger and a drag sweeps
 * across them (`touch-action: pan-y` keeps the page's own scroll); the
 * arrow keys, Home and End move it; a screen reader hears each week's
 * title and minutes as its value.
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type {
  PlanShape,
  PlanShapeOutline,
} from "@/features/program/planShapeLayout";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { weekRoleNote } from "@/lib/hybridTrainingPath";
import { Skeleton } from "@/components/LoadingSkeleton";
import { haptic } from "@/lib/haptic";
import { formatDuration, keepHyphens } from "@/utils/formatters";
import PlanShapeBars from "./PlanShapeBars";
import {
  planWeekLifting,
  planWeekRunning,
  planWeekTitle,
} from "./planShapeView";

/** The chart's bars, px. */
const CHART_HEIGHT = 104;

export default function PlanShapeChart({
  outline,
  shape,
  unit,
  rule,
}: {
  outline: PlanShapeOutline;
  shape: PlanShape | null;
  /** The reader's distance unit, for the long run. */
  unit: DistanceUnit;
  /** The plan's rule for its lighter weeks, from the rules sheet
   *  (`liftRules`), under the chart; null where the plan has no lifting. */
  rule: string | null;
}) {
  const count = outline.slots.length;
  const [picked, setPicked] = useState<number>(outline.now ?? 0);
  const index = Math.min(Math.max(0, picked), count - 1);
  const area = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const week = shape?.weeks[index] ?? null;
  const slot = outline.slots[index];
  const lifts =
    outline.slots.length > 0 && shape?.weeks.some((w) => w.liftMinutes > 0);
  const runs = shape?.weeks.some((w) => w.runMinutes > 0);
  const lighter = shape?.weeks.some((w) => w.lighter);

  const pick = (next: number) => {
    const clamped = Math.min(Math.max(0, next), count - 1);
    if (clamped === index) return;
    setPicked(clamped);
    haptic("light");
  };
  const weekAt = (clientX: number) => {
    const box = area.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return index;
    return Math.floor(((clientX - box.left) / box.width) * count);
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pick(weekAt(e.clientX));
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) pick(weekAt(e.clientX));
  };
  const onPointerUp = () => {
    dragging.current = false;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const to =
      e.key === "ArrowLeft" || e.key === "ArrowDown"
        ? index - 1
        : e.key === "ArrowRight" || e.key === "ArrowUp"
          ? index + 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? count - 1
              : null;
    if (to === null) return;
    e.preventDefault();
    pick(to);
  };

  // Before the figures, the week's own place: its number and phase.
  const title = planWeekTitle(
    outline,
    week ?? {
      number: slot?.number ?? 1,
      phase: slot?.phase ?? null,
      easing: slot?.easing,
      lighter: false,
    }
  );
  const totalMinutes = week ? week.liftMinutes + week.runMinutes : 0;
  // A first week begun after its last session has none, not "0 min".
  const total = totalMinutes > 0 ? formatDuration(totalMinutes * 60) : null;
  const lifting = week ? planWeekLifting(week) : null;
  const running = week ? planWeekRunning(week, outline.distance, unit) : null;
  const roleNote = week ? weekRoleNote(outline, week) : null;
  const isNowWeek = outline.now !== null && index === outline.now;
  const showHybridBar = Boolean(
    week && week.liftMinutes > 0 && week.runMinutes > 0 && totalMinutes > 0
  );
  const liftSharePct = showHybridBar
    ? Math.round((week!.liftMinutes / totalMinutes) * 100)
    : 0;

  return (
    <div data-testid="plan-shape-chart" className="space-y-3">
      <div
        ref={area}
        role="slider"
        tabIndex={0}
        aria-label="Weeks of your plan"
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={index + 1}
        aria-valuetext={total ? `${title}, ${total}` : title}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerUp}
        onKeyDown={onKeyDown}
        className="touch-pan-y select-none rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
      >
        <PlanShapeBars
          outline={outline}
          shape={shape}
          height={CHART_HEIGHT}
          selected={index}
          showLighter
          showContour
          activePhase={week?.phase ?? slot?.phase ?? null}
        />
      </div>
      <div
        className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
        aria-hidden="true"
      >
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {lifts && (
            <li className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px] bg-lifting" />
              Lifting
            </li>
          )}
          {runs && (
            <li className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px] bg-running" />
              Running
            </li>
          )}
          {lighter && (
            <li className="flex items-center gap-1.5">
              <span className="size-[6px] rounded-full border-[1.5px] border-lifting-strong" />
              Lighter week
            </li>
          )}
        </ul>
        <span className="text-micro text-muted-foreground">
          Slide to see each week
        </span>
      </div>
      <div
        data-testid="plan-week-inspector"
        /* The picked week, under a line in light: a box inside the card was
           an outline, which there means "type here". */
        className="space-y-2 border-t border-border pt-3 dark:rounded-xl dark:border dark:border-border/50 dark:bg-muted/50 dark:p-3"
      >
        {/* Wraps at large text: the total drops under the week's name
            rather than squeezing it past its box. */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="min-w-0 break-words text-base font-bold">{title}</p>
            {isNowWeek && (
              <span className="rounded-full bg-foreground px-1.5 py-0.5 text-micro font-bold leading-none text-background">
                Now
              </span>
            )}
          </div>
          {total && (
            <p className="shrink-0 font-mono text-sm font-semibold tabular-nums text-foreground">
              {total}
            </p>
          )}
        </div>
        {showHybridBar && (
          <div
            data-testid="plan-week-hybrid-bar"
            aria-hidden="true"
            className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-border/50"
          >
            <span
              className="h-full rounded-l-full bg-lifting"
              style={{ width: `${liftSharePct}%` }}
            />
            <span
              className="h-full rounded-r-full bg-running"
              style={{ width: `${100 - liftSharePct}%` }}
            />
          </div>
        )}
        {!week ? (
          // The two lines' places while the weeks are worked out.
          <div className="space-y-2">
            <Skeleton className="h-[1lh] w-48 text-sm" />
            <Skeleton className="h-[1lh] w-56 text-sm" />
          </div>
        ) : totalMinutes === 0 ? (
          <p className="text-sm text-muted-foreground">
            No sessions left to plan this week.
          </p>
        ) : (
          <dl className="space-y-1 text-sm">
            {lifting && (
              <div className="flex flex-wrap items-baseline gap-x-2">
                <dt className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                  <span
                    className="size-2 rounded-[2px] bg-lifting"
                    aria-hidden="true"
                  />
                  Lifting
                </dt>
                <dd className="min-w-0 max-w-full font-mono tabular-nums">
                  {lifting}
                </dd>
              </div>
            )}
            {running && (
              <div className="flex flex-wrap items-baseline gap-x-2">
                <dt className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                  <span
                    className="size-2 rounded-[2px] bg-running"
                    aria-hidden="true"
                  />
                  Running
                </dt>
                <dd className="min-w-0 max-w-full font-mono tabular-nums">
                  {running}
                </dd>
              </div>
            )}
          </dl>
        )}
        {roleNote && (
          <p className="text-xs leading-snug text-muted-foreground">
            {keepHyphens(roleNote)}
          </p>
        )}
      </div>
      {rule && (
        <p className="text-xs leading-snug text-muted-foreground">{rule}</p>
      )}
    </div>
  );
}

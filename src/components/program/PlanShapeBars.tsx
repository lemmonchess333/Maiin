/**
 * The plan's weeks as bars (owner, 29 November 2026; the canvas's "plan's
 * shape"): a column a week, its running stacked on its lifting, each the
 * planned minutes (`planShape`), with a dot over this week, a flag under
 * race week and, under the bars, the race plan's phases or the weeks'
 * numbers. Train's strip draws it small; Your plan draws it tall.
 *
 * Colour is the data's only (DESIGN_GUIDE §0): purple is the lifting, coral
 * the running. The weeks ahead stand at 55%, so this week and the ones
 * done read first, and a bar is never wider than 20 px, so a short plan's
 * few wide weeks keep to the colour budget (§14m rule 9). Each column sits on a short grey track, the week's
 * place before its figures are worked out (`usePlanShape`'s outline) and
 * a week that plans nothing.
 *
 * The bars rise once, left to right, as they arrive (`ds-plan-bar` in
 * animations.css): about 40 ms apart, 420 ms each, transform only, then
 * the dot and the flag fade in. Under Reduce Motion they are simply there.
 */
import { RaceIcon } from "@/components/icons/TroposIcons";
import type { CSSProperties } from "react";

import type {
  PlanPhase,
  PlanShape,
  PlanShapeOutline,
} from "@/features/program/planShapeLayout";
import { dataColour } from "@/lib/theme";
import { cn } from "@/lib/utils";
import {
  PHASE_NAMES,
  phaseSpans,
  riseStagger,
  weekNumberLabel,
} from "./planShapeView";

/** Room over the tallest bar for this week's dot. */
const MARK_ROOM = 8;

/** The gap between the weeks, the same under the bars and over them. */
const GAP = "gap-x-[3px]";

export default function PlanShapeBars({
  outline,
  shape,
  height,
  selected = null,
  showLighter = false,
  showContour = false,
  activePhase = null,
  className,
}: {
  outline: PlanShapeOutline;
  /** The weeks with their figures, or null while they are worked out. */
  shape: PlanShape | null;
  /** The bars' area in px; the tallest week fills it, less the dot's room. */
  height: number;
  /** A week picked to read (Your plan): its column is lit, and a week
   *  ahead stands at full strength while it is picked. */
  selected?: number | null;
  /** A ring under each lighter lifting week (Your plan's legend names it). */
  showLighter?: boolean;
  /** Subtle dashed load-contour line behind the stacked bars (Your plan). */
  showContour?: boolean;
  /** Phase currently inspected on the chart, highlighted on the phase ribbon. */
  activePhase?: PlanPhase | null;
  className?: string;
}) {
  const slots = outline.slots;
  const columns: CSSProperties = {
    gridTemplateColumns: `repeat(${slots.length}, minmax(0, 1fr))`,
  };
  const weeks = shape?.weeks.length === slots.length ? shape.weeks : null;
  const peak = Math.max(
    1,
    ...(weeks ?? []).map((w) => w.liftMinutes + w.runMinutes)
  );
  const room = height - MARK_ROOM;
  const barHeight = (minutes: number) =>
    minutes > 0 ? Math.max(2, (minutes / peak) * room) : 0;
  const stagger = riseStagger(slots.length);
  const marksAfter = `${slots.length * stagger + 300}ms`;
  const hasRuns = Boolean(weeks?.some((w) => w.runMinutes > 0));
  const hasLifts = Boolean(weeks?.some((w) => w.liftMinutes > 0));
  const contourPoints =
    showContour && weeks && weeks.length > 1
      ? weeks
          .map((w, i) => {
            const x = ((i + 0.5) / weeks.length) * 100;
            const totalH = barHeight(w.runMinutes) + barHeight(w.liftMinutes);
            const y = Math.max(MARK_ROOM, height - totalH - 3);
            return `${x.toFixed(2)},${y.toFixed(2)}`;
          })
          .join(" ")
      : null;

  return (
    <div className={className} aria-hidden="true">
      <div className="relative" style={{ height }}>
        {contourPoints && (
          <svg
            className="pointer-events-none absolute inset-0 size-full"
            viewBox={`0 0 100 ${height}`}
            preserveAspectRatio="none"
          >
            <polyline
              points={contourPoints}
              fill="none"
              stroke={dataColour(hasRuns ? "running" : "lifting")}
              strokeOpacity={0.3}
              strokeWidth={1.25}
              strokeDasharray="3 3"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}
        <div
          className={cn("relative z-10 grid h-full items-end", GAP)}
          style={columns}
        >
          {slots.map((slot, i) => {
            const week = weeks?.[i];
            const run = week ? barHeight(week.runMinutes) : 0;
            const lift = week ? barHeight(week.liftMinutes) : 0;
            return (
              <div
                key={slot.weekKey}
                className={cn(
                  "relative flex h-full flex-col justify-end rounded-md",
                  selected === i && "bg-foreground/8"
                )}
                data-week={slot.number}
                data-selected={selected === i || undefined}
              >
                {slot.when === "now" && (
                  <span
                    data-now
                    className="ds-plan-mark absolute left-1/2 top-0 size-[6px] -translate-x-1/2 rounded-full bg-foreground"
                    style={{ "--rise-delay": marksAfter } as CSSProperties}
                  />
                )}
                {week && run + lift > 0 && (
                  <div
                    className={cn(
                      "ds-plan-bar mx-auto flex w-full max-w-[20px] flex-col gap-px",
                      slot.when === "ahead" && selected !== i && "opacity-55"
                    )}
                    style={
                      { "--rise-delay": `${i * stagger}ms` } as CSSProperties
                    }
                  >
                    {run > 0 && (
                      <div
                        data-sport="run"
                        className="rounded-t-[2px] bg-running"
                        style={{ height: run }}
                      />
                    )}
                    {lift > 0 && (
                      <div
                        data-sport="lift"
                        className={cn(
                          "bg-lifting",
                          run === 0 && "rounded-t-[2px]"
                        )}
                        style={{ height: lift }}
                      />
                    )}
                  </div>
                )}
                <div className="mx-auto mt-px h-0.5 w-full max-w-[20px] shrink-0 rounded-full bg-muted-foreground/25" />
              </div>
            );
          })}
        </div>
      </div>
      {showLighter && (
        <div className={cn("mt-1 grid h-1.5", GAP)} style={columns}>
          {slots.map((slot, i) => (
            <span key={slot.weekKey} className="flex justify-center">
              {weeks?.[i]?.lighter && (
                <span
                  data-lighter
                  className="size-[6px] rounded-full border-[1.5px] border-lifting-strong"
                />
              )}
            </span>
          ))}
        </div>
      )}
      <div
        className={cn(
          "mt-1 grid text-micro leading-tight text-muted-foreground",
          GAP
        )}
        style={columns}
      >
        {outline.kind === "race"
          ? phaseSpans(slots).map(({ phase, start, length }) => {
              const isActivePhase = Boolean(
                activePhase && phase === activePhase
              );
              const ribbonClass = activePhase
                ? cn(
                    "border-t-2 pt-1",
                    isActivePhase
                      ? hasRuns && !hasLifts
                        ? "border-running font-bold text-running-strong"
                        : "border-foreground font-bold text-foreground"
                      : "border-border/60"
                  )
                : "";
              return phase === "race" ? (
                <span
                  key={start}
                  data-race-week
                  className={cn(
                    "ds-plan-mark flex justify-center text-running-strong",
                    ribbonClass
                  )}
                  style={
                    {
                      gridColumn: `${start + 1} / span ${length}`,
                      "--rise-delay": marksAfter,
                    } as CSSProperties
                  }
                >
                  <RaceIcon className="size-3" filled />
                </span>
              ) : (
                <span
                  key={start}
                  className={cn(
                    "@container min-w-0 overflow-hidden whitespace-nowrap",
                    activePhase && "text-center",
                    ribbonClass
                  )}
                  style={{ gridColumn: `${start + 1} / span ${length}` }}
                >
                  {/* A phase too short for its name leaves it out, rather
                      than cut it (at large text, or a one-week taper). */}
                  <span className="@max-[3.1em]:invisible">
                    {phase ? PHASE_NAMES[phase] : ""}
                  </span>
                </span>
              );
            })
          : slots.map((slot) => (
              <span
                key={slot.weekKey}
                className={cn(
                  "text-center font-mono tabular-nums",
                  slot.when === "now" && "font-semibold text-foreground"
                )}
              >
                {weekNumberLabel(outline, slot)}
              </span>
            ))}
      </div>
    </div>
  );
}

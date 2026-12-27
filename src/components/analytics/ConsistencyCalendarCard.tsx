import {
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import Card from "@/components/ui/Card";
import {
  buildConsistencyCalendar,
  CONSISTENCY_WEEKS,
  monthLabelColumns,
  type ConsistencyDayCell,
} from "@/lib/consistencyCalendar";
import { parseLocalDate } from "@/lib/dateHelpers";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { haptic } from "@/lib/haptic";
import type { LiftUnit } from "@/lib/liftLoad";
import type { SavedRun } from "@/lib/savedRuns";
import type { Workout } from "@/lib/savedWorkouts";
import { cn } from "@/lib/utils";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";

const CELL = 18;
const GAP = 4;
const STEP = CELL + GAP;
const RADIUS = 4;
const ROWS = 7;
const PAD = 3;
const GRID_W = CONSISTENCY_WEEKS * CELL + (CONSISTENCY_WEEKS - 1) * GAP;
const GRID_H = ROWS * CELL + (ROWS - 1) * GAP;

/** Movement threshold before a press becomes a horizontal/vertical scrub. */
const SLIDE_START_PX = 6;
/** Suppress the synthetic click emitted right after a pointer scrub ends. */
const SLIDE_CLICK_MS = 400;

const WEEKDAY_LABELS = ["M", "", "W", "", "F", "", "S"] as const;

function daySummaryLabel(cell: ConsistencyDayCell): string {
  const dayText = formatShortWeekdayDayMonth(parseLocalDate(cell.dateKey));
  const prefix = cell.isToday ? `Today, ${dayText}` : dayText;
  if (cell.inFuture) return `${prefix}: Upcoming`;
  if (cell.sessions.length === 0) return `${prefix}: Rest day`;
  const titles = cell.sessions.map((s) => s.title).join(", ");
  return `${prefix}: ${titles}`;
}

export default function ConsistencyCalendarCard({
  workouts,
  runs,
  todayKey,
  distanceUnit,
  liftUnit,
  returnTo,
  missing = null,
}: {
  workouts: readonly Workout[];
  runs: readonly SavedRun[];
  todayKey: string;
  distanceUnit: DistanceUnit;
  liftUnit: LiftUnit;
  returnTo?: string;
  /** A list that didn't load: its days are blank, and the card says so in
   *  the count's place, which would be short by them. */
  missing?: "workouts" | "runs" | null;
}) {
  const clipPrefix = useId().replace(/:/g, "");
  const model = useMemo(
    () =>
      buildConsistencyCalendar({
        workouts,
        runs,
        todayKey,
        distanceUnit,
        liftUnit,
      }),
    [workouts, runs, todayKey, distanceUnit, liftUnit]
  );

  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef<(HTMLDivElement | null)[]>([]);
  const slideRef = useRef<{
    id: number;
    x: number;
    y: number;
    key: string;
    sliding: boolean;
  } | null>(null);
  const slideEndedAtRef = useRef(-Infinity);

  if (model.activeDays === 0) return null;

  const selected =
    model.days.find((d) => d.dateKey === pickedKey && !d.inFuture) ??
    model.days.find((d) => d.dateKey === model.defaultSelectedKey) ??
    model.days[0];

  const todayIndex = model.days.findIndex((d) => d.isToday);
  const maxSelectableIndex =
    todayIndex >= 0 ? todayIndex : model.days.length - 1;

  const cellAtPoint = (
    clientX: number,
    clientY: number
  ): ConsistencyDayCell | null => {
    const el = gridRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const col = Math.min(
      CONSISTENCY_WEEKS - 1,
      Math.max(
        0,
        Math.floor(((clientX - rect.left) / rect.width) * CONSISTENCY_WEEKS)
      )
    );
    const row = Math.min(
      ROWS - 1,
      Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * ROWS))
    );
    return model.weeks[col]?.[row] ?? null;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    slideRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      key: selected.dateKey,
      sliding: false,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const slide = slideRef.current;
    if (!slide || slide.id !== e.pointerId) return;
    if (!slide.sliding) {
      if (
        Math.hypot(e.clientX - slide.x, e.clientY - slide.y) < SLIDE_START_PX
      ) {
        return;
      }
      slide.sliding = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    const cell = cellAtPoint(e.clientX, e.clientY);
    if (!cell || cell.inFuture || cell.dateKey === slide.key) return;
    slide.key = cell.dateKey;
    setPickedKey(cell.dateKey);
    haptic("select");
  };

  const endSlide = (e: PointerEvent<HTMLDivElement>) => {
    const slide = slideRef.current;
    if (!slide || slide.id !== e.pointerId) return;
    slideRef.current = null;
    if (!slide.sliding) return;
    slideEndedAtRef.current = performance.now();
  };

  const selectCell = (cell: ConsistencyDayCell) => {
    if (cell.inFuture) return;
    setPickedKey(cell.dateKey);
    haptic("select");
  };

  const onCellKeyDown = (
    e: KeyboardEvent<HTMLDivElement>,
    flatIndex: number
  ) => {
    let target: number | null = null;
    if (e.key === "ArrowUp") target = Math.max(0, flatIndex - 1);
    else if (e.key === "ArrowDown")
      target = Math.min(maxSelectableIndex, flatIndex + 1);
    else if (e.key === "ArrowLeft") target = Math.max(0, flatIndex - ROWS);
    else if (e.key === "ArrowRight")
      target = Math.min(maxSelectableIndex, flatIndex + ROWS);
    else if (e.key === "Home") target = 0;
    else if (e.key === "End") target = maxSelectableIndex;

    if (target === null) return;
    e.preventDefault();
    if (target === flatIndex) return;
    const cell = model.days[target];
    if (!cell || cell.inFuture) return;
    setPickedKey(cell.dateKey);
    cellRefs.current[target]?.focus();
  };

  const hybridCells = model.days.filter((c) => c.kind === "hybrid");
  const selectedDayLabel = formatShortWeekdayDayMonth(
    parseLocalDate(selected.dateKey)
  );

  return (
    <Card
      as="section"
      tone="flat"
      aria-label="12-week training calendar"
      className="space-y-3"
    >
      <div>
        <h3 className="text-base font-bold text-foreground">
          Training calendar
        </h3>
        {missing ? (
          <p className="text-sm text-muted-foreground text-pretty">
            Your {missing} couldn’t load, so some days you trained are blank
            here.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            <span className="font-mono tabular-nums font-semibold text-foreground">
              {model.activeDays}
            </span>{" "}
            {model.activeDays === 1 ? "active day" : "active days"} across{" "}
            <span className="font-mono tabular-nums font-semibold text-foreground">
              {model.activeWeeks}
            </span>{" "}
            of{" "}
            <span className="font-mono tabular-nums">{model.totalWeeks}</span>{" "}
            weeks
          </p>
        )}
      </div>

      <div className="grid grid-cols-[1rem_1fr] gap-x-2 gap-y-1">
        <span aria-hidden="true" />
        <div
          className="grid grid-cols-12 text-xs text-muted-foreground"
          aria-hidden="true"
        >
          {/* Each month's name has its month's weeks as its box
              (monthLabelColumns). Larger text on a narrow phone can still
              make a name wider than its box, for a month with a week or
              two in the window: then it hides, keeping the row's height,
              rather than run over the next name or past the card. The
              test is in em, so it follows the text size. Two weeks was
              every name's box, and "Sept" ran 23 px past it at double text
              on 320 px. */}
          {monthLabelColumns(model.monthLabels).map((m) => (
            <span
              key={`${m.weekIndex}-${m.label}`}
              className="@container min-w-0"
              style={{ gridColumn: `${m.start + 1} / ${m.end + 1}` }}
            >
              <span
                className={cn(
                  "block whitespace-nowrap leading-none",
                  m.alignEnd && "text-right",
                  m.label.length > 3
                    ? "@max-[3em]:invisible"
                    : "@max-[2.6em]:invisible"
                )}
              >
                {m.label}
              </span>
            </span>
          ))}
        </div>

        <div
          className="grid grid-rows-7 items-center text-xs leading-none text-muted-foreground"
          aria-hidden="true"
        >
          {WEEKDAY_LABELS.map((letter, idx) => (
            <span key={idx}>{letter}</span>
          ))}
        </div>

        <div className="relative">
          <svg
            viewBox={`${-PAD} ${-PAD} ${GRID_W + PAD * 2} ${GRID_H + PAD * 2}`}
            width="100%"
            aria-hidden="true"
            focusable="false"
            className="block"
          >
            {hybridCells.length > 0 && (
              <defs>
                {hybridCells.map((cell) => {
                  const x = cell.weekIndex * STEP;
                  const y = cell.weekdayIndex * STEP;
                  return (
                    <clipPath
                      key={cell.dateKey}
                      id={`${clipPrefix}-${cell.dateKey}`}
                    >
                      <rect
                        x={x}
                        y={y}
                        width={CELL}
                        height={CELL}
                        rx={RADIUS}
                      />
                    </clipPath>
                  );
                })}
              </defs>
            )}

            {model.days.map((cell) => {
              const x = cell.weekIndex * STEP;
              const y = cell.weekdayIndex * STEP;
              const isSelected = cell.dateKey === selected.dateKey;

              return (
                <g
                  key={cell.dateKey}
                  data-day={cell.dateKey}
                  data-kind={cell.inFuture ? "future" : cell.kind}
                >
                  {cell.inFuture ? (
                    <rect
                      x={x + 0.5}
                      y={y + 0.5}
                      width={CELL - 1}
                      height={CELL - 1}
                      rx={RADIUS}
                      className="fill-transparent stroke-border"
                      strokeWidth={1}
                      strokeDasharray="2.5 2"
                    />
                  ) : cell.kind === "hybrid" ? (
                    <g clipPath={`url(#${clipPrefix}-${cell.dateKey})`}>
                      <rect
                        x={x}
                        y={y}
                        width={CELL}
                        height={CELL}
                        className="fill-lifting"
                      />
                      <polygon
                        points={`${x + CELL},${y} ${x + CELL},${y + CELL} ${x},${y + CELL}`}
                        className="fill-running"
                      />
                    </g>
                  ) : (
                    <rect
                      x={x}
                      y={y}
                      width={CELL}
                      height={CELL}
                      rx={RADIUS}
                      className={
                        cell.kind === "lift"
                          ? "fill-lifting"
                          : cell.kind === "run"
                            ? "fill-running"
                            : "fill-muted-foreground/15 dark:fill-muted"
                      }
                    />
                  )}

                  {cell.isToday && !isSelected && (
                    <rect
                      x={x + 0.75}
                      y={y + 0.75}
                      width={CELL - 1.5}
                      height={CELL - 1.5}
                      rx={RADIUS - 0.5}
                      className="fill-none stroke-foreground/50"
                      strokeWidth={1.25}
                    />
                  )}

                  {isSelected && (
                    <rect
                      data-testid="calendar-selection-ring"
                      x={x - 1.75}
                      y={y - 1.75}
                      width={CELL + 3.5}
                      height={CELL + 3.5}
                      rx={RADIUS + 1.5}
                      className="fill-none stroke-foreground"
                      strokeWidth={1.75}
                    />
                  )}
                </g>
              );
            })}
          </svg>

          <div
            ref={gridRef}
            role="grid"
            aria-label="12-week training calendar grid"
            data-no-page-swipe
            className="absolute inset-0 grid grid-rows-7 touch-pan-y select-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endSlide}
            onPointerCancel={endSlide}
          >
            {Array.from({ length: ROWS }, (_, row) => (
              <div key={row} role="row" className="grid grid-cols-12">
                {model.weeks.map((week, col) => {
                  const cell = week[row];
                  const flatIndex = col * ROWS + row;
                  const isSelected = cell.dateKey === selected.dateKey;
                  return (
                    <div
                      key={cell.dateKey}
                      ref={(el) => {
                        cellRefs.current[flatIndex] = el;
                      }}
                      role="gridcell"
                      tabIndex={isSelected ? 0 : -1}
                      aria-selected={isSelected}
                      aria-disabled={cell.inFuture || undefined}
                      aria-label={daySummaryLabel(cell)}
                      onClick={() => {
                        if (
                          performance.now() - slideEndedAtRef.current <
                          SLIDE_CLICK_MS
                        ) {
                          return;
                        }
                        selectCell(cell);
                      }}
                      onKeyDown={(e) => onCellKeyDown(e, flatIndex)}
                      className={cn(
                        "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        !cell.inFuture && "cursor-pointer"
                      )}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div
        data-testid="calendar-day-detail"
        aria-live="polite"
        className="border-t border-border/50 pt-3 space-y-1"
      >
        <p className="text-xs font-semibold text-muted-foreground">
          {selected.isToday ? `Today · ${selectedDayLabel}` : selectedDayLabel}
        </p>
        {selected.sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground">Rest day</p>
        ) : (
          <ul className="space-y-1">
            {selected.sessions.map((session) => (
              <li key={session.key}>
                <Link
                  to={session.href}
                  state={returnTo ? { returnTo } : undefined}
                  className="-mx-2.5 flex min-h-[44px] items-center justify-between gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-muted/60 active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-2 shrink-0 rounded-full",
                        session.kind === "lift" ? "bg-lifting" : "bg-running"
                      )}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {session.title}
                      </p>
                      <p className="truncate text-xs font-mono tabular-nums text-muted-foreground">
                        {session.detail}
                      </p>
                    </div>
                  </div>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        {/* The key wraps: at double text on a 320 px phone the three
            names ran 7 px past the card. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-[3px] bg-lifting"
            />
            Lift
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-[3px] bg-running"
            />
            Run
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg
              viewBox="0 0 10 10"
              className="size-2.5 shrink-0"
              aria-hidden="true"
              focusable="false"
            >
              <defs>
                <clipPath id={`${clipPrefix}-legend-hybrid`}>
                  <rect width="10" height="10" rx="2.5" />
                </clipPath>
              </defs>
              <g clipPath={`url(#${clipPrefix}-legend-hybrid)`}>
                <rect width="10" height="10" className="fill-lifting" />
                <polygon points="10,0 10,10 0,10" className="fill-running" />
              </g>
            </svg>
            Both
          </span>
        </div>
        {model.hybridDays > 0 && (
          <span className="font-mono tabular-nums">
            {model.hybridDays} {model.hybridDays === 1 ? "day" : "days"} both
          </span>
        )}
      </div>
    </Card>
  );
}

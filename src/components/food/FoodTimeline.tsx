import { AnimatePresence } from "framer-motion";
import { ChevronRight, ScanBarcode } from "lucide-react";
import {
  KettlebellIcon,
  LiftIcon,
  RunIcon,
} from "@/components/icons/TroposIcons";
import MetaLine from "@/components/ui/MetaLine";
import { Button } from "@/components/ui/Button";
import { memo, useEffect, useId, useMemo, useRef } from "react";
import FoodRow, { type FoodRowGroup } from "./FoodRow";
import { ROW_LINE, ROW_PAD, ROW_PICTURE } from "./logRow";
import { MEAL_LABELS } from "./mealConstants";
import { mealSlotFor, mealLoggedAt } from "@/lib/mealSlots";
import { emptyDiaryLine, foodArtUrl } from "@/lib/foodArt";
import { track as trackFoodEvent } from "@/lib/foodAnalytics";
import type { Meal } from "@/hooks/useMeals";
import { useFoodPhotoUrls } from "@/hooks/useFoodPhotoUrls";
import { formatTimeOfDay, joinFacts } from "@/utils/formatters";
import { mealPortionCaption } from "@/lib/mealPortion";
import {
  sessionFuelCue,
  type TrainingTimelineSession,
} from "@/lib/foodTimelineSessions";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { distanceLabel } from "@/lib/runLabels";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import {
  CALORIE_UNIT,
  formatCalories,
  formatMacro,
} from "@/utils/formatNutrition";

/**
 * The day's log: one chronological timeline (newest first) under its own
 * heading and the day's calories, standing on the page (owner, 26 December
 * 2026, DESIGN_DECISIONS §14bd). It was a card with a caption that counted
 * its items; the count is still read out. A run or a workout is a quieter
 * row in the same list.
 *
 * The slot is row METADATA — auto-derived by `mealSlotFor`, shown in each
 * row's caption ("Breakfast · 08:12") and editable through the row's edit
 * sheet (the existing move-slot path with its "Moved X to Y" toast). It
 * replaced four fixed slot sections (Food6d).
 *
 * Identical portions within one slot collapse to a "×N" row. A shared
 * name alone does not make two portions interchangeable: the edit sheet
 * repeats or removes a whole recorded portion, so different nutrition or
 * item quantities stay separately editable instead of becoming an average.
 *
 * Every row carries a picture: an AI-scanned meal its own photo, and the
 * rest our drawing of what their name says (DS4). Every meal's row shares
 * FoodRow's buttons, swipe and tap.
 *
 * Food9 moved that persistence off Firebase Storage and onto the device
 * (`foodPhotoStore.ts`), so the photo source is resolved ASYNCHRONOUSLY by
 * `useFoodPhotoUrls` and never read off the meal doc. The photos builds
 * before Food9 stored on the server are deleted, and their `photoUrl` is
 * not drawn (owner, 2026-11-21; `parseMealDoc` no longer reads it). A
 * photo the retention sweep has since dropped simply resolves to nothing
 * and the row shows its drawing.
 */

/* Render-perf telemetry, throttled to once per day per user — the
   timeline succeeds FoodMealSection's per-slot probe (Food6e) as the
   Food-page list-render signal. */
function shouldEmitTimelinePerf(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const today = new Date().toISOString().slice(0, 10);
    const storageKey = `tropos-food-timeline-perf-${today}`;
    if (sessionStorage.getItem(storageKey)) return false;
    sessionStorage.setItem(storageKey, "1");
    return true;
  } catch {
    /* private-mode / disabled storage — silently skip */
    return false;
  }
}

function safeNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Only the serving's contents belong in this identity. Timestamps,
 * revision counters and record ids describe its history, not its size. */
function portionIdentity(meal: Meal): string {
  return JSON.stringify([
    safeNum(meal.totalCalories),
    safeNum(meal.totalProtein),
    safeNum(meal.totalCarbs),
    safeNum(meal.totalFat),
    (meal.items ?? []).map((item) => [
      item.name,
      item.portionSize,
      safeNum(item.calories),
      safeNum(item.protein),
      safeNum(item.carbs),
      safeNum(item.fat),
      item.fiber ?? null,
      item.sugar ?? null,
      item.sodium ?? null,
    ]),
  ]);
}

interface FoodTimelineProps {
  /** All visible meal docs for the selected day (pending deletes
   *  already filtered by the parent). */
  meals: Meal[];
  /** Completed lifts and runs on the selected day (zero extra Firestore
   *  reads — projected from the shared useTrainingFuelData subscription).
   *  Interleaved chronologically alongside meals when present. */
  sessions?: readonly TrainingTimelineSession[];
  /** Preferred distance unit for run session rows. */
  distanceUnit?: DistanceUnit;
  /** Opens the tapped workout or run detail page when provided. */
  onOpenSession?: (session: TrainingTimelineSession) => void;
  /** Stable id of the row currently swiped open (lifted so at most
   *  one row is open page-wide). */
  openRowId: string | null;
  setOpenRowId: (id: string | null) => void;
  onDelete: (mealIds: string[], foodName: string) => void;
  onEdit: (group: { id: string; foodName: string; meals: Meal[] }) => void;
  onRepeat?: (group: { id: string; foodName: string; meals: Meal[] }) => void;
  /** The day on screen is today: an empty diary says where today's meals
   *  will show rather than that a past day had none. */
  isToday?: boolean;
  /** Opens the scanner on Barcode, from an empty diary: the box's camera
   *  does not say that it reads one. Left out where there is a usual meal
   *  to log instead, and on a past day. */
  onScanBarcode?: (from: DOMRect) => void;
  /** What the log is headed: "Today’s log", "Friday’s log". */
  heading?: string;
}

/**
 * A run or a workout among the day's meals (owner, 26 December 2026,
 * DESIGN_DECISIONS §14bd): the same row, a step quieter, with its sport's
 * mark on a tint of its colour, so the food reads first. A lift was its
 * first exercise's drawing, which among pictures of food looked like one
 * more thing eaten.
 */
function TrainingSessionRow({
  session,
  fuelCue,
  distanceUnit,
  onOpen,
}: {
  session: TrainingTimelineSession;
  fuelCue: string | null;
  distanceUnit: DistanceUnit;
  onOpen?: (session: TrainingTimelineSession) => void;
}) {
  const isRun = session.kind === "run";
  const statsParts: string[] = [];
  if (isRun && session.distanceM) {
    statsParts.push(distanceLabel(session.distanceM, distanceUnit));
  }
  if (session.durationMinutes) {
    statsParts.push(`${session.durationMinutes} min`);
  }
  if (!isRun && session.exerciseCount && !session.durationMinutes) {
    statsParts.push(
      `${session.exerciseCount} ${session.exerciseCount === 1 ? "lift" : "lifts"}`
    );
  }
  if (session.calories > 0) {
    statsParts.push(`${formatCalories(session.calories)} ${CALORIE_UNIT}`);
  }
  if (session.loggedAtMs > 0) {
    statsParts.push(formatTimeOfDay(new Date(session.loggedAtMs)));
  }
  const Mark = isRun ? RunIcon : session.circuit ? KettlebellIcon : LiftIcon;

  const content = (
    <div className="flex w-full items-center gap-3 text-left">
      {/* Where a food row's picture goes above its name, so does this one:
          beside it, "Tempo run" was left 64px at double text. */}
      <div className="@container min-w-0 flex-1">
        <div className="flex items-center gap-3.5 @max-[9em]:flex-col @max-[9em]:items-start @max-[9em]:gap-2">
          <span
            aria-hidden="true"
            className={cn(
              ROW_PICTURE,
              "flex items-center justify-center",
              isRun
                ? "bg-running/13 text-running-strong"
                : "bg-lifting/13 text-lifting-strong"
            )}
          >
            <Mark className="size-[24px]" />
          </span>
          <div className="max-w-full min-w-0 flex-1">
            <p className="line-clamp-2 text-base leading-snug font-medium break-words text-foreground/85">
              {session.title}
            </p>
            <MetaLine size="xs" items={statsParts} />
            {fuelCue && (
              <p className="text-xs text-muted-foreground">{fuelCue}</p>
            )}
          </div>
        </div>
      </div>
      {onOpen && (
        <ChevronRight
          aria-hidden="true"
          className="size-[20px] shrink-0 text-muted-foreground"
        />
      )}
    </div>
  );

  if (onOpen) {
    return (
      <div data-training-timeline-row={session.kind} className={ROW_LINE}>
        <Button
          variant="ghost"
          fullWidth
          onClick={() => {
            haptic("light");
            onOpen(session);
          }}
          aria-label={`${session.title}, view session`}
          className={cn(
            ROW_PAD,
            "h-auto justify-start rounded-none font-normal"
          )}
        >
          {content}
        </Button>
      </div>
    );
  }

  return (
    <div
      data-training-timeline-row={session.kind}
      className={cn(ROW_LINE, ROW_PAD)}
    >
      {content}
    </div>
  );
}

function FoodTimeline({
  meals,
  sessions = [],
  distanceUnit = "km",
  onOpenSession,
  openRowId,
  setOpenRowId,
  onDelete,
  onEdit,
  onRepeat,
  isToday = true,
  onScanBarcode,
  heading = "Today’s log",
}: FoodTimelineProps) {
  // A serving step must copy/remove an equivalent recorded portion.
  // Include its contents in the stable key so adding/removing another
  // portion cannot make an open row switch to a different portion size.
  // Each group keeps its first log time for the timeline and caption: a
  // row of several is one meal with more servings, and its + adds one now.
  // With the newest time, a second bowl of breakfast oats added at night
  // read "Breakfast · 23:00" and jumped to the top of the day.
  const { entries, nameCounts } = useMemo(() => {
    const grouped = new Map<
      string,
      {
        id: string;
        foodName: string;
        slot: ReturnType<typeof mealSlotFor>;
        meals: Meal[];
        firstMs: number;
        totalCal: number;
        totalPro: number;
        totalCarb: number;
        totalFat: number;
      }
    >();
    for (const m of meals) {
      const slot = mealSlotFor(m);
      const nameKey = (m.foodName || "Meal").toLowerCase().trim();
      const key = `${slot}-${nameKey}-${portionIdentity(m)}`;
      const loggedMs = mealLoggedAt(m.createdAt)?.getTime() ?? 0;
      const existing = grouped.get(key);
      if (existing) {
        existing.meals.push(m);
        if (
          loggedMs > 0 &&
          (existing.firstMs === 0 || loggedMs < existing.firstMs)
        )
          existing.firstMs = loggedMs;
        existing.totalCal += safeNum(m.totalCalories);
        existing.totalPro += safeNum(m.totalProtein);
        existing.totalCarb += safeNum(m.totalCarbs);
        existing.totalFat += safeNum(m.totalFat);
      } else {
        grouped.set(key, {
          id: key,
          foodName: m.foodName || "Meal",
          slot,
          meals: [m],
          firstMs: loggedMs,
          totalCal: safeNum(m.totalCalories),
          totalPro: safeNum(m.totalProtein),
          totalCarb: safeNum(m.totalCarbs),
          totalFat: safeNum(m.totalFat),
        });
      }
    }
    // Newest first; entries with no readable timestamp sink to the bottom.
    const sorted = Array.from(grouped.values()).sort(
      (a, b) => b.firstMs - a.firstMs
    );
    const counts = new Map<string, number>();
    for (const group of sorted) {
      const name = group.foodName.toLowerCase().trim();
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return { entries: sorted, nameCounts: counts };
  }, [meals]);

  /* Identical portions can mix text logs and scanned meals. Resolve every
     member so the row can use the first portion that actually has a local
     photo. Hooks must run before the empty-list early return. */
  const photoCandidateIds = useMemo(
    () => entries.flatMap((g) => g.meals.map((meal) => meal.id)),
    [entries]
  );
  const localPhotoUrls = useFoodPhotoUrls(photoCandidateIds);
  const headingId = useId();
  /* The device's photo is the only one: a meal document names none. */
  const photoSrcOf = (group: (typeof entries)[number]) =>
    group.meals.map((meal) => localPhotoUrls[meal.id]).find(Boolean);

  /* Same render-timing shape as the FoodMealSection probe it replaces —
     see that pattern's rationale in the Food6e lock. */
  // eslint-disable-next-line react-hooks/purity
  const renderStartRef = useRef<number>(performance.now());
  useEffect(() => {
    const elapsed = performance.now() - renderStartRef.current;
    renderStartRef.current = performance.now();
    if (shouldEmitTimelinePerf()) {
      trackFoodEvent("food_timeline_perf", {
        itemCount: entries.length,
        renderDurationMs: Math.round(elapsed),
      });
    }
  });

  const emptyMealsNotice = (
    <div
      data-food-diary-empty=""
      className="flex flex-wrap items-center gap-x-3.5 gap-y-3 py-3"
    >
      <img
        src={foodArtUrl("plate")}
        alt=""
        aria-hidden="true"
        decoding="async"
        draggable={false}
        className={cn(
          ROW_PICTURE,
          "bg-card object-contain p-0.5 opacity-60 grayscale"
        )}
      />
      <p className="min-w-[6.5rem] flex-1 text-sm text-muted-foreground">
        {emptyDiaryLine(isToday)}
      </p>
      {/* On the row, so the water under it stays where it was; at larger
          text it takes a line of its own. */}
      {onScanBarcode && (
        <Button
          variant="secondary"
          leftIcon={<ScanBarcode className="size-4" />}
          onClick={(e) =>
            onScanBarcode(e.currentTarget.getBoundingClientRect())
          }
        >
          Scan a barcode
        </Button>
      )}
    </div>
  );

  type TimelineNode =
    | { kind: "meal"; sortMs: number; group: (typeof entries)[number] }
    | { kind: "session"; sortMs: number; session: TrainingTimelineSession };

  const timelineNodes: TimelineNode[] = [
    ...entries.map((group) => ({
      kind: "meal" as const,
      sortMs: group.firstMs,
      group,
    })),
    ...sessions.map((session) => ({
      kind: "session" as const,
      sortMs: session.loggedAtMs,
      session,
    })),
  ].sort((a, b) => b.sortMs - a.sortMs);

  /* How many things the day holds, for a reader: the eye has the list. */
  const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
  const sports = sessions.map((s) => s.kind);
  const lifts = sports.filter((kind) => kind === "lift").length;
  const holds = [
    entries.length > 0 && count(entries.length, "item"),
    lifts > 0 && count(lifts, "lift"),
    sports.length > lifts && count(sports.length - lifts, "run"),
  ].filter(Boolean);
  const eaten = entries.reduce((sum, group) => sum + group.totalCal, 0);

  return (
    <section aria-labelledby={headingId}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id={headingId} className="text-h3 font-bold">
          {heading}
          {holds.length > 0 && (
            <span className="sr-only">, {holds.join(", ")}</span>
          )}
        </h2>
        {entries.length > 0 && (
          <p className="text-sm text-muted-foreground">
            <span className="font-mono tabular-nums font-semibold text-foreground">
              {formatCalories(eaten)}
            </span>{" "}
            {CALORIE_UNIT}
          </p>
        )}
      </div>

      {/* Out to the screen's edges, where the rows put the gutter back. No
          `layout`: the rows fold their own height when one is deleted. */}
      <div className="-mx-[16px]">
        {/* One presence for the list, so a deleted meal's row folds away
            and the rows below slide up into its place (Pol1). Not on the
            first paint: the day's rows are simply there. */}
        <AnimatePresence initial={false}>
          {timelineNodes.map((node) => {
            if (node.kind === "session") {
              const fuelCue = sessionFuelCue(node.session, meals, isToday);
              return (
                <TrainingSessionRow
                  key={`session-${node.session.kind}-${node.session.id}`}
                  session={node.session}
                  fuelCue={fuelCue}
                  distanceUnit={distanceUnit}
                  onOpen={onOpenSession}
                />
              );
            }
            const { group } = node;
            // Rows with the same name read alike, so the portion's
            // details name each one: after the row's own words in the
            // row's name, and in its Delete label.
            const accessibleFoodName =
              (nameCounts.get(group.foodName.toLowerCase().trim()) ?? 0) > 1
                ? [
                    group.foodName,
                    MEAL_LABELS[group.slot],
                    `${formatCalories(group.totalCal)} ${CALORIE_UNIT}`,
                    `${group.meals.length} ${group.meals.length === 1 ? "serving" : "servings"}`,
                    `${formatMacro(group.totalPro)} g protein`,
                    `${formatMacro(group.totalCarb)} g carbs`,
                    `${formatMacro(group.totalFat)} g fat`,
                    ...(group.meals[0].items ?? []).map((item) =>
                      [
                        item.name,
                        item.portionSize ? `(${item.portionSize})` : "",
                      ]
                        .filter(Boolean)
                        .join(" ")
                    ),
                  ]
                    .filter(Boolean)
                    .join(", ")
                : undefined;
            /* One meal's portion, on a row of one meal. A row of several
               says their total in its pill ("2 servings"), so a caption of
               one of them ("1 serving") under it said a second, smaller
               count (owner's recording, 29 November 2026). */
            const portionCaption =
              group.meals.length === 1
                ? mealPortionCaption(group.meals[0])
                : null;
            const rowGroup: FoodRowGroup = {
              id: group.id,
              foodName: group.foodName,
              items: group.meals.flatMap((m) => m.items ?? []),
              count: group.meals.length,
              totalCal: group.totalCal,
              totalPro: group.totalPro,
              totalCarb: group.totalCarb,
              totalFat: group.totalFat,
              // Food6 ci7: only USER edits flip the pill (userEditCount,
              // not revisionCount — AI refinement doesn't count).
              wasEdited: group.meals.some((m) => (m.userEditCount ?? 0) > 0),
            };
            return (
              <FoodRow
                key={group.id}
                group={rowGroup}
                accessibleFoodName={accessibleFoodName}
                photoSrc={photoSrcOf(group)}
                subLabel={
                  /* The portion leads ("1.5 servings · Lunch · 13:17"): a
                     wrong serving is spotted from the diary or not at all.
                     A grouped row's total is its pill. */
                  joinFacts([
                    portionCaption,
                    MEAL_LABELS[group.slot],
                    group.firstMs > 0 &&
                      formatTimeOfDay(new Date(group.firstMs)),
                  ])
                }
                isOpen={openRowId === group.id}
                onOpenChange={(open) => setOpenRowId(open ? group.id : null)}
                onDelete={() =>
                  onDelete(
                    group.meals.map((m) => m.id),
                    group.foodName
                  )
                }
                onEdit={() => {
                  setOpenRowId(null);
                  onEdit({
                    id: group.id,
                    foodName: group.foodName,
                    meals: group.meals,
                  });
                }}
                onRepeat={
                  onRepeat
                    ? () => {
                        setOpenRowId(null);
                        onRepeat({
                          id: group.id,
                          foodName: group.foodName,
                          meals: group.meals,
                        });
                      }
                    : undefined
                }
              />
            );
          })}
        </AnimatePresence>
      </div>
      {/* An empty day is a row, not the hexagon "nothing yet" block, which is
          for no results and errors (DS4, DESIGN_GUIDE §0 rule 11): the plate
          a meal without a name of its own is drawn with, greyed, and where
          the day's meals will show. */}
      {entries.length === 0 && emptyMealsNotice}
    </section>
  );
}

/* Memoised: Food draws again on every letter typed in its box, and this
   changes only with the day's data. */
export default memo(FoodTimeline);

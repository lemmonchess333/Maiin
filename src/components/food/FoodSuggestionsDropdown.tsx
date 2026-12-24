import {
  useEffect,
  useRef,
  type Ref,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import IconButton from "@/components/ui/IconButton";
import { Button } from "@/components/ui/Button";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  PenLine,
  Star,
  Pencil,
} from "lucide-react";
import { foodArtKindFor, foodArtUrl } from "@/lib/foodArt";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import SectionLabel from "@/components/ui/SectionLabel";
import type { FoodSuggestion } from "@/lib/nlFoodParser";
import type { QuickAddItem } from "@/lib/quickAddOrder";
import type { FoodKind, RecipeData } from "@/lib/recipeMath";
import type { AthleteMicroKey } from "@/lib/microTargets";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { OFF_CREDIT } from "@/lib/offNutrition";

/* Long-press gesture constants — moved verbatim from the retired
   FoodQuickAddRow (wave2 D). Rationale unchanged: */
/** Long-press fires after this many ms held without moving. iOS
 *  text-selection callout starts ~500ms; we match so the gesture
 *  feels native. */
const LONG_PRESS_MS = 500;
/** Touch drift (px) that cancels a pending long-press — fingers
 *  rarely stay perfectly still. 10px is comfortably below the scroll
 *  threshold and above accidental jitter. */
const TOUCH_MOVE_CANCEL_PX = 10;
/** Window after a long-press where the trailing `click` event from
 *  finger-lift is swallowed. iOS Safari synthesises a click on
 *  touchend even when the long-press fired its own action, which
 *  without this guard would double-trigger (log meal AND open
 *  remove sheet). It counts from the lift, not from when the press
 *  fired: a finger held on past 500 ms would otherwise lift after the
 *  window closed and log the food it had just removed. */
const GHOST_CLICK_SUPPRESS_MS = 400;

/**
 * What tapping a row does, said in the row.
 *
 * Four outcomes hide behind rows that look alike, verified against
 * Food.tsx's handlers rather than assumed:
 *   handleSuggestionSelect  writes the name into the input   -> Select
 *   handleQuickMealAdd      saves a meal there and then      -> Log
 *     ...unless `item.example`, which fills the input instead -> Select
 *   handlePantrySelect      saves a meal there and then      -> Log
 *   handleOFFSelect         opens ServingSizeDrawer          -> Choose portion
 *
 * A pantry row and a local-DB row are visually identical and do
 * opposite things — one commits a meal, one only types for you — so
 * the verb is the whole point. A row that logs says "Log" in the food
 * orange (`text-nutrition-strong`, its AA step for small text): logging
 * food is orange wherever it appears (Food10, Polish3 call 3), and grey
 * beside a pencil it read as a caption rather than what the tap does.
 * "Select" only fills the box and "Choose portion" opens a sheet, so they
 * stay in the row's grey. It is a
 * label on a row that is already the control, not a second control; on a
 * row that logs it stands at the row's end, where the thumb expects an add.
 *
 * The rows carry an explicit `min-h-11`. Single-line at `py-2.5` they
 * measured ~40px — under the 44px Tropos target — and the second line
 * these labels ride on lifts them past it as a side effect. A floor
 * stated in the class list is the guarantee; an emergent one lasts
 * until someone shortens the content.
 */
function RowAction({ verb }: { verb: "Log" | "Select" | "Choose portion" }) {
  return (
    <span
      className={cn(
        "text-micro",
        verb === "Log"
          ? "shrink-0 rounded-full bg-nutrition/10 px-2.5 py-1 font-semibold text-nutrition-strong"
          : "font-medium text-muted-foreground"
      )}
    >
      {verb}
    </span>
  );
}

/** Subset of FoodFavourite used by the typeahead pantry section.
 *  Only the fields the dropdown needs to display + hand back to the
 *  parent on selection — no need to pull the full Firestore doc
 *  shape through the dropdown's contract. */
export interface PantrySuggestion {
  id: string;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
  sodium?: number;
  micros?: Partial<Record<AthleteMicroKey, number>>;
  servingSize: string;
  useCount: number;
  source: "manual" | "photo" | "barcode" | "search" | "nl";
  kind?: FoodKind;
  recipe?: RecipeData;
}

export interface OFFResult {
  name: string;
  brand: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
  sodium?: number;
  micros?: import("@/hooks/useMeals").MealMicros;
  servingSize: string;
  /** F2: signal from the OFF mapper that a real serving size was
   *  available ('high') vs the fall-back per-100g default ('low').
   *  Drives the "Per-100g data only · Confirm serving size" banner
   *  in ServingSizeDrawer so the user knows the macro numbers are
   *  per 100g, not per actual serving. Optional for back-compat
   *  with existing fixtures. */
  unitConfidence?: "high" | "low";
}

/** Empty-query mode payload (wave2 D). Non-null ONLY while the input is
 *  focused and empty — the parent owns that decision. The dropdown then
 *  renders the user's Quick Add items as instant-add rows (the replacement
 *  for the retired FoodQuickAddRow chip strip). `asExamples` keeps the
 *  cold-start distinction: when the items are only seeded defaults rather
 *  than the user's own history, the section is framed as examples. */
export interface QuickAddSection {
  items: QuickAddItem[];
  asExamples: boolean;
  /** Lowercased food name of the meal currently being saved — when
   *  non-null every row is dimmed + disabled to prevent concurrent saves
   *  (same contract as the old chip strip). */
  adding: string | null;
  onAdd: (item: QuickAddItem) => void;
  onEditPortion?: (item: QuickAddItem) => void;
  /** Opens the rest of the ranked list (up to fifteen). Present only
   *  while there is more to show; the rows already shown keep their
   *  places. */
  onShowMore?: () => void;
  /** Long-press remove for favourite-backed rows — preserved from the
   *  chip strip. Only rows with a `favouriteId` arm the gesture. */
  onRemove?: (favouriteId: string, name: string) => void;
}

/** The online search's failure for the words as typed: it failed, or it is
 *  being tried again. */
export type OffFailure = "failed" | "retrying";

interface FoodSuggestionsDropdownProps {
  suggestions: FoodSuggestion[];
  offResults: OFFResult[];
  /** Non-null = render the empty-query Quick Add section. */
  quickAdd?: QuickAddSection | null;
  /** F2d PR 4: matches from the user's own pantry (favourites). Renders
   *  at the TOP of the dropdown above local DB + OFF — when the user
   *  types a food they've eaten before, the one-tap log lands first.
   *  Header is omitted entirely when the array is empty. */
  pantryResults: PantrySuggestion[];
  /** True only when the OFF API completed with zero matches AND
   *  there are also no local suggestions. Drives the "No matches"
   *  fallback row that surfaces the manual-log escape hatch. */
  offEmpty: boolean;
  /** The online search failed. A line under the foods the phone found,
   *  with Retry; with none found Food says it in a toast instead. */
  offFailure?: OffFailure | null;
  onRetryOff?: () => void;
  /** Null when offSearchQuery hasn't been computed yet (initial
   *  render after focus). The "no matches" fallback only fires
   *  when this is set so we don't briefly flash it during the
   *  parse → fetch → render gap. */
  offSearchQuery: string | null;
  onSelectSuggestion: (s: FoodSuggestion) => void;
  onSelectOff: (food: OFFResult) => void;
  onSelectPantry: (p: PantrySuggestion) => void;
  onEditPantryPortion?: (p: PantrySuggestion) => void;
  onOpenMyFoods?: () => void;
  onLogManually: () => void;
  ref?: Ref<HTMLDivElement>;
}

/**
 * Suggestions dropdown that surfaces under the NL food input.
 * Three render branches, in priority order:
 *
 *   1. Local FOOD_DB matches (`suggestions`) — fast, free, exact.
 *   2. OpenFoodFacts results (`offResults`) — remote, branded foods.
 *   3. "No matches found" + manual-log escape — only when both of
 *      the above came back empty AND we know we attempted an OFF
 *      fetch (`offSearchQuery !== null && offEmpty`).
 *
 * The parent owns `suggestionsRef` because it uses the same handle
 * for outside-click detection; we accept it via forwardRef so the
 * parent's click-outside logic still resolves the dropdown's
 * bounding box.
 *
 * Extracted from src/pages/Food.tsx (PR follow-up). Keeps Food.tsx
 * shorter and the dropdown markup independently testable.
 */
function FoodSuggestionsDropdown({
  suggestions,
  offResults,
  quickAdd = null,
  pantryResults,
  offEmpty,
  offFailure = null,
  onRetryOff,
  offSearchQuery,
  onSelectSuggestion,
  onSelectOff,
  onSelectPantry,
  onEditPantryPortion,
  onOpenMyFoods,
  onLogManually,
  ref,
}: FoodSuggestionsDropdownProps) {
  /* Long-press gesture state for the Quick Add rows — moved verbatim from
     the retired FoodQuickAddRow. Refs (not state) so a long-press trigger
     doesn't re-render the list and tear down the timers mid-press. One
     finger at a time, so a single shared timer set is correct. */
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressNextClickRef = useRef<boolean>(false);
  const ghostClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);
  /** Stops listening for the lift of a press that has fired. The row it
   *  started on is hidden the moment it fires, so its own pointerup never
   *  comes; the lift is heard on the window instead. */
  const stopWaitingForLiftRef = useRef<(() => void) | null>(null);

  // Nothing fires, and nothing listens, once the dropdown has closed.
  useEffect(
    () => () => {
      if (longPressTimerRef.current !== null)
        clearTimeout(longPressTimerRef.current);
      if (ghostClickTimerRef.current !== null)
        clearTimeout(ghostClickTimerRef.current);
      stopWaitingForLiftRef.current?.();
    },
    []
  );

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const armGhostClickSuppress = () => {
    suppressNextClickRef.current = true;
    if (ghostClickTimerRef.current !== null) {
      clearTimeout(ghostClickTimerRef.current);
    }
    ghostClickTimerRef.current = setTimeout(() => {
      suppressNextClickRef.current = false;
      ghostClickTimerRef.current = null;
    }, GHOST_CLICK_SUPPRESS_MS);
  };

  /** Swallow the click now, and again for a while from the lift. */
  const suppressUntilAfterLift = () => {
    armGhostClickSuppress();
    stopWaitingForLiftRef.current?.();
    const onLift = () => {
      stop();
      armGhostClickSuppress();
    };
    const stop = () => {
      window.removeEventListener("pointerup", onLift, true);
      window.removeEventListener("pointercancel", onLift, true);
      stopWaitingForLiftRef.current = null;
    };
    window.addEventListener("pointerup", onLift, true);
    window.addEventListener("pointercancel", onLift, true);
    stopWaitingForLiftRef.current = stop;
  };

  const beginPress = (
    e: ReactPointerEvent<HTMLButtonElement>,
    item: QuickAddItem
  ) => {
    // Only arm the timer for rows that CAN be removed.
    if (!item.favouriteId || !quickAdd?.onRemove) return;
    pressStartRef.current = { x: e.clientX, y: e.clientY };
    clearLongPressTimer();
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      suppressUntilAfterLift();
      haptic("medium");
      quickAdd.onRemove!(item.favouriteId!, item.name);
    }, LONG_PRESS_MS);
  };

  const movePress = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const start = pressStartRef.current;
    if (!start || longPressTimerRef.current === null) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (dx * dx + dy * dy > TOUCH_MOVE_CANCEL_PX * TOUCH_MOVE_CANCEL_PX) {
      clearLongPressTimer();
    }
  };

  const endPress = () => {
    clearLongPressTimer();
    pressStartRef.current = null;
  };

  const handleQuickAddClick = (item: QuickAddItem) => {
    // Ghost-click suppression — see GHOST_CLICK_SUPPRESS_MS.
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    haptic();
    quickAdd?.onAdd(item);
  };

  return (
    <div
      ref={ref}
      className="absolute z-20 left-0 right-0 mt-1 bg-card border border-transparent dark:border-border rounded-xl elevated-shadow overflow-hidden pb-1 max-h-80 overflow-y-auto"
    >
      {quickAdd && quickAdd.items.length > 0 && (
        <div>
          {/* Empty-focus Log again section (wave2 D named it Quick Add) —
              the user's instant repeat-log items, shown while the input
              is focused + empty. Its heading was "Quick add" until Trim1
              call 4: the list's last row is the by-number form, which
              Mob2 (call 4) also named Quick add, so one list said it of
              two things. The row keeps the name the other apps use.
              Tap = instant log (same semantics as the old chip strip:
              haptic, instant save via the parent's handler, no portion
              drawer). Long-press on a favourite-backed row = remove.
              Cold-start accounts whose items are only seeded defaults get
              the same rows framed as EXAMPLES, not as their own history. */}
          <div className="px-4 pt-2 pb-1 flex items-center gap-1.5">
            {!quickAdd.asExamples && (
              <Star
                aria-hidden="true"
                className="size-3 text-muted-foreground"
              />
            )}
            <SectionLabel as="span" tier="section">
              {quickAdd.asExamples ? "Examples" : "Log again"}
            </SectionLabel>
          </div>
          {quickAdd.items.map((item) => (
            <div
              key={item.key}
              className="@container flex items-center border-b border-border/30 last:border-0"
            >
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onPointerDown={(e) => beginPress(e, item)}
                onPointerMove={movePress}
                onPointerUp={endPress}
                onPointerCancel={endPress}
                onPointerLeave={endPress}
                onContextMenu={(e: ReactMouseEvent<HTMLButtonElement>) => {
                  // Desktop right-click + iOS long-press both fire
                  // contextmenu; suppressing it lets our pointer-based
                  // long-press own the gesture without the browser also
                  // opening its native menu.
                  if (item.favouriteId) e.preventDefault();
                }}
                onClick={() => handleQuickAddClick(item)}
                disabled={quickAdd.adding !== null}
                style={{
                  // iOS text-selection callout suppression — a held row
                  // would otherwise pop Copy / Look Up over our remove flow.
                  WebkitTouchCallout: "none",
                  WebkitUserSelect: "none",
                  userSelect: "none",
                }}
                className={cn(
                  "flex min-h-11 min-w-0 flex-1 items-center gap-3 py-2 pl-4 pr-1 text-left transition-colors hover:bg-muted/80 @max-[14em]:flex-col @max-[14em]:items-start @max-[14em]:gap-1.5",
                  quickAdd.adding !== null && "opacity-60 cursor-not-allowed"
                )}
              >
                {/* The diary's own drawing of the food (`FoodRow`), so the
                    same meal looks the same in both places. */}
                <img
                  src={foodArtUrl(foodArtKindFor([item.name]))}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  draggable={false}
                  className="pointer-events-none size-10 shrink-0 select-none rounded-lg bg-muted object-contain p-0.5 @max-[14em]:hidden"
                />
                <span className="min-w-0 flex-1 break-words text-sm font-medium text-foreground @max-[14em]:w-full">
                  {item.name}{" "}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {item.kind === "recipe" || item.recipe
                      ? `Recipe · ${item.portionSize}`
                      : item.portionSize}{" "}
                    ·{" "}
                    <span className="whitespace-nowrap font-mono tabular-nums">
                      {item.cal} {CALORIE_UNIT}
                    </span>
                  </span>
                </span>{" "}
                <RowAction verb={item.example ? "Select" : "Log"} />
              </button>
              {quickAdd.onEditPortion && !item.example && (
                <IconButton
                  aria-label={`Change portion for ${item.name}`}
                  disabled={quickAdd.adding !== null}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    haptic("light");
                    quickAdd.onEditPortion?.(item);
                  }}
                  icon={<Pencil className="size-4" />}
                />
              )}
            </div>
          ))}
          {/* More foods you eat, ranked as the five above are. Typing a
              few letters still reaches the whole pantry; this is for the
              sixth to fifteenth, which had no way in without typing. */}
          {quickAdd.onShowMore && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                haptic();
                quickAdd.onShowMore?.();
              }}
              disabled={quickAdd.adding !== null}
              className="w-full min-h-11 px-4 py-2.5 text-left hover:bg-muted/80 transition-colors flex items-center gap-1 border-b border-border/30 text-sm font-medium text-foreground disabled:opacity-60"
            >
              More
              <ChevronDown
                aria-hidden="true"
                className="size-3.5 text-muted-foreground"
              />
            </button>
          )}
          {onOpenMyFoods && (
            <Button
              variant="ghost"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                haptic();
                onOpenMyFoods();
              }}
              disabled={quickAdd.adding !== null}
              className="w-full justify-start rounded-none min-h-11 px-4 py-2.5 text-left font-normal border-b border-border/30 gap-3"
            >
              <BookOpen
                aria-hidden="true"
                className="size-4 shrink-0 text-nutrition-strong"
              />
              <span className="min-w-0 flex-1 break-words text-sm font-medium text-foreground">
                My foods &amp; recipes{" "}
                <span className="block text-micro font-normal text-muted-foreground">
                  Custom foods and multi-ingredient recipes
                </span>
              </span>
            </Button>
          )}
          {/* Quick add by number: calories and macros, no name needed. It
              is named here because the composer's pencil, the only other
              way to the same form outside a search with no matches, read
              as decoration (Mob2). MacroFactor, MyFitnessPal, Lifesum and
              Life Reset all label it. */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              haptic();
              onLogManually();
            }}
            disabled={quickAdd.adding !== null}
            className="w-full min-h-11 px-4 py-2.5 text-left hover:bg-muted/80 transition-colors flex items-center gap-3 disabled:opacity-60"
          >
            <PenLine
              aria-hidden="true"
              className="size-4 shrink-0 text-nutrition-strong"
            />
            <span className="min-w-0 flex-1 break-words text-sm font-medium text-foreground">
              Quick add{" "}
              <span className="block text-micro font-normal text-muted-foreground">
                Calories and macros, no name needed
              </span>
            </span>
          </button>
        </div>
      )}
      {pantryResults.length > 0 && (
        <div>
          {/* Section header — only renders when there are matches.
              The header sits inline (not as a sticky banner) so the
              dropdown stays scannable as one continuous list when
              local DB + OFF results follow. */}
          <div className="px-4 pt-2 pb-1 flex items-center gap-1.5">
            <Star aria-hidden="true" className="size-3 text-achievement" />
            <SectionLabel as="span" tier="section">
              Your pantry
            </SectionLabel>
          </div>
          {pantryResults.map((p) => (
            <div
              key={`pantry-${p.id}`}
              className="@container ds-cv-food-row flex items-center border-b border-border/30 last:border-0"
            >
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  haptic("light");
                  onSelectPantry(p);
                }}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-3 py-2 pl-4 pr-1 text-left transition-colors hover:bg-muted/80 @max-[14em]:flex-col @max-[14em]:items-start @max-[14em]:gap-1.5"
              >
                <img
                  src={foodArtUrl(foodArtKindFor([p.name]))}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  draggable={false}
                  className="pointer-events-none size-10 shrink-0 select-none rounded-lg bg-muted object-contain p-0.5 @max-[14em]:hidden"
                />
                <span className="min-w-0 flex-1 break-words text-sm font-medium text-foreground @max-[14em]:w-full">
                  {p.name}{" "}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {p.kind === "recipe" || p.recipe
                      ? `Recipe · ${p.servingSize}`
                      : p.servingSize}
                  </span>{" "}
                  <span className="block text-xs font-normal text-muted-foreground font-mono tabular-nums">
                    {Math.round(p.calories)} {CALORIE_UNIT} · P{" "}
                    {Math.round(p.protein)}g · C {Math.round(p.carbs)}g · F{" "}
                    {Math.round(p.fat)}g
                  </span>
                </span>{" "}
                <RowAction verb="Log" />
              </button>
              {onEditPantryPortion && (
                <IconButton
                  aria-label={`Change portion for ${p.name}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    haptic("light");
                    onEditPantryPortion(p);
                  }}
                  icon={<Pencil className="size-4" />}
                />
              )}
            </div>
          ))}
        </div>
      )}
      {suggestions.length > 0 && (
        <div>
          {suggestions.map((s, i) => (
            <button
              type="button"
              key={`ai-${i}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                haptic("light");
                onSelectSuggestion(s);
              }}
              className="ds-cv-food-row w-full min-h-11 px-4 py-2.5 text-left hover:bg-muted/80 transition-colors flex flex-col items-start gap-2 border-b border-border/30 last:border-0"
            >
              <span className="w-full min-w-0 break-words text-sm font-medium text-foreground">
                {s.name}
                <span className="block text-micro text-muted-foreground font-normal">
                  {s.serving} · <RowAction verb="Select" />
                </span>
              </span>
              <span className="w-full min-w-0 break-words text-xs text-muted-foreground font-mono tabular-nums">
                {/* Label-space matches the OFF row below ("P 30g") — this
                    row read "P30g" eight lines above its sibling's
                    spaced form. Gram UNIT stays unspaced (house style,
                    MacroColumn's rationale). */}
                {s.calories} {CALORIE_UNIT} · P {s.protein}g · C {s.carbs}g · F{" "}
                {s.fat}g
              </span>
            </button>
          ))}
        </div>
      )}
      {offResults.length > 0 && (
        <div>
          {offResults.map((food, i) => (
            <button
              type="button"
              key={`off-${i}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                haptic("light");
                onSelectOff(food);
              }}
              className="ds-cv-food-row w-full text-left px-4 py-3 hover:bg-muted/50 transition-colors border-b border-border/30 last:border-0"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">
                    {food.name}
                  </p>
                  {food.brand && (
                    <p className="text-xs text-muted-foreground truncate">
                      {food.brand}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-xs text-muted-foreground">
                    {/* `text-nutrition-strong`, the theme-aware AA step for
                        orange text on a card — not `text-orange-500`, which
                        is raw Tailwind palette (#ff6900) and not a Tropos
                        token at all. Found in the same sweep as the streak
                        flames: a palette CLASS carries no hex, so the
                        hex-literal lint cannot see it. tokens.css is
                        explicit that calorie/macro context belongs to
                        --nutrition, never the generic warm ramp. */}
                    <span className="text-nutrition-strong font-medium font-mono tabular-nums">
                      {food.calories} {CALORIE_UNIT}
                    </span>
                    <span>&middot;</span>
                    <span className="font-mono tabular-nums">
                      P {food.protein}g
                    </span>
                    <span className="font-mono tabular-nums">
                      C {food.carbs}g
                    </span>
                    <span className="font-mono tabular-nums">
                      F {food.fat}g
                    </span>
                    {food.unitConfidence === "low" ? (
                      // OFF omitted a serving_size, so the macros above are
                      // per-100g and the ServingSizeDrawer will ask on select.
                      // Surface the reason inline so the follow-up isn't a
                      // surprise. text-warning-strong = "needs your input", tokenized.
                      <span className="text-xs text-warning-strong font-medium">
                        serving size needed
                      </span>
                    ) : (
                      <span className="text-xs">per {food.servingSize}</span>
                    )}
                  </div>
                </div>
                {/* Was a Plus icon, which read as "log this" when the
                    tap actually opens ServingSizeDrawer — the one row
                    whose affordance pointed at the wrong outcome. */}
                <span className="shrink-0 mt-1 flex items-center gap-0.5">
                  <RowAction verb="Choose portion" />
                  <ChevronRight
                    aria-hidden="true"
                    className="size-3.5 text-muted-foreground"
                  />
                </span>
              </div>
            </button>
          ))}
          {/* These rows are Open Food Facts' data, whose licence (ODbL)
              asks for a credit wherever it is shown. */}
          <p className="px-4 py-2 text-micro text-muted-foreground">
            {OFF_CREDIT}
          </p>
        </div>
      )}
      {offFailure && (pantryResults.length > 0 || suggestions.length > 0) && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-x-2 pl-4 pr-1"
        >
          <span className="py-2 text-xs text-muted-foreground">
            {offFailure === "retrying"
              ? "Searching online…"
              : "Couldn’t search online for more."}
          </span>
          {onRetryOff && (
            <Button
              variant="ghost"
              disabled={offFailure === "retrying"}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                haptic("light");
                onRetryOff();
              }}
            >
              Retry
            </Button>
          )}
        </div>
      )}
      {suggestions.length === 0 &&
        offResults.length === 0 &&
        offEmpty &&
        offSearchQuery !== null && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onLogManually}
            className="w-full px-4 py-3 text-left hover:bg-muted/50 transition-colors flex items-center justify-between gap-2"
          >
            <span className="text-sm text-muted-foreground">
              No matches found
            </span>
            <span className="text-xs font-medium text-nutrition-strong">
              Log manually
            </span>
          </button>
        )}
    </div>
  );
}

export default FoodSuggestionsDropdown;

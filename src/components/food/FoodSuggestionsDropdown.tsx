import {
  useEffect,
  useRef,
  type Ref,
  type HTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Button } from "@/components/ui/Button";
import {
  ArrowUpLeft,
  BookOpen,
  ChevronDown,
  ChevronRight,
  PenLine,
  Plus,
  Search,
} from "lucide-react";
import { foodArtKindFor, foodArtUrl } from "@/lib/foodArt";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import type { FoodSuggestion } from "@/lib/nlFoodParser";
import type { QuickAddItem } from "@/lib/quickAddOrder";
import type { FoodKind, RecipeData } from "@/lib/recipeMath";
import type { AthleteMicroKey } from "@/lib/microTargets";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import { OFF_CREDIT } from "@/lib/offNutrition";
import { OFF_SEARCH_TROUBLE } from "@/lib/offSearch";
import { joinFacts } from "@/utils/formatters";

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

/* A result's own line under it starts at its words: 16px of margin, the
   picture and the gap after it. */
const RESULT_LINE = "row-divider [--row-start:calc(16px+3.5rem)]";

/** The pressable part of a result: tall enough to hit, short enough that
 *  five show over the keyboard. */
const RESULT_ROW =
  "flex min-h-[3.75rem] w-full min-w-0 flex-1 items-center gap-3 py-2 pl-4 text-left transition-colors disabled:opacity-60 @max-[14em]:flex-col @max-[14em]:items-start @max-[14em]:gap-1.5";

/** Said once under a list whose rows log: the rest of the row is a button
 *  too, and looks like words. */
const AMOUNT_HINT = (
  <p className="px-4 py-2 text-center text-xs text-muted-foreground">
    Tap a food to change how much
  </p>
);

/** The list's two groups, named in the row's grey. */
const GROUP_NAME = "px-4 pt-3 pb-1 text-sm font-semibold text-muted-foreground";

/**
 * One food in the list, the same whichever source it came from: the
 * diary's own drawing of it, its name, then one line with the portion, its
 * calories and its protein.
 *
 * What a tap does is told by the row's end (owner, 26 December 2026,
 * DESIGN_DECISIONS §14bd), and read out:
 *
 *  - `onLog`: "+ Log", a button of its own in the food orange, saves the
 *    portion shown, there and then. The row beside it changes how much.
 *  - a chevron: the row opens how much, and nothing is saved yet.
 *  - an arrow into the box (`fills`): the row only finishes the words.
 *
 * The four used to be one-word labels on rows that looked alike, with a
 * pencil beside some, and a tap on a saved food logged it unseen.
 */
function ResultRow({
  name,
  facts,
  note,
  outcome,
  fills = false,
  onOpen,
  onLog,
  disabled = false,
  press,
  offscreen = true,
}: {
  name: string;
  facts: (string | false | null | undefined)[];
  /** What the row still needs from the person. */
  note?: string;
  /** What a tap on the row does, for a reader. */
  outcome?: string;
  fills?: boolean;
  /** Left out where the words are only read back and "+ Log" is the one
   *  thing to do. */
  onOpen?: () => void;
  onLog?: () => void;
  disabled?: boolean;
  /** A held press on the row (removing a saved food). */
  press?: HTMLAttributes<HTMLElement>;
  /** Skip drawing it while it is scrolled away: a search has many. */
  offscreen?: boolean;
}) {
  const End = fills ? ArrowUpLeft : ChevronRight;
  const Row = onOpen ? "button" : "div";
  return (
    <div
      className={cn("@container", offscreen && "ds-cv-food-row", RESULT_LINE)}
    >
      {/* The Log button goes under the food once its name needs the width. */}
      <div className="flex items-center @max-[16em]:flex-col @max-[16em]:items-end">
        <Row
          {...(onOpen && {
            type: "button",
            onMouseDown: (e: ReactMouseEvent) => e.preventDefault(),
            disabled,
            ...press,
            onClick: onOpen,
          })}
          className={cn(
            RESULT_ROW,
            onOpen && "hover:bg-muted/80",
            onLog ? "pr-2" : "pr-4"
          )}
        >
          <img
            src={foodArtUrl(foodArtKindFor([name]))}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
            className="pointer-events-none size-11 shrink-0 select-none rounded-lg bg-muted object-contain p-0.5 @max-[14em]:hidden"
          />
          <span className="min-w-0 flex-1 text-base leading-snug font-semibold text-foreground @max-[14em]:w-full">
            <span className="line-clamp-2 break-words">{name}</span>{" "}
            <span className="block break-words text-xs font-normal text-muted-foreground">
              {joinFacts(facts)}
            </span>
            {note && (
              <span className="block text-xs font-medium text-warning-strong">
                {note}
              </span>
            )}
          </span>{" "}
          {outcome && <span className="sr-only">{outcome}</span>}
          {!onLog && (
            <End
              aria-hidden="true"
              className="size-[18px] shrink-0 text-muted-foreground @max-[14em]:hidden"
            />
          )}
        </Row>
        {onLog && (
          <Button
            variant="nutrition-tinted"
            aria-label={`Log ${name}`}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={onLog}
            className="mr-3 shrink-0 gap-1 rounded-full px-3.5 @max-[16em]:mb-2"
          >
            <Plus aria-hidden="true" className="size-[16px]" />
            Log
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * The way to the online search, then what became of it, in one place: the
 * row the person tapped is where they look for the answer.
 */
function OnlineSearchRow({
  online: { query, state, onSearch },
  onLogManually,
}: {
  online: OnlineSearch;
  onLogManually: () => void;
}) {
  if (state === "found") return null;
  if (state === "none")
    return (
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onLogManually}
        className="w-full min-h-11 px-4 py-3 text-left hover:bg-muted/50 transition-colors flex flex-wrap items-center justify-between gap-x-2"
      >
        <span className="text-sm text-muted-foreground">No matches online</span>{" "}
        <span className="text-xs font-medium text-nutrition-strong">
          Log manually
        </span>
      </button>
    );
  if (state === "failed" || state === "busy")
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-2 pl-4 pr-1">
        <span className="py-2 text-sm text-muted-foreground">
          {OFF_SEARCH_TROUBLE[state]}
        </span>
        <span className="flex flex-wrap items-center">
          <Button
            variant="ghost"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onLogManually}
          >
            Log manually
          </Button>
          <Button
            variant="ghost"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              haptic("light");
              onSearch();
            }}
          >
            Retry
          </Button>
        </span>
      </div>
    );
  const searching = state === "searching";
  return (
    <button
      type="button"
      // Not `disabled`: a focused button that turns disabled drops the
      // focus, and the list closes when the composer loses it.
      aria-disabled={searching}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        if (searching) return;
        haptic("light");
        onSearch();
      }}
      className="w-full min-h-11 px-4 py-2.5 text-left hover:bg-muted/80 transition-colors flex items-center gap-3 aria-disabled:opacity-60"
    >
      <Search
        aria-hidden="true"
        className="size-4 shrink-0 text-nutrition-strong"
      />
      <span className="min-w-0 flex-1 text-sm font-medium text-foreground line-clamp-3 break-words">
        {searching ? "Searching online…" : `Search online for “${query}”`}
      </span>
    </button>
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
  /** One of the foods the app itself knows, not an Open Food Facts product:
   *  no credit, and nothing was looked up online. */
  known?: true;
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
  onEditPortion: (item: QuickAddItem) => void;
  /** Opens the rest of the ranked list (up to fifteen). Present only
   *  while there is more to show; the rows already shown keep their
   *  places. */
  onShowMore?: () => void;
  /** Long-press remove for favourite-backed rows — preserved from the
   *  chip strip. Only rows with a `favouriteId` arm the gesture. */
  onRemove?: (favouriteId: string, name: string) => void;
}

/** The online search for the words as typed. It runs only when the person
 *  asks (its row, or Return): Open Food Facts forbids a search on every
 *  letter. `busy` is this phone holding back from too many in a minute. */
export interface OnlineSearch {
  /** The words it asks for. */
  query: string;
  state: "ready" | "searching" | "found" | "none" | "busy" | "failed";
  onSearch: () => void;
}

/** What the phone reads the whole box as, when nothing in the list is it:
 *  Send logs the same. */
export interface TypedMeal {
  name: string;
  calories: number;
}

interface FoodSuggestionsDropdownProps {
  suggestions: FoodSuggestion[];
  /** More is typed than the one food being looked up ("2 eggs, toa"), so a
   *  match finishes the words. A food alone opens how much. */
  suggestionsFill?: boolean;
  offResults: OFFResult[];
  /** Non-null = render the empty-query Quick Add section. */
  quickAdd?: QuickAddSection | null;
  /** F2d PR 4: matches from the user's own pantry (favourites), as
   *  "Yours" at the TOP of the list above local DB + OFF ("More") — when
   *  the user types a food they've eaten before, the one-tap log lands
   *  first. Neither group is named when there are none. */
  pantryResults: PantrySuggestion[];
  /** Null when there is nothing to search for yet. */
  online?: OnlineSearch | null;
  /** A meal the phone can read that no row above says. */
  typedMeal?: TypedMeal | null;
  onLogTyped?: () => void;
  onSelectSuggestion: (s: FoodSuggestion) => void;
  onSelectOff: (food: OFFResult) => void;
  onSelectPantry: (p: PantrySuggestion) => void;
  onEditPantryPortion: (p: PantrySuggestion) => void;
  onOpenMyFoods?: () => void;
  onLogManually: () => void;
  ref?: Ref<HTMLDivElement>;
}

/**
 * Suggestions dropdown that surfaces under the NL food input:
 *
 *   1. The person's own foods, then the app's (`suggestions`), as they type.
 *   2. With neither, what the phone reads the words as (`typedMeal`). The
 *      list used to say "No matches found" over a meal Send would log.
 *   3. "Search online" for a product (`online`), and what came of it
 *      (`offResults`), in the same place.
 *
 * Nothing here is a live region: FoodComposerCard says the count, and what
 * the search came to, in one line that is on the page before they change.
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
  suggestionsFill = false,
  offResults,
  quickAdd = null,
  pantryResults,
  online = null,
  typedMeal = null,
  onLogTyped,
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

  /* The online foods land under the list the person was reading, at the
     bottom of a box that scrolls: bring them into it. */
  const onlineRef = useRef<HTMLDivElement | null>(null);
  const hasOnline = offResults.length > 0;
  const hasLocal = pantryResults.length > 0 || suggestions.length > 0;
  useEffect(() => {
    const group = onlineRef.current;
    if (!hasOnline || !hasLocal || !group?.parentElement) return;
    group.parentElement.scrollTop = group.offsetTop;
  }, [hasOnline, hasLocal]);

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

  const beginPress = (e: ReactPointerEvent, item: QuickAddItem) => {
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

  const movePress = (e: ReactPointerEvent) => {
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

  const handleQuickAddOpen = (item: QuickAddItem) => {
    // Ghost-click suppression — see GHOST_CLICK_SUPPRESS_MS.
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    haptic("light");
    if (item.example) quickAdd?.onAdd(item);
    else quickAdd?.onEditPortion(item);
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
              "+ Log" saves it there and then; the row opens how much.
              Long-press on a favourite-backed row = remove.
              Cold-start accounts whose items are only seeded defaults get
              the same rows framed as EXAMPLES, not as their own history. */}
          <p className={GROUP_NAME}>
            {quickAdd.asExamples ? "Examples" : "Log again"}
          </p>
          {quickAdd.items.map((item) => (
            <ResultRow
              key={item.key}
              offscreen={false}
              name={item.name}
              facts={[
                (item.kind === "recipe" || item.recipe) && "Recipe",
                item.portionSize,
                `${formatCalories(item.cal)} ${CALORIE_UNIT}`,
              ]}
              disabled={quickAdd.adding !== null}
              /* An example is not the person's food: it only fills the box. */
              fills={!!item.example}
              outcome={item.example ? "Fill in the box" : "Change how much"}
              onOpen={() => handleQuickAddOpen(item)}
              onLog={
                item.example
                  ? undefined
                  : () => {
                      haptic();
                      quickAdd.onAdd(item);
                    }
              }
              press={{
                onPointerDown: (e) => beginPress(e, item),
                onPointerMove: movePress,
                onPointerUp: endPress,
                onPointerCancel: endPress,
                onPointerLeave: endPress,
                // Desktop right-click + iOS long-press both fire
                // contextmenu; suppressing it lets our pointer-based
                // long-press own the gesture without the browser also
                // opening its native menu.
                onContextMenu: (e) => {
                  if (item.favouriteId) e.preventDefault();
                },
                // iOS text-selection callout suppression — a held row
                // would otherwise pop Copy / Look Up over our remove flow.
                style: {
                  WebkitTouchCallout: "none",
                  WebkitUserSelect: "none",
                  userSelect: "none",
                },
              }}
            />
          ))}
          {!quickAdd.asExamples && AMOUNT_HINT}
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
              className="w-full min-h-11 px-4 py-2.5 text-left hover:bg-muted/80 transition-colors row-divider flex items-center gap-1 text-sm font-medium text-foreground disabled:opacity-60"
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
              className="row-divider [--row-start:2.75rem] w-full justify-start rounded-none min-h-11 px-4 py-2.5 text-left font-normal gap-3"
            >
              <BookOpen
                aria-hidden="true"
                className="size-4 shrink-0 text-nutrition-strong"
              />
              <span className="min-w-0 flex-1 break-words text-sm font-medium text-foreground">
                My foods and recipes{" "}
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
          <p className={GROUP_NAME}>Yours</p>
          {pantryResults.map((p) => (
            <ResultRow
              key={`pantry-${p.id}`}
              name={p.name}
              facts={[
                (p.kind === "recipe" || p.recipe) && "Recipe",
                p.servingSize,
                `${formatCalories(p.calories)} ${CALORIE_UNIT}`,
                `${Math.round(p.protein)}g P`,
              ]}
              outcome="Change how much"
              onOpen={() => {
                haptic("light");
                onEditPantryPortion(p);
              }}
              onLog={() => {
                haptic("light");
                onSelectPantry(p);
              }}
            />
          ))}
        </div>
      )}
      {suggestions.length > 0 && (
        <div
          className={cn(
            pantryResults.length > 0 && "border-t border-border/50"
          )}
        >
          {/* Named only beside "Yours": alone, the list needs no name. */}
          {pantryResults.length > 0 && <p className={GROUP_NAME}>More</p>}
          {suggestions.map((s, i) => (
            <ResultRow
              key={`ai-${i}`}
              name={s.name}
              facts={[
                s.serving,
                `${formatCalories(s.calories)} ${CALORIE_UNIT}`,
                `${s.protein}g P`,
              ]}
              fills={suggestionsFill}
              outcome={suggestionsFill ? "Fill in the box" : "Choose portion"}
              onOpen={() => {
                haptic("light");
                onSelectSuggestion(s);
              }}
            />
          ))}
        </div>
      )}
      {pantryResults.length > 0 && AMOUNT_HINT}
      {!hasLocal && typedMeal && onLogTyped && (
        <ResultRow
          name={typedMeal.name}
          facts={[`${formatCalories(typedMeal.calories)} ${CALORIE_UNIT}`]}
          onLog={() => {
            haptic();
            onLogTyped();
          }}
        />
      )}
      {hasOnline && (
        <div ref={onlineRef}>
          {hasLocal && <p className={GROUP_NAME}>Online</p>}
          {offResults.map((food, i) => (
            /* Without a serving size the figures are for 100g and the
               portion sheet asks, so the row says so first. */
            <ResultRow
              key={`off-${i}`}
              name={food.name}
              facts={[
                food.brand,
                food.unitConfidence === "low"
                  ? `${formatCalories(food.calories)} ${CALORIE_UNIT}`
                  : `${formatCalories(food.calories)} ${CALORIE_UNIT} per ${food.servingSize}`,
                `${food.protein}g P`,
              ]}
              note={
                food.unitConfidence === "low"
                  ? "Serving size needed"
                  : undefined
              }
              outcome="Choose portion"
              onOpen={() => {
                haptic("light");
                onSelectOff(food);
              }}
            />
          ))}
          {/* These rows are Open Food Facts' data, whose licence (ODbL)
              asks for a credit wherever it is shown. */}
          <p className="px-4 py-2 text-micro text-muted-foreground">
            {OFF_CREDIT}
          </p>
        </div>
      )}
      {online && (
        <OnlineSearchRow online={online} onLogManually={onLogManually} />
      )}
    </div>
  );
}

export default FoodSuggestionsDropdown;

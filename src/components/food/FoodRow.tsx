import {
  DURATION_BASE,
  DURATION_FAST,
  EASE_OUT,
  SPRING_SNAP,
} from "@/lib/motion";
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  animate,
  m,
  useMotionValue,
  useTransform,
  type PanInfo,
} from "framer-motion";
import MotionMaxRoot from "@/components/MotionMaxRoot";
import { IconButton } from "@/components/ui/IconButton";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { foodArtKindFor, foodArtUrl } from "@/lib/foodArt";
import { haptic } from "@/lib/haptic";
import { swipeCommitsRepeat, swipeSettlesOpen } from "@/lib/foodRowSwipe";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { cn } from "@/lib/utils";
import { joinFacts } from "@/utils/formatters";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import { pluraliseUnit } from "@/lib/mealPortion";
import { ROW_LINE, ROW_PAD, ROW_PICTURE } from "./logRow";

export interface FoodRowGroup {
  /** Stable id for the row — we key/open-state against this. */
  id: string;
  foodName: string;
  items: { portionSize?: string; name?: string }[];
  count: number;
  totalCal: number;
  totalPro: number;
  totalCarb: number;
  totalFat: number;
  /** Food6 ci7 / F5b — true when any meal in the group has been
   *  manually edited via useMeals.editMeal (userEditCount > 0).
   *  AI-refinement writes bump revisionCount but NOT userEditCount,
   *  so the pill reads as "the user touched this" rather than
   *  "anything has touched this doc". */
  wasEdited?: boolean;
}

interface FoodRowProps {
  group: FoodRowGroup;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
  /**
   * Open a servings stepper sheet so the user can bump the count
   * up or down. Handles both "I had more" (stepper +) and exact-count
   * edits. Reached by TAPPING the row (not a swipe action) — see below.
   */
  onEdit?: () => void;
  /**
   * Log another serving of this row (+1): its + button, or a rightward
   * swipe. Asymmetric to swipe-left Delete: right = positive repeat, left =
   * destructive delete.
   */
  onRepeat?: () => void;
  /**
   * Optional metadata caption under the food name (the timeline uses
   * it for "Breakfast · 08:12"). Pure presentation — the swipe/tap
   * machinery is untouched, the row just grows a second line.
   */
  subLabel?: ReactNode;
  /** Identifies a portion when the diary has several rows with the same name. */
  accessibleFoodName?: string;
  /**
   * Optional captured-meal photo, the row's picture (Pol1), inside the
   * swipeable surface, so a photo meal keeps the same tap-to-edit and
   * swipe-to-delete as any other. Only scanned meals carry one, and it is
   * read from the device (Food9): a data URL from `useFoodPhotoUrls`,
   * never a meal document's field.
   */
  photoSrc?: string;
}

// Asymmetric swipe actions: left = destructive Delete (trailing panel + full
// swipe), right = positive "+1" repeat serving (spring-back commit). Editing
// stays on TAP — opening the edit sheet for full portion/macro changes.
//
// `OPEN_OFFSET` is the resting open position that reveals the Delete
// panel. `FULL_SWIPE_THRESHOLD` is the iOS "swipe all the way to delete"
// commit point — releasing past it deletes immediately (the undo toast
// is the safety net). The panel uses the app's `bg-destructive` token
// (not raw iOS red) so it matches every other destructive surface —
// ConfirmDialog, error toasts, the destructive Button variant.
const OPEN_OFFSET = -96;
const OPEN_THRESHOLD = -52;
const FULL_SWIPE_THRESHOLD = -200;
const REPEAT_COMMIT_THRESHOLD = 72;
const REPEAT_MAX_DRAG = 96;
/** How the row settles, open or closed. */
const SETTLE = SPRING_SNAP;

/**
 * Quantity label formatter (change #5).
 *
 * Parse rule (strict):
 *   - Portion must match `^(\d+(?:\.\d+)?)\s+(.+)$`
 *   - Every item in the group must have the SAME portionSize string
 *   - Missing, fractional, or word-quantity portions fall back to `×N`
 *
 * When parse succeeds: `${qty * count} ${unit}`, the total rounded to two
 * places (0.1 × 3 is 0.30000000000000004 in floating point) and the
 * unit's first word made plural when the total is more than one.
 */
function formatQuantityLabel(group: FoodRowGroup): string {
  const count = group.count;
  const fallback = `×${count}`;
  if (count <= 1) return fallback;

  const firstPortion = group.items[0]?.portionSize ?? "";
  const match = firstPortion.match(/^(\d+(?:\.\d+)?)\s+(.+)$/);
  if (!match) return fallback;

  // Every item must share the same portionSize
  for (const item of group.items) {
    if ((item.portionSize ?? "") !== firstPortion) return fallback;
  }

  const qty = parseFloat(match[1]);
  const unit = match[2];
  if (!Number.isFinite(qty) || qty <= 0) return fallback;

  const totalQty = Math.round(qty * count * 100) / 100;
  return `${totalQty} ${totalQty > 1 ? pluraliseUnit(unit) : unit}`;
}

export default function FoodRow({
  group,
  isOpen,
  onOpenChange,
  onDelete,
  onEdit,
  onRepeat,
  subLabel,
  accessibleFoodName,
  photoSrc,
}: FoodRowProps) {
  const reduce = useReducedMotion() === true;
  const hasFiredHapticRef = useRef(false);
  const hasFiredCommitRef = useRef(false);
  const hasFiredRepeatRef = useRef(false);
  const wasOpenAtDragStartRef = useRef(false);
  const draggedRef = useRef(false);

  // Close the row externally (when another row opens) by resetting drag via key.
  // We use Framer Motion's animate prop to drive the x value directly.
  const targetX = isOpen ? OPEN_OFFSET : 0;
  /* The row's offset, shared by the drag, the open/close animation and
     both underlying panels. Each panel shows only while the row moves
     toward its side. At rest the row covers both exactly, avoiding any
     corner hairline bleed along the card's rounded edge. */
  const x = useMotionValue(0);
  const deletePanelOpacity = useTransform(x, (v) => (v < -0.5 ? 1 : 0));
  const repeatPanelOpacity = useTransform(x, (v) => (v > 0.5 ? 1 : 0));

  // Reset the "fired haptic" flags whenever the row closes so the next drag
  // can fire again.
  useEffect(() => {
    if (!isOpen) {
      hasFiredHapticRef.current = false;
      hasFiredCommitRef.current = false;
      hasFiredRepeatRef.current = false;
    }
  }, [isOpen]);

  const handleDragStart = () => {
    wasOpenAtDragStartRef.current = isOpen;
    draggedRef.current = true;
    hasFiredRepeatRef.current = false;
  };

  const handleDrag = (_e: unknown, info: PanInfo) => {
    if (onRepeat && !wasOpenAtDragStartRef.current) {
      const pos = x.get();
      if (pos >= REPEAT_COMMIT_THRESHOLD && !hasFiredRepeatRef.current) {
        haptic("light");
        hasFiredRepeatRef.current = true;
      } else if (pos < REPEAT_COMMIT_THRESHOLD) {
        hasFiredRepeatRef.current = false;
      }
    }
    // Peek haptic when the Delete panel first crosses into "will open".
    if (info.offset.x < OPEN_THRESHOLD && !hasFiredHapticRef.current) {
      haptic("light");
      hasFiredHapticRef.current = true;
    }
    // Distinct commit haptic when the gesture crosses the full-swipe line,
    // so the finger feels the "let go now to delete" point (iOS Mail feel).
    if (info.offset.x < FULL_SWIPE_THRESHOLD && !hasFiredCommitRef.current) {
      haptic("medium");
      hasFiredCommitRef.current = true;
    } else if (info.offset.x >= FULL_SWIPE_THRESHOLD) {
      hasFiredCommitRef.current = false;
    }
  };

  const handleDragEnd = (_e: unknown, info: PanInfo) => {
    const velocity = info.velocity.x;
    // Swipe right on a closed row → log +1 serving and spring cleanly back.
    if (
      onRepeat &&
      !wasOpenAtDragStartRef.current &&
      swipeCommitsRepeat(x.get(), velocity, REPEAT_COMMIT_THRESHOLD)
    ) {
      haptic("medium");
      animate(x, 0, { ...SETTLE, velocity });
      onRepeat();
      return;
    }
    // Full swipe left → delete immediately (undo toast is the safety net).
    if (info.offset.x < FULL_SWIPE_THRESHOLD) {
      haptic("medium");
      onDelete();
      return;
    }
    const open = swipeSettlesOpen(x.get(), velocity, OPEN_THRESHOLD);
    // The `animate` prop only moves the row when `isOpen` changes, so a
    // drag that ends in the state it began in settles here, carrying the
    // finger's speed into the spring.
    if (open === isOpen) {
      animate(x, open ? OPEN_OFFSET : 0, { ...SETTLE, velocity });
    }
    onOpenChange(open);
  };

  // Tap on the row body: when open, a tap closes the swipe (iOS behaviour);
  // otherwise it opens the edit sheet.
  const handleTap = () => {
    if (isOpen) {
      onOpenChange(false);
      return;
    }
    onEdit?.();
  };

  const quantityLabel = formatQuantityLabel(group);
  const actionName = accessibleFoodName ?? group.foodName;
  /* The row is named by what it shows, so its name starts with the
     food's name as drawn (WCAG 2.5.3, Label in Name: Voice Control is
     spoken to with the words on the screen). Unseen after it: where two
     rows would read alike, the portion's details, and then what a tap
     does. */
  const rowNameDetails = (
    <span className="sr-only">
      {accessibleFoodName ? `, ${accessibleFoodName}` : ""}, edit
    </span>
  );

  /* Shared inner content (name, quantity/edited pills, kcal). The row
     used to open with a dot coloured by whichever macro gave the most
     calories. Nothing on the page said so, and a pink, yellow or green
     dot beside a food read as a status nobody could name, so it went in
     the Food pass. A food's macros are one tap away, in its edit sheet. */
  /* The calories are what the diary is opened for, so they are the row's
     figure: the name's ink, a size up from the words after them. They take
     the name's next line, with when it was eaten, since the + and the bin
     stand at the row's end. */
  const calories = (
    <span className="text-base font-semibold text-foreground">
      <span className="font-mono tabular-nums">
        {formatCalories(group.totalCal)}
      </span>{" "}
      <span className="text-sm font-normal text-muted-foreground">
        {CALORIE_UNIT}
      </span>
    </span>
  );
  const rowBody = (
    <div className="min-w-0 max-w-full flex-1">
      {/* flex-wrap: the name is what the row is for, so when it and
          the pills cannot share a line the pills move under it,
          rather than the name being cut to "Protei…" beside them.
          dir="auto" lets a right-to-left name truncate from its own
          end; text-left keeps it at the row's start. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
        {/* Two lines before an ellipsis: product names often differ
            only at the end ("…Yogurt Strawberry" / "…Blueberry"). A
            word wider than the row (larger text on a narrow phone)
            breaks at a syllable with a hyphen, not at any letter. */}
        <p
          dir="auto"
          className="min-w-0 max-w-full text-left text-base leading-snug font-semibold text-foreground line-clamp-2 break-words hyphens-auto"
        >
          {group.foodName}
        </p>
        {group.count > 1 && (
          <span className="max-w-full truncate text-xs font-medium px-2 py-0.5 rounded-full shrink-0 bg-muted text-muted-foreground">
            {quantityLabel}
          </span>
        )}
        {group.wasEdited && (
          <span
            className="flex items-center gap-0.5 text-micro font-medium px-1.5 py-0.5 rounded-full shrink-0 bg-muted text-muted-foreground"
            aria-label="Edited"
            title="Edited"
          >
            <Pencil className="size-2.5" aria-hidden="true" />
            Edited
          </span>
        )}
      </div>
      {/* Wraps rather than truncates: it is short, and cutting it at large
          text sizes cut the time ("Dinner · 8:15 …"). */}
      <p className="text-sm leading-snug text-muted-foreground break-words">
        {calories}
        {subLabel && (
          <>
            {" · "}
            <span data-row-when="">{subLabel}</span>
          </>
        )}
      </p>
      {(group.totalPro > 0 || group.totalCarb > 0 || group.totalFat > 0) && (
        <p className="text-xs text-muted-foreground">
          {joinFacts([
            `${Math.round(group.totalPro)}g P`,
            `${Math.round(group.totalCarb)}g C`,
            `${Math.round(group.totalFat)}g F`,
          ])}
        </p>
      )}
    </div>
  );

  /* Remember WHICH src failed, not merely that one did. The device-local
     read is async, so a group's photo can arrive after the row has
     already rendered; keying on the src means a later, working source
     recovers on its own without an effect resetting a boolean (which is
     also what keeps this off `react-hooks/set-state-in-effect`). */
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const photoFailed = !!photoSrc && failedSrc === photoSrc;
  const hasPhoto = !!photoSrc && !photoFailed;
  const artKind = foodArtKindFor([
    group.foodName,
    ...group.items.map((item) => item.name ?? ""),
  ]);

  /* Every row carries a picture (DS4, DESIGN_GUIDE §14m rule 25): the
     meal's own photo where it has one, kept on the device (Food9), and
     otherwise our drawing of what the name says it is (`foodArtKindFor`,
     the plate when it says nothing). It was the photo or nothing, and a
     slot's icon only on a day with a photo, so most days' diaries were a
     list of words. pointer-events-none keeps the browser's native image
     drag and long-press callout from fighting the row's swipe. The name is
     beside it, so the picture says nothing a reader needs. */
  const picture = hasPhoto ? (
    <img
      src={photoSrc}
      alt=""
      data-food-photo=""
      className={cn(
        ROW_PICTURE,
        "object-cover pointer-events-none select-none"
      )}
      loading="lazy"
      decoding="async"
      draggable={false}
      /* A meal photo can genuinely go missing underneath a rendered row:
         photos are device-local and age out at 90 days, and browser
         storage can be evicted. The row falls back to the shape a row
         without a photo has on this day. */
      onError={() => setFailedSrc(photoSrc ?? null)}
    />
  ) : (
    <img
      src={foodArtUrl(artKind)}
      alt=""
      aria-hidden="true"
      data-food-art={artKind}
      decoding="async"
      draggable={false}
      className={cn(
        ROW_PICTURE,
        "bg-card object-contain p-0.5 pointer-events-none select-none"
      )}
    />
  );

  /* Under 9em of row (larger text, a narrow phone) the picture takes the
     name's room, so it goes above the name. Beside it, the names broke
     mid-word at double text on a 320 px phone. */
  const words = (
    <div className="@container min-w-0 flex-1">
      <div className="flex items-center gap-3.5 @max-[9em]:flex-col @max-[9em]:items-stretch @max-[9em]:gap-2">
        {picture}
        {rowBody}
      </div>
    </div>
  );

  /* The row as it stands at rest: its words, which open the edit sheet, and
     one more of it or its deletion at the end (owner, 26 December 2026,
     DESIGN_DECISIONS §14bd). The two buttons were there under Reduce Motion
     alone, and everyone else had to find the swipes. */
  const face = (
    <>
      {onEdit ? (
        <button
          type="button"
          onClick={handleTap}
          className={cn(
            ROW_PAD,
            "flex min-w-0 flex-1 items-center pr-0 text-left transition-colors active:bg-muted/40"
          )}
        >
          {words}
          {rowNameDetails}
        </button>
      ) : (
        <div className={cn(ROW_PAD, "flex min-w-0 flex-1 items-center pr-0")}>
          {words}
        </div>
      )}
      {/* The two buttons are sized in px, as controls are, at the 44 px
          floor: in rem they grew with the text, and at double text on a
          320 px phone they took 170 px of the row and left the name 72 px.
          The bin's glyph ends on the gutter. */}
      {onRepeat && (
        <IconButton
          variant="ghost"
          onClick={() => {
            haptic("light");
            onRepeat();
          }}
          aria-label={`Log another ${actionName}`}
          icon={<Plus className="size-[21px]" />}
          className="size-[44px] text-nutrition-strong"
        />
      )}
      <IconButton
        variant="ghost"
        onClick={() => {
          haptic("medium");
          onDelete();
        }}
        aria-label={`Delete ${actionName}`}
        icon={<Trash2 className="size-[19px]" />}
        className="mr-[4px] size-[44px] text-muted-foreground hover:text-destructive-strong hover:bg-destructive/10"
      />
    </>
  );

  // ── Reduced motion: the same row, with no drag under it. ──────────────
  if (reduce) {
    return (
      <div className={cn(ROW_LINE, "flex items-center")} data-food-row>
        {face}
      </div>
    );
  }

  // ── Standard row: the same, and swipe right for +1, left to delete ────
  /* The exit folds the row away when its meal is deleted. It plays
     because FoodTimeline's list holds the AnimatePresence: a presence of
     the row's own would unmount with the row, which would vanish in one
     frame while the rows below jumped up (Pol1). */
  return (
    <m.div
      className={cn(ROW_LINE, "overflow-hidden")}
      data-food-row
      /* Swipe actions own the horizontal gesture here. Marking the
           row `data-swipe-card` makes useSwipeNavigation (the page-level
           swipe-between-tabs handler in Layout) hard-block when a swipe
           starts inside this row — without it, swiping to delete also
           navigated to the adjacent tab ("it just switches pages"). */
      data-swipe-card
      exit={{ height: 0, opacity: 0 }}
      transition={{
        height: { duration: DURATION_BASE, ease: EASE_OUT },
        opacity: { duration: DURATION_FAST, ease: EASE_OUT },
      }}
    >
      {/*
          Asymmetric panels under the row:
          - Leading (left): "+1" nutrition-orange panel revealed only while
            swiping right (x > 0.5), committing on release and springing back.
          - Trailing (right): Delete panel revealed only while swiping left
            (x < -0.5), settling open or deleting immediately on full swipe.
        */}
      <MotionMaxRoot>
        {onRepeat && (
          <m.div
            data-motion-driven
            data-repeat-panel
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-start bg-nutrition-fill text-white"
            style={{ opacity: repeatPanelOpacity }}
          >
            <span
              className="flex flex-col items-center justify-center gap-1 text-micro font-medium"
              style={{ width: REPEAT_MAX_DRAG }}
            >
              <Plus
                className="size-[18px]"
                strokeWidth={2}
                aria-hidden="true"
              />
              <span className="font-mono tabular-nums">+1</span>
            </span>
          </m.div>
        )}

        {/* A finger's own way to the bin, so a reader is told of one. */}
        <m.button
          data-motion-driven
          data-delete-panel
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => {
            haptic("medium");
            onDelete();
          }}
          className="absolute inset-0 flex items-center justify-end bg-destructive text-destructive-foreground active:brightness-90"
          style={{ opacity: deletePanelOpacity }}
        >
          <span
            className="flex flex-col items-center justify-center gap-1 text-micro font-medium"
            style={{ width: Math.abs(OPEN_OFFSET) }}
          >
            <Trash2
              className="size-[18px]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Delete
          </span>
        </m.button>

        {/* The row itself, over the panels. */}
        <m.div
          data-motion-driven
          drag="x"
          dragDirectionLock
          dragConstraints={{
            left: OPEN_OFFSET,
            right: onRepeat && !isOpen ? REPEAT_MAX_DRAG : 0,
          }}
          dragElastic={{
            left: 0.7,
            right: onRepeat && !isOpen ? 0.35 : 0,
          }}
          onDragStart={handleDragStart}
          onDrag={handleDrag}
          onDragEnd={handleDragEnd}
          /* A drag that ends over a button is still a drag: the click the
             browser sends after it opens nothing and logs nothing. */
          onPointerDownCapture={() => {
            draggedRef.current = false;
          }}
          onClickCapture={(e: ReactMouseEvent) => {
            if (!draggedRef.current) return;
            draggedRef.current = false;
            e.preventDefault();
            e.stopPropagation();
          }}
          dragMomentum={false}
          style={{ x }}
          animate={{ x: targetX }}
          transition={SETTLE}
          className="relative flex items-center bg-background touch-pan-y select-none"
        >
          {face}
        </m.div>
      </MotionMaxRoot>
    </m.div>
  );
}

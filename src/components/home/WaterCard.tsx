import Button from "@/components/ui/Button";
import { Suspense, useEffect, useRef, useState } from "react";
import { m } from "framer-motion";
import { Plus, Minus } from "lucide-react";
import { WaterIcon } from "@/components/icons/TroposIcons";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { track as trackHomeEvent } from "@/lib/homeAnalytics";
import IconButton from "@/components/ui/IconButton";
import SectionLabel from "@/components/ui/SectionLabel";
import WaterWave from "@/components/home/WaterWave";
import {
  WATER_STRENGTH,
  waterFillBackground,
} from "@/components/home/waterFill";
import WaterBubbles from "@/components/home/WaterBubbles";
import {
  GLASS_ML,
  WATER_PRESETS,
  formatWaterVolume,
  splitWaterVolume,
  waterProgress,
  waterTargetWords,
} from "@/lib/waterUnits";
import InlineNumerals from "@/components/ui/InlineNumerals";
import RollingNumber from "@/components/ui/RollingNumber";
import type { WaterDrink } from "@/lib/waterActions";
import { lazyRetry } from "@/lib/lazyRetry";

/* Closed when Home first draws, and it brings the bottom sheet (vaul and
   Radix) with it, so it stays out of Home's first paint. The card fetches
   it once it has drawn, so a tap on the drink size does not wait. */
const loadWaterSizeSheet = () => import("@/components/home/WaterSizeSheet");
const WaterSizeSheet = lazyRetry(loadWaterSizeSheet);

/** How long the tile offers to take the last drink back. Long enough to
 *  notice a mis-tap, short enough that the line is the step size again
 *  by the time you next look at the card. */
const UNDO_WINDOW_MS = 4000;

/**
 * The reading, spoken. `formatWaterVolume` renders "2 L" / "250 ml",
 * whose units a screen reader pronounces as bare letters; Home's food
 * card spells "grams" in its macro names for the same reason. Visual copy
 * keeps the symbols, and so does a control's name, which carries the
 * words drawn on it; only the announcement after a log uses this.
 */
function spokenVolume(ml: number): string {
  const label = formatWaterVolume(ml);
  const litres = label.endsWith(" L");
  const amount = litres ? label.slice(0, -2) : label.slice(0, -3);
  const unit = litres ? "litre" : "millilitre";
  return `${amount} ${amount === "1" ? unit : `${unit}s`}`;
}

/**
 * Water card (Water "B" millilitre model). The quick control repeats the
 * last container size (250 ml initially); tapping the card opens the size
 * sheet to log a real container (Glass / Bottle / Large / custom). The
 * full-width card keeps a − / + pair beside the reading. The compact tile
 * keeps ONE plus, in its label row; removal lives in the tile's own meta
 * line for a few seconds after a tap, and permanently in the sheet's log
 * of the day's drinks — see the tile for why. The wave fill + ripple
 * identity is unchanged — only the underlying unit moved from whole
 * glasses to millilitres.
 */
/** The everyday sizes, one tap each, on an empty day's tile. Rendered
 *  only at 0 ml (plain card ground, no water wave behind them), in a
 *  tint of the water they add, with no outline. Each keeps its words whole:
 *  with larger text the second wraps under the first rather than both
 *  squeezing past their edges. */
function WaterPresetRow({ onPick }: { onPick: (ml: number) => void }) {
  return (
    <div className="mt-auto flex flex-wrap gap-2 pt-3">
      {WATER_PRESETS.slice(0, 2).map((preset) => (
        <Button
          key={preset.id}
          variant="secondary"
          aria-label={`Log ${formatWaterVolume(preset.ml)}`}
          className="min-w-fit flex-1 basis-0 rounded-full bg-teal/10 px-2 text-teal hover:bg-teal/15"
          onClick={() => onPick(preset.ml)}
        >
          {/* One span: the Button lays its children out with a gap, which
              split "250 ml" into "250   ml" when the figure and the unit
              were two of them. */}
          <span>
            <span className="font-mono tabular-nums">
              {splitWaterVolume(preset.ml).value}
            </span>{" "}
            {splitWaterVolume(preset.ml).unit}
          </span>
        </Button>
      ))}
    </div>
  );
}

/* The water is the tile's full height, moved up into view: a transform,
   so the rise on arrival and on each drink lays nothing out, where a
   spring on `height` laid the tile out on every frame of its second. */
const FILL_RISE = { type: "spring", stiffness: 120, damping: 14 } as const;

export default function WaterCard({
  ml,
  targetMl,
  onLog,
  compact = false,
  servingMl = GLASS_ML,
  syncStatus,
  onRetry,
  drinks,
  onRemoveDrink,
}: {
  /** Consumed millilitres today. */
  ml: number;
  /** Daily target in millilitres. */
  targetMl: number;
  /** Add (or remove, with a negative delta) millilitres. The hook
   *  clamps the running total at ≥ 0. */
  onLog: (deltaMl: number) => void | boolean;
  /** Pyramid tile variant: half-width cell beside the weight tile. */
  compact?: boolean;
  servingMl?: number;
  syncStatus?: string;
  onRetry?: () => void;
  /** Today's drinks, newest first — the sheet's log, and the source of
   *  the tile's undo affordance. */
  drinks?: WaterDrink[];
  /** Takes back the drink with this receipt id. */
  onRemoveDrink?: (id: string) => void | boolean;
}) {
  const [rippleKey, setRippleKey] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  useEffect(() => {
    void loadWaterSizeSheet().catch(() => {});
  }, []);
  /* The moment of the last add, or null. It only decides WHETHER the
     undo line shows; what it says comes from the newest drink at render
     time, so the line and the button can never name different drinks. */
  const [justLogged, setJustLogged] = useState<number | null>(null);
  /* Announce the new TOTAL after a log, not the delta — the reading is
     otherwise unreachable to a screen reader (the card body is one
     button and its name is the whole tile). Gated on a ref rather than
     announced from `ml` directly, so a parent re-render or a value that
     arrives from elsewhere does not speak over the user. */
  const announce = useRef(false);
  const [announcement, setAnnouncement] = useState("");

  /* The undo window. A second tap restarts it rather than stacking a
     second anything — the whole point of moving this off a toast. */
  useEffect(() => {
    if (justLogged === null) return;
    const id = window.setTimeout(() => setJustLogged(null), UNDO_WINDOW_MS);
    return () => window.clearTimeout(id);
  }, [justLogged]);
  const newestDrink = drinks?.[0];
  const showUndo = justLogged !== null && !!newestDrink && !!onRemoveDrink;

  const fillPercent = waterProgress(ml, targetMl) * 100;
  const hasWater = ml > 0;
  /* `waterProgress` clamps at 1, so past the target every visual on this
     card freezes — 2 L and 7.25 L are pixel-identical. The full tile
     means "≥100%", a range with no upper bound, which collapses the one
     motivating moment on the card into the same picture as a day at
     three times the goal. `met` is a plain `>= 1`, NOT the old macro rings'
     `done` BAND (0.9–1.1): a band would un-tick this card at 2.3 L while
     `hydration_hero` (badges.ts) had already awarded the day on
     `ml >= target`. Two surfaces disagreeing about the same day is the
     defect, not the rounding. */
  const against = waterTargetWords(ml, targetMl);
  const met = against?.met ?? false;
  /* Initialised to the CURRENT value: Home remounts
     on every navigation back, so a ref seeded false would replay the
     completion haptic several times a day. */
  const wasMet = useRef(met);

  /* ONE sentence, two readers — the button's accessible name and the
     live region both take it, so they cannot drift apart. Past the
     target it carries the only thing that still varies on this card. */
  /* What has been logged against the day's target, as the screen says it
     ("1.5 L of 2 L", "3 L · 2 L reached"; `waterTargetWords`). The card
     dropped the target once (owner, from a device: "let people log it");
     the owner's 23 Nov 2026 recording asked for it back, as Food's wheel
     prints its target beside its number (Food11 call 2). Past the target
     it says so and nothing more. */
  const spokenTarget = against
    ? against.met
      ? `. ${spokenVolume(targetMl)} reached`
      : ` of ${spokenVolume(targetMl)}`
    : " logged";
  const reading = `Water ${spokenVolume(ml)}${spokenTarget}.`;
  /* A body button's name is the words drawn on it, in order ("Water
     500 ml, Tap + for 250 ml"), then what a tap does: Voice Control is
     spoken to with what is on the screen (WCAG 2.5.3, Label in Name).
     The meta line is drawn only on a day with water and while it is not
     the way back. */
  const shownReading = `Water ${formatWaterVolume(ml)}${
    against ? `${against.met ? "," : ""} ${against.words}` : ""
  }`;
  /* Water stands behind the tile's words once the glass is about half
     full, and the quiet grey drops to 3.6:1 on it. The words over it turn
     to near-ink, 9:1 or more on the deepest tint in both themes. */
  const quiet =
    (compact ? Math.min(fillPercent, 80) : fillPercent) >= 45
      ? "text-foreground/80"
      : "text-muted-foreground";
  /* The target after the amount, in the unit's register: it moves to a
     line of its own, whole, when the tile is too narrow for both. The dot
     between them stays with the unit, so that line never starts with it. */
  const unitDot = against?.met && (
    <span
      aria-hidden="true"
      className={cn("font-sans text-sm font-medium", quiet)}
    >
      {"\u00a0· "}
    </span>
  );
  const targetWords = against && (
    <span
      data-water-target=""
      className={cn(
        "inline-block font-sans text-sm font-medium leading-tight",
        quiet
      )}
    >
      <InlineNumerals>{against.words}</InlineNumerals>
    </span>
  );
  const compactShown =
    hasWater && !showUndo
      ? `${shownReading}, Tap + for ${formatWaterVolume(servingMl)}`
      : shownReading;

  useEffect(() => {
    const previous = wasMet.current;
    wasMet.current = met;
    if (!announce.current) return;
    announce.current = false;
    setAnnouncement(reading);
    /* One haptic per log, and this effect is its only owner — it is the
       only place that knows whether the tap crossed the target. Firing
       a light tap in `quickLog` as well would double-buzz that one log,
       which is what the crossing is for. (A log made through the size
       sheet keeps the sheet's own haptic and does not reach here.) */
    if (met && !previous) haptic("success");
    else haptic();
  }, [ml, targetMl, met, reading]);

  /* The haptic and the ripple are SUCCESS feedback, so they wait on the
     write. `onLog` returns false when the log is refused; the sheet path
     below already checked that return and the quick path did not, so a
     refused tap still buzzed and splashed as though it had landed. */
  function quickLog(deltaMl: number): boolean {
    trackHomeEvent("home_card_tapped", { card: "water" });
    if (onLog(deltaMl) === false) return false;
    announce.current = true;
    if (deltaMl > 0) setRippleKey((k) => k + 1);
    return true;
  }
  function quickAdd() {
    if (!quickLog(servingMl)) return;
    /* A refused log offers nothing, because there is nothing to undo. */
    if (compact && onRemoveDrink) setJustLogged(Date.now());
  }
  function quickRemove() {
    quickLog(-servingMl);
  }
  function presetAdd(presetMl: number) {
    if (!quickLog(presetMl)) return;
    if (onRemoveDrink) setJustLogged(Date.now());
  }
  function openSheet() {
    haptic();
    trackHomeEvent("home_card_tapped", { card: "water" });
    setSheetOpen(true);
  }

  /* One treatment for both quick controls. They were asymmetric — minus
     carried `border border-teal/20 bg-teal/10`, plus a bare `bg-teal/15`
     with no edge — so a stepper pair read as two different KINDS of
     control.

     NO FILL, and a SOLID teal edge. The previous pass gave these an
     opaque `bg-background` disc on the reasoning that a teal tint
     vanishes against a full tile — `waterProgress` clamps at 1, so a
     362% day covers the tile with a gradient strongest at the bottom
     (rgba(30,120,155,0.25)), exactly where these sit. The diagnosis was
     right and the cure was wrong: on the dark theme the page surface was
     #121214, so the pair read as two black holes punched through a teal
     card. Owner feedback, from a device: "the contrast looks weird…
     it's not high fidelity enough."
     
     Measured against the ground each disc actually sits on — the card
     at 0% fill and the card+gradient at 100%, both themes:

       fill: bg-background 1.16-1.49   bg-muted 1.06-1.33
             bg-card       1.00-1.41   teal/15  1.19-1.28

     Every candidate is invisible. The fill was never defining these
     controls, so the honest move is to drop it. The same measurement on
     the EDGE says the old teal/30 was not carrying them either
     (1.44-1.71); a solid `border-teal` is 4.04-6.08 across all four
     states, clearing the 3:1 that WCAG 1.4.11 asks of a control
     boundary. The teal glyph is 4.04-6.08 on the same grounds.

     `hover:bg-teal/10` is required, not polish — IconButton's ghost
     variant supplies `hover:bg-muted`, which greys these on the web
     build, the surface this app is previewed on. */
  const quickControlClass =
    "rounded-full border border-teal text-teal hover:bg-teal/10";

  const controls = (
    <div className="flex items-center gap-1 flex-shrink-0">
      <IconButton
        onClick={quickRemove}
        aria-label={`Remove ${servingMl} ml`}
        disabled={!hasWater}
        variant="ghost"
        className={quickControlClass}
        icon={<Minus className="size-4" />}
      />
      <IconButton
        onClick={quickAdd}
        aria-label={`Add ${servingMl} ml`}
        variant="ghost"
        className={quickControlClass}
        icon={<Plus className="size-4" />}
      />
    </div>
  );

  const sheet = sheetOpen && (
    <Suspense fallback={null}>
      <WaterSizeSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onLog={(v) => {
          const saved = onLog(v);
          if (saved !== false) setRippleKey((k) => k + 1);
          return saved;
        }}
        /* Only the compact tile routes removal through the sheet; the
           full-width card has its minus beside the reading. */
        totalMl={compact ? ml : undefined}
        targetMl={compact ? targetMl : undefined}
        drinks={compact ? drinks : undefined}
        onRemoveDrink={compact ? onRemoveDrink : undefined}
      />
    </Suspense>
  );

  const fillBg = hasWater ? waterFillBackground(fillPercent) : "transparent";
  const compactFillPercent = Math.min(fillPercent, 80);
  const compactFillBg = hasWater
    ? waterFillBackground(compactFillPercent)
    : "transparent";

  /* The tile's heading, so Home's cards can be stepped through by heading.
     Unseen: the visible "Water" sits inside the tile's button, and a
     heading inside a button is no heading (the button's name replaces
     what is in it, and the HTML is invalid). */
  const heading = <h2 className="sr-only">Water</h2>;

  if (compact) {
    return (
      <div className="@container relative overflow-hidden p-3 rounded-xl bg-card h-full min-h-[144px] flex flex-col surface-flat">
        {heading}
        <m.div
          className={cn("absolute inset-0 pointer-events-none", WATER_STRENGTH)}
          style={{ background: compactFillBg }}
          initial={{ y: "100%" }}
          animate={{ y: `${100 - compactFillPercent}%` }}
          transition={FILL_RISE}
        >
          {hasWater && <WaterWave splash={rippleKey} />}
        </m.div>
        {/* No bubbles on the compact tile. It is 176x134 CSS px, the
            wave is already an ambient loop on this surface (DESIGN_GUIDE
            allows one), and 3-4px decorative dots at that size read as
            specks rather than as bubbles. The hero card below keeps
            them, where there is room for the effect to land. */}
        {/* ONE control on the tile, and it lives in the label row.

            Row 3 held two controls through four passes — two rings, then
            a label beside them, then one segmented stepper — and each
            read wrong from a device. The cause was never the alignment:
            two 44px targets plus anything else cannot share a 151px row,
            so every layout that tried was lopsided or a form field on a
            data tile. Owner call, from the options page: keep the plus,
            drop the minus.

            So the tile has Weight's three rows exactly — icon and label,
            the figure, a meta line — and the plus is a filled disc at the
            end of the label row, bookending the icon tile at the same
            32px. Its hit area is still 44px: the pseudo-element extends
            6px each side into the tile padding, which is empty. It sits
            OUTSIDE the body button because a button inside a button is
            invalid HTML, and above it because the body's hit area runs
            under the disc.

            Removal moved, not vanished: the tap's own toast carries Undo
            for this serving, and the size sheet gains a "Remove" row
            (only while there is something to remove). The full-width card
            keeps its − / + pair, so the design guide's "equal minus/plus"
            line now names that card only.

            Under 8.4em the disc drops to the tile's foot, where an empty
            day's size buttons sit, and would cover them. On an empty day
            it gives way there: the buttons beside it add the same water. */}
        {hasWater && (
          <IconButton
            onClick={quickAdd}
            aria-label={`Add ${servingMl} ml`}
            size="sm"
            className="absolute top-3 right-3 @max-[8.4em]:top-auto @max-[8.4em]:bottom-3 z-20 size-8 rounded-full bg-teal text-teal-foreground hover:bg-teal/90 before:absolute before:-inset-1.5 before:content-['']"
            icon={<Plus className="size-4" />}
          />
        )}
        {/* Under 8.4em the plus sits at the tile's foot. With water in the
            tile the words above it (the amount, the target, the step) can
            run that far at larger text, so the foot is kept for the plus. */}
        <div
          className={cn(
            "relative z-10 flex flex-col flex-1",
            hasWater && "@max-[8.4em]:pb-11"
          )}
        >
          {/* Card body opens the size sheet (choose a container). */}
          {/* Focus ring + 0.97 press mirror the peer tile's button
              (WeightTile.tsx). This button had NO
              focus-visible styling at all, so keyboard focus on the
              water tile was invisible while focus on the weight tile
              beside it drew a ring. The ring sits 4px outside a 12px
              inset, so the tile's `overflow-hidden` does not clip it. */}
          <button
            type="button"
            onClick={openSheet}
            aria-label={`${compactShown}. Add water, choose a container size.`}
            className="text-left rounded-lg motion-safe:active:scale-[0.97] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <div
              className={cn(
                "flex items-center gap-2 mb-1.5",
                hasWater && "pr-10 @max-[8.4em]:pr-0"
              )}
            >
              {/* The drop sits bare at the label's size, and gives its
                  room to the label under 8.4em of tile, as the weight
                  tile's does; the plus moves to the tile's empty foot:
                  at larger text it covered "Water". */}
              <WaterIcon
                filled
                className="size-3.5 shrink-0 text-teal @max-[8.4em]:hidden"
                aria-hidden="true"
              />
              {/* SectionLabel, not a hand-rolled label: the weight tile
                  beside it uses the primitive, so this one rendered
                  "Water" in sentence case next to "WEIGHT" in the
                  canonical uppercase — the same peer-tile mismatch as the
                  numeral tier below, one line up. */}
              <SectionLabel>Water</SectionLabel>
            </div>
            {/* Spaces in the text between the tile's words, so they read
                as words, as the name does; between blocks they draw
                nothing. */}{" "}
            {/* Matches the weight tile beside it, which is the canonical
                compact-tile numeral treatment (text-2xl / 800, unit at
                text-sm). This variant sat a full tier below it —
                text-xl / 700 with a text-xs unit — so two tiles of equal
                rank, in the same row, read as different ranks, and the
                pair broke DESIGN_GUIDE's "never mix 700 and 800 in the
                same visual tier". The non-compact variant below already
                uses this treatment, so the compact one was the outlier
                inside its own component too. */}
            <p className="text-2xl font-extrabold leading-none text-foreground font-figure tabular-nums">
              <RollingNumber
                value={ml}
                formatted={splitWaterVolume(ml).value}
              />
              {/* A space, not a margin: the figure and its unit read as
                  two words, as the button's name has them. */}
              <span className={cn("font-sans text-sm font-medium", quiet)}>
                {" "}
                {splitWaterVolume(ml).unit}
              </span>
              {unitDot || " "}
              {targetWords}
            </p>{" "}
            {/* The meta line, where Weight keeps its date. At rest it
                names the step: `servingMl` follows the last container
                logged, so a sighted user must be able to see whether the
                plus means 250 ml or 750. On an empty day it is unseen and
                unread: the two size buttons below already name the
                amounts, and the line said the same thing a third time. It
                still holds its place there, wrapped exactly as it would
                be, because on a narrow phone the size buttons stack and
                this tile is the taller of the pair, so a missing line
                would shrink the row and the glass with it.

                For a few seconds after a tap it becomes the way back
                instead. That job belonged to a toast for one release,
                and to a minus button before that. The toast was the
                wrong shape and the hook said so before it was written:
                "a 5-second overlay covering the surface below is a real
                cost for the most repeated, most trivially reversible
                action in the app" — and four taps stacked four of them.
                The line is already here, already this height, and covers
                nothing; the permanent version of the same job is the
                sheet's log.

                It names the newest drink RATHER than what was just
                logged, and the button takes back that same drink, so the
                two cannot disagree — no captured amount to go stale. */}
            {!showUndo && (
              <p
                aria-hidden={hasWater ? undefined : true}
                className={cn(
                  "text-micro mt-1",
                  quiet,
                  !hasWater && "invisible"
                )}
              >
                Tap + for {formatWaterVolume(servingMl)}
              </p>
            )}
          </button>
          {/* Outside the body button, for the reason the plus is: a
              button inside a button is invalid HTML. Same tier, same
              `mt-1`, and only ever one of the two renders, so the tile
              does not change height when it swaps — the grid stretches
              the weight tile beside it, and a jump there on the most
              repeated action in the app is exactly what the sync line
              was kept out of the layout to avoid.

              The hit area is widened by a pseudo-element rather than by
              padding, for the same reason: padding would grow the row.
              It is under the 44px floor, deliberately — a transient
              affordance whose permanent, full-size equivalent is the
              sheet's log, one tap away on the same tile. */}
          {/* An empty day's tile was as tall as the Weight and Steps
              tiles beside it (Steps left Home with Q31), and before the
              first drink its lower half was blank. It offers the two
              everyday sizes there instead, one tap each.
              The first drink fills the tile from the bottom, and the
              wave takes the space. */}
          {!hasWater && (
            <WaterPresetRow onPick={(presetMl) => presetAdd(presetMl)} />
          )}
          {showUndo && newestDrink && (
            <p className="text-micro mt-1 flex items-center gap-2 text-foreground">
              <span className="font-medium">
                +{formatWaterVolume(newestDrink.ml)}
              </span>
              <button
                type="button"
                onClick={() => {
                  /* The live region is keyed on the total, so the new
                     total speaks itself once the removal lands — and the
                     effect owns the single haptic for this update. */
                  announce.current = true;
                  onRemoveDrink?.(newestDrink.id);
                  setJustLogged(null);
                }}
                aria-label={`Undo ${formatWaterVolume(newestDrink.ml)}`}
                className="relative font-semibold text-foreground underline underline-offset-2 rounded before:absolute before:-inset-2 before:content-[''] active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Undo
              </button>
            </p>
          )}
        </div>
        {/* Permanently mounted, sr-only when idle — the peer tile's shape
            (WeightTile.tsx). A live region inserted with
            its text already present is commonly not announced, so the
            old conditional mount meant NEITHER the sync line nor a
            quick log ever reached a screen reader. The retry control
            moved out: a button inside a live region is re-announced on
            every update. */}
        <span
          role="status"
          className={
            syncStatus
              ? cn("relative z-10 block text-micro mt-2", quiet)
              : "sr-only"
          }
        >
          {syncStatus || announcement}
        </span>
        {syncStatus && onRetry && (
          <Button
            variant="ghost"
            className="relative z-10"
            onClick={() => {
              haptic("light");
              onRetry();
            }}
          >
            Retry sync
          </Button>
        )}
        {sheet}
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden p-4 rounded-2xl bg-card surface-flat">
      {heading}
      <m.div
        className={cn("absolute inset-0 pointer-events-none", WATER_STRENGTH)}
        style={{ background: fillBg }}
        initial={{ y: "100%" }}
        animate={{ y: `${100 - fillPercent}%` }}
        transition={FILL_RISE}
      >
        {hasWater && <WaterWave splash={rippleKey} />}
      </m.div>
      {ml > 2 * GLASS_ML && <WaterBubbles />}
      <div className="relative z-10 flex flex-wrap items-center gap-4">
        {/* Left cluster (drop + reading) opens the size sheet. */}
        <button
          type="button"
          onClick={openSheet}
          aria-label={`${shownReading}. Add water, choose a container size.`}
          className="flex items-center gap-4 flex-1 min-w-0 text-left rounded-xl motion-safe:active:scale-[0.99] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
        >
          <WaterIcon
            filled
            className="size-5 shrink-0 text-teal"
            aria-hidden="true"
          />
          <div className="flex-1 min-w-0">
            <SectionLabel>Water</SectionLabel>{" "}
            <p className="text-2xl font-extrabold leading-none text-foreground font-figure tabular-nums">
              <RollingNumber
                value={ml}
                formatted={splitWaterVolume(ml).value}
              />
              {/* A space, not a margin: the figure and its unit read as
                  two words, as the button's name has them. */}
              <span className={cn("font-sans text-sm font-medium", quiet)}>
                {" "}
                {splitWaterVolume(ml).unit}
              </span>
              {unitDot || " "}
              {targetWords}
            </p>
          </div>
        </button>
        {controls}
      </div>
      {syncStatus && (
        <div
          className={cn(
            "relative z-10 flex flex-wrap items-center gap-1 text-micro mt-2",
            quiet
          )}
        >
          <span role="status">{syncStatus}</span>
          {onRetry && (
            <Button variant="ghost" onClick={onRetry}>
              Retry sync
            </Button>
          )}
        </div>
      )}
      {sheet}
    </div>
  );
}

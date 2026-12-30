/**
 * Tropos design-system SegmentedControl primitive.
 *
 * A compact, single-select pill group — the iOS `UISegmentedControl`
 * shape: a row (or wrap) of equal-weight options where exactly one is
 * selected. Replaces the hand-rolled `<button>` pill rows that drifted
 * across the app (lift-days / race-distance selectors had NO a11y at
 * all; others hand-rolled `role="radio"` inconsistently). See
 * docs/adr/0003-ui-primitives-contract.md.
 *
 * Visual: a round grey track with one solid pill in it, the theme's ink
 * with the page's colour on it (white on dark, near-black on light), and
 * the other labels in the secondary grey (owner, 26 December 2026,
 * DESIGN_DECISIONS §14ba; it was a grey plate on dark and a white one on
 * light). `pill="quiet"` is the same pill in a soft wash of ink, for a
 * second track on a page whose first is already solid (a chart's range
 * under a page's tabs).
 * This is the ONE segmented-control language across the app (Social
 * tabs/sub-tabs/sort, Analytics section tabs + time range, plus the
 * programme/run pickers).
 *
 * The fill carries the selected state, so it is held to WCAG 1.4.11's
 * 3:1 against the track it sits in, and its label to 4.5:1 on it
 * (controlBoundaries.test.ts measures both themes). It is
 * `--segment-thumb` on every track, the Lift/Run switch included: one
 * selected state everywhere, neutral (DS10 call 1). The sport is in the
 * option's icon and word. A quiet pill is told by its label too, which
 * is in the text colour where the others are grey.
 * `emphasis="tabs"` is the second level of a page's navigation, under a
 * track control that already picks the page's part (Social's Feed, then
 * its Following / Spaces / Explore): text tabs on a hairline, the selected
 * one in the foreground colour over a 2px primary underline. Two tracks
 * stacked read as one control twice and took a quarter of the screen.
 * `layout="wrap"` drops the shared track and renders individual pills,
 * muted when unselected (a contiguous track can't wrap cleanly).
 * `layout="fill-wrap"` keeps the track and its equal parts, but a part
 * never gets narrower than its label: when the labels can no longer
 * share the row (large text on a narrow phone), the parts wrap onto a
 * second row instead of cutting the words.
 *
 * NOT for the tall multi-part "option card" pickers (plan selectors,
 * report categories) — those are a different control and are already
 * accessible; don't force them through this API.
 *
 * Accessibility: implements the full WAI-ARIA radiogroup pattern —
 *   - container `role="radiogroup"` with a REQUIRED `ariaLabel`
 *   - each option `role="radio"` + `aria-checked`
 *   - roving tabindex (only the selected option is in the tab order)
 *   - Arrow/Home/End move selection AND focus, skipping disabled
 *     options and wrapping; Space/Enter commit the focused option
 *   - 44px touch-target floor, focus ring, reduced-motion-aware
 */
import { EASE_MOVE, SPRING_SNAP } from "@/lib/motion";
import { useEffect, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { m } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { cn } from "@/lib/utils";
import { QUIET_PLATE } from "@/components/ui/buttonClasses";
import { haptic } from "@/lib/haptic";

/** Horizontal drag threshold (px) before a track press enters thumb-scrub mode. */
const SCRUB_THRESHOLD_PX = 6;
const LABEL_SLIDE = { duration: 0.335, ease: EASE_MOVE };

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: ReactNode;
  /** Per-option disable (e.g. a split that needs more lift days). */
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string | number> {
  options: SegmentedOption<T>[];
  /** Selected value. `null`/`undefined` = nothing selected yet (a settings
   *  field the user hasn't set) — renders with no active segment. */
  value: T | null | undefined;
  onChange: (value: T) => void;
  /** Optional action when the selected option is clicked or activated with
   *  Space/Enter (the Feed's sub-tabs scroll to the top on it).
   *  Arrow/Home/End navigation never reactivates the selected option. */
  onReselect?: (value: T) => void;
  /** Required accessible name for the radiogroup. */
  ariaLabel: string;
  /** `track` = the iOS track look (default). `tabs` = underlined text
   *  tabs, only for a second level under a track control (see the
   *  header). There is no filled-pill look: the one group that had it,
   *  Food's meal picker, is a chip with a menu since Food11, and
   *  `mealSlotPickerIdentity.test.tsx` keeps a second from appearing. */
  emphasis?: "track" | "tabs";
  /** `fill` = equal-width row (default); `wrap` = auto-width pills;
   *  `fill-wrap` = the equal-width row, wrapping onto more rows rather
   *  than cutting a label short. */
  layout?: "fill" | "wrap" | "fill-wrap";
  /** `sm` draws the track 42pt tall with a 36pt selected pill, while each
   *  option keeps its 44pt hit area: the button stays 44 tall and the
   *  track and pill are drawn inside it. Track emphasis, fill layout only
   *  (a page's tabs, a settings row); anything else draws the `md` track.
   *  Its parts are equal until a label would be cut, then the longer
   *  label takes what it needs, and a row too short for all of them
   *  (large text on a narrow phone) wraps. */
  size?: "md" | "sm";
  /** `quiet` for a second track on one page: its pill is a soft wash, so
   *  the page keeps one solid one. */
  pill?: "solid" | "quiet";
  /** Preserve text contrast under a moving solid pill on a row of labels. */
  clipLabels?: boolean;
  /** Use the original 80ms press and 150ms release, only where opted in. */
  refinedPress?: boolean;
  /** Disable the whole group (e.g. a write in progress). */
  disabled?: boolean;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

// The press sets the `scale` property, which transition-colors leaves
// out, so the press would snap. The default list eases it with the
// colours, at DESIGN_GUIDE §8's 150ms curve.
const OPTION_BASE = [
  "relative min-h-[44px] rounded-full text-sm",
  "disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
].join(" ");

function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  onReselect,
  ariaLabel,
  emphasis = "track",
  layout = "fill",
  size = "md",
  pill = "solid",
  clipLabels = false,
  refinedPress = false,
  disabled = false,
  className,
  ref,
}: SegmentedControlProps<T>) {
  /** The pill's fill, and the picked label's colour on it. */
  const thumb =
    pill === "quiet" ? "bg-segment-thumb-quiet" : "bg-segment-thumb";
  const thumbText =
    pill === "quiet" ? "text-foreground" : "text-segment-thumb-foreground";
  const slim = size === "sm" && emphasis === "track" && layout === "fill";
  const scrubbable =
    !disabled &&
    emphasis === "track" &&
    layout === "fill" &&
    options.length > 1;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    rect: DOMRect;
    active: boolean;
    lastIndex: number;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    return () => {
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
    };
  }, []);

  /* Where the pill was, from the option it now fills, measured as the
     tap lands: the new option's pill starts there and slides home. A
     transform, so it runs on the features every screen loads (a shared
     `layoutId` needs framer's layout features, which most screens never
     load, so the pill jumped). `to` keeps a slide from playing for a
     value changed from outside. The tabs' underline starts from the old
     tab the same way, and from its width. */
  const [slide, setSlide] = useState<{
    to: T;
    x: number;
    y: number;
    scaleX: number;
    sameWidth: boolean;
    labelOffsets?: number[];
  } | null>(null);

  const isOptionEnabled = (i: number) => !disabled && !options[i]?.disabled;
  const enabled = options.map((_, i) => i).filter(isOptionEnabled);

  const selectedIndex = options.findIndex((o) => o.value === value);
  // Roving tabindex: the selected option holds tabIndex 0; if nothing is
  // selected, the first enabled option does, so the group is still reachable.
  const tabbableIndex = selectedIndex >= 0 ? selectedIndex : (enabled[0] ?? 0);

  function focusAndSelect(targetIndex: number, activate = false) {
    const opt = options[targetIndex];
    if (!opt || !isOptionEnabled(targetIndex)) return;
    btnRefs.current[targetIndex]?.focus();
    if (opt.value !== value) {
      // The tick of a value moving, as a native segmented control gives.
      // A caller that also taps in its onChange plays once (haptic.ts).
      haptic("select");
      const from = btnRefs.current[selectedIndex];
      const to = btnRefs.current[targetIndex];
      // The pill slides only between parts of one size: a wrapped row's
      // wider part would need it to grow as well as move.
      setSlide(
        from && to && to.offsetWidth > 0
          ? {
              to: opt.value,
              x: from.offsetLeft - to.offsetLeft,
              y: from.offsetTop - to.offsetTop,
              scaleX: from.offsetWidth / to.offsetWidth,
              sameWidth: Math.abs(from.offsetWidth - to.offsetWidth) <= 1,
              labelOffsets:
                clipLabels &&
                !slim &&
                !reducedMotion &&
                options.every(
                  (o, i) =>
                    typeof o.label === "string" &&
                    btnRefs.current[i]?.offsetTop === to.offsetTop
                )
                  ? options.map(
                      (_, i) =>
                        (btnRefs.current[i]?.offsetLeft ?? 0) - to.offsetLeft
                    )
                  : undefined,
            }
          : null
      );
      onChange(opt.value);
    } else if (activate) onReselect?.(opt.value);
  }

  function handleTrackPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!scrubbable || e.button !== 0) return;
    const node = containerRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      rect,
      active: false,
      lastIndex: selectedIndex,
    };
  }

  /** The part under the finger, or the nearest along the row it is on.
   *  Measured, as a longer label can hold a wider part; equal parts where
   *  nothing is laid out. */
  function partUnder(x: number, y: number, track: DOMRect): number {
    const parts = options.map((_, i) =>
      btnRefs.current[i]?.getBoundingClientRect()
    );
    if (parts.some((part) => !part || part.width <= 0)) {
      const share = (x - track.left) / (track.width / options.length);
      return Math.max(0, Math.min(options.length - 1, Math.floor(share)));
    }
    const past = (at: number, from: number, to: number) =>
      Math.max(from - at, 0, at - to);
    let nearest = 0;
    let least = Infinity;
    parts.forEach((part, i) => {
      if (!part) return;
      // The row first, then the place along it.
      const away =
        past(y, part.top, part.bottom) * 10_000 +
        past(x, part.left, part.right);
      if (away < least) {
        least = away;
        nearest = i;
      }
    });
    return nearest;
  }

  function handleTrackPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.active) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > SCRUB_THRESHOLD_PX) {
        dragRef.current = null;
        return;
      }
      if (Math.abs(dx) < SCRUB_THRESHOLD_PX) return;
      drag.active = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    const idx = partUnder(e.clientX, e.clientY, drag.rect);
    if (idx !== drag.lastIndex && isOptionEnabled(idx)) {
      drag.lastIndex = idx;
      focusAndSelect(idx, false);
    }
  }

  function finishTrackScrub(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (!drag.active) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    suppressClickRef.current = true;
    if (suppressTimerRef.current !== null) {
      window.clearTimeout(suppressTimerRef.current);
    }
    suppressTimerRef.current = window.setTimeout(() => {
      suppressClickRef.current = false;
      suppressTimerRef.current = null;
    }, 120);
  }

  function step(direction: 1 | -1, fromIndex: number) {
    if (enabled.length === 0) return;
    const pos = enabled.indexOf(fromIndex);
    const base = pos === -1 ? (direction === 1 ? -1 : 0) : pos;
    const next = (base + direction + enabled.length) % enabled.length;
    focusAndSelect(enabled[next]);
  }

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    switch (e.key) {
      case "ArrowRight":
      case "ArrowDown":
        e.preventDefault();
        step(1, index);
        break;
      case "ArrowLeft":
      case "ArrowUp":
        e.preventDefault();
        step(-1, index);
        break;
      case "Home":
        e.preventDefault();
        if (enabled.length) focusAndSelect(enabled[0]);
        break;
      case "End":
        e.preventDefault();
        if (enabled.length) focusAndSelect(enabled[enabled.length - 1]);
        break;
      case " ":
      case "Enter":
        e.preventDefault();
        focusAndSelect(index, true);
        break;
    }
  }

  const MotionSpan = m?.span;
  const animateSlide =
    Boolean(MotionSpan) &&
    !reducedMotion &&
    emphasis === "track" &&
    layout !== "wrap";
  const thumbFrom =
    slide && slide.to === value && slide.sameWidth
      ? { x: slide.x, y: slide.y }
      : false;
  const clip = animateSlide && thumbFrom && slide?.labelOffsets;
  const animateTabUnderline =
    Boolean(MotionSpan) &&
    !reducedMotion &&
    emphasis === "tabs" &&
    layout !== "wrap";
  /* The underline is a 2px line, so it can stretch as well as move: tabs
     are as wide as their words. */
  const lineFrom =
    slide && slide.to === value
      ? { x: slide.x, y: slide.y, scaleX: slide.scaleX }
      : false;

  const setGroupRef = (node: HTMLDivElement | null) => {
    containerRef.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref && "current" in ref) {
      (ref as { current: HTMLDivElement | null }).current = node;
    }
  };

  return (
    <div
      ref={setGroupRef}
      role="radiogroup"
      aria-label={ariaLabel}
      onPointerDown={handleTrackPointerDown}
      onPointerMove={handleTrackPointerMove}
      onPointerUp={finishTrackScrub}
      onPointerCancel={finishTrackScrub}
      className={cn(
        "flex",
        scrubbable && "select-none touch-pan-y",
        // Track look for the equal-width row; wrap mode can't share a
        // single contiguous track, so it drops the track and lets each
        // pill carry its own background below.
        emphasis === "tabs"
          ? cn("border-b border-border/60", layout !== "fill" && "flex-wrap")
          : layout === "wrap"
            ? "flex-wrap gap-1.5"
            : slim
              ? /* The track is the group's own backdrop, inset 1px top
                   and bottom of the 44pt row: 42pt, with the pill 3px
                   inside it. Its corner is the card's 22px, which is a full
                   round at one row and still one shape when larger text
                   wraps it onto two. In px, and the row grows with a pill
                   that larger text makes taller, so the pill stays inside
                   it at every size. */
                "relative isolate flex-wrap gap-[2px] px-[3px] before:absolute before:inset-x-0 before:inset-y-[1px] before:-z-10 before:rounded-2xl before:bg-track dark:before:bg-muted before:content-['']"
              : cn(
                  "relative isolate gap-1 rounded-[26px] bg-track p-1 dark:bg-muted",
                  layout === "fill-wrap" && "flex-wrap"
                ),
        className
      )}
    >
      {options.map((opt, i) => {
        const selected = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            ref={(el) => {
              btnRefs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={!isOptionEnabled(i)}
            tabIndex={i === tabbableIndex ? 0 : -1}
            onClick={() => {
              if (suppressClickRef.current) {
                suppressClickRef.current = false;
                return;
              }
              focusAndSelect(i, true);
            }}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              OPTION_BASE,
              refinedPress
                ? "motion-safe:active:scale-[0.985] motion-safe:transition motion-safe:duration-150 motion-safe:active:duration-[80ms]"
                : "active:scale-[0.97] motion-safe:transition",
              "font-semibold",
              clip && selected && "z-20",
              slim && "flex-1 min-w-fit py-[4px]",
              emphasis === "tabs"
                ? "flex-1 min-w-max rounded-none px-[8px]"
                : slim
                  ? ""
                  : layout === "fill"
                    ? // Equal parts. A label that no longer fits ends in
                      // "…" on its own span below, as iOS's does, and never
                      // on the button: clipping there cut the thumb off as
                      // it slid in from the next one.
                      "flex-1 min-w-0"
                    : layout === "fill-wrap"
                      ? // Equal parts from a zero basis, none narrower than
                        // its label: the row wraps where they can't share
                        // it, and a label longer than the whole row wraps
                        // in its part rather than run out of the track. The
                        // inset is px so it doesn't grow with text.
                        "flex-1 min-w-fit px-[8px]"
                      : "px-4",
              emphasis === "tabs"
                ? selected
                  ? // The underline is the selected state: primary is over
                    // 3:1 on the page in both themes. It slides from the old
                    // tab on SPRING_SNAP; under Reduce Motion it is drawn.
                    cn(
                      "text-foreground",
                      !animateTabUnderline &&
                        "shadow-[inset_0_-2px_0_0_hsl(var(--primary))]"
                    )
                  : "text-muted-foreground hover:text-foreground"
                : slim
                  ? selected
                    ? thumbText
                    : "text-muted-foreground"
                  : selected
                    ? layout === "wrap"
                      ? "bg-segment-selected text-segment-selected-foreground segment-chip-surface"
                      : cn(thumbText, !animateSlide && thumb)
                    : // Unselected: transparent on the shared track (fill), or
                      // a pill of its own when wrapped (no track behind).
                      layout === "wrap"
                      ? cn(QUIET_PLATE, "text-muted-foreground")
                      : "text-muted-foreground"
            )}
          >
            {slim ? (
              /* The pill: 36pt, its fill the selected state as on the
                 md track. Its inset is px, so larger text
                 leaves the words the room. */
              <span
                className={cn(
                  "relative flex min-h-[36px] w-full min-w-0 items-center justify-center rounded-full px-[4px]",
                  selected && !animateSlide && thumb
                )}
              >
                {selected && animateSlide && MotionSpan && (
                  <MotionSpan
                    initial={thumbFrom}
                    animate={{ x: 0, y: 0 }}
                    transition={SPRING_SNAP}
                    aria-hidden="true"
                    className={cn("absolute inset-0 z-0 rounded-full", thumb)}
                  />
                )}
                <span className="relative z-10 block min-w-0 max-w-full truncate">
                  {opt.label}
                </span>
              </span>
            ) : animateSlide && MotionSpan ? (
              <>
                {selected && (
                  <MotionSpan
                    initial={thumbFrom}
                    animate={{ x: 0, y: 0 }}
                    transition={clip ? LABEL_SLIDE : SPRING_SNAP}
                    aria-hidden="true"
                    className={cn(
                      "absolute inset-0 rounded-full",
                      thumb,
                      clip ? "pointer-events-none z-20 overflow-hidden" : "z-0"
                    )}
                    onAnimationComplete={
                      clip
                        ? () =>
                            setSlide((current) =>
                              current === slide ? null : current
                            )
                        : undefined
                    }
                  >
                    {clip && thumbFrom && (
                      // Undo the translation on the text so only the clip moves.
                      <MotionSpan
                        initial={{ x: -thumbFrom.x }}
                        animate={{ x: 0 }}
                        transition={LABEL_SLIDE}
                        className={cn("absolute inset-0", thumbText)}
                      >
                        {options.map((o, j) => (
                          <span
                            key={o.value}
                            className="absolute inset-0 flex items-center justify-center whitespace-nowrap"
                            style={{ transform: `translateX(${clip[j]}px)` }}
                          >
                            {o.label}
                          </span>
                        ))}
                      </MotionSpan>
                    )}
                  </MotionSpan>
                )}
                <span
                  className={cn(
                    "relative z-10",
                    clip && "text-muted-foreground",
                    layout === "fill" && "block min-w-0 max-w-full truncate"
                  )}
                >
                  {opt.label}
                </span>
              </>
            ) : animateTabUnderline && MotionSpan ? (
              <>
                {opt.label}
                {selected && (
                  <MotionSpan
                    initial={lineFrom}
                    animate={{ x: 0, y: 0, scaleX: 1 }}
                    transition={SPRING_SNAP}
                    aria-hidden="true"
                    data-tab-underline=""
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left bg-[hsl(var(--primary))]"
                  />
                )}
              </>
            ) : emphasis === "track" && layout === "fill" ? (
              <span className="block min-w-0 max-w-full truncate">
                {opt.label}
              </span>
            ) : (
              opt.label
            )}
          </button>
        );
      })}
    </div>
  );
}

export { SegmentedControl };
export default SegmentedControl;

import {
  DURATION_BASE,
  DURATION_FAST,
  EASE_OUT,
  SPRING_SNAP,
} from "@/lib/motion";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
  useId,
  type ReactNode,
} from "react";
import { AnimatePresence, m, useMotionValue, animate } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { formatClock } from "@/utils/formatters";
import { THEME } from "../../lib/theme";
import {
  HUD_CAPTION,
  HUD_DESTRUCTIVE,
  HUD_SECONDARY,
  heroFontSize,
  hudTextSize,
} from "./runHudTypography";
import { haptic } from "../../lib/haptic";
import { readString, writeString } from "@/lib/localStore";
import { RUN_CONTROLS_VAR } from "@/lib/toastClearance";
import { projectAndSnap, rubberBand } from "../../lib/sheetSnap";
import {
  rollingPaceSeconds,
  totalElevationGain,
  estimateRunCalories,
  calculateSplits,
} from "../../lib/gps";
import type { GPSPoint, Split } from "../../lib/gps";
import { paceMinSec, distanceValue } from "@/lib/runLabels";
import {
  KM_PER_MILE,
  type DistanceUnit,
  distanceUnitLabel,
  elevationUnitLabel,
  paceUnitLabel,
  lapMetresFor,
  METRES_PER_MILE,
} from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { type ZoneNumber } from "../../lib/hrZones";
import { Lock, Pause, Pin, Play, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { RunControlButton } from "@/components/ui/RunControlButton";
import HoldToFinishButton from "./HoldToFinishButton";
import PaceZoneBar from "./PaceZoneBar";
import { Dialog } from "@/components/ui/Dialog";
import { elevationLabel } from "@/lib/runLabels";
import { CALORIE_UNIT } from "@/utils/formatNutrition";

// HR zone → colour ramp (cool→hot), all THEME tokens (no hex literals).
// Z1 recovery teal · Z2 easy green · Z3 aerobic amber · Z4 threshold orange ·
// Z5 max raspberry (`THEME.hrZoneMax`: not the running coral, not the error
// red). The colour is the dot beside "HR Zn"; the bpm is in the stat colour,
// as the raspberry is under 4.5:1 as words on the stats pill.
const ZONE_COLOR: Record<ZoneNumber, string> = {
  1: THEME.teal,
  2: THEME.success,
  3: THEME.amberLight,
  4: THEME.hrZoneHard,
  5: THEME.hrZoneMax,
};

export type RunHeroMetric = "time" | "pace" | "distance" | "hr";

function parseHeroMetric(saved: string | null): RunHeroMetric {
  if (
    saved === "time" ||
    saved === "pace" ||
    saved === "distance" ||
    saved === "hr"
  ) {
    return saved;
  }
  return "time";
}

interface RunBottomSheetProps {
  /** How much of the screen's foot the panel covers once it settles, in px,
   *  so the map keeps the runner in the part still showing. */
  onCoverChange?: (px: number) => void;
  /** Whether it is at either of its lower stops, which leave out the pace
   *  gauge: the page then keeps that with what else it has over the map. */
  onLoweredChange?: (lowered: boolean) => void;
  /** The height, in px, of the sheet this one takes over from (Finding
   *  GPS): the panel grows from there instead of being there at once. */
  riseFrom?: number;
  /** Bumped by a tap on the map: the panel rises to full. */
  expandRequest?: number;
  elapsed: number;
  distance: number;
  points: GPSPoint[];
  /** Monotonic revision counter bumped when live GPS fixes append to `points`. */
  pointsVersion?: number;
  formatTime: (s: number) => string;
  onPause: () => void;
  onLock: () => void;
  isPaused: boolean;
  /** The run's clock is held (paused, or auto-paused while standing
   *  still). There is no live pace then: the last half-minute of moving
   *  time ends where the person stopped, and a GPS step in it read as a
   *  pace no one runs. */
  paceHeld?: boolean;
  onResume: () => void;
  onStop: () => void;
  onDiscard?: () => void;
  /** Optional live manual-lap handler; renders a calm Lap button while active. */
  onLap?: () => void;
  manualLapCount?: number;
  /* Drives the Finish-run dialog's primary-action choice. When the live
     run is sub-threshold (the misclick case: tapped Stop at 0:05/0km),
     surface Discard run as the red primary CTA and demote ending the
     run to a small "End anyway" text link below — defaulting the
     user toward not-saving rather than routing them through the
     summary + InvalidRunReview path. Derived once in Run.tsx via
     getInvalidRunReason; the dialog never re-derives. */
  isInvalid?: boolean;
  intervalDisplay?: ReactNode;
  /** The current timed effort already owns the large clock. */
  timedEfforts?: boolean;
  /** The guided run's name, a line over the big figure. */
  name?: string;
  weightKg: number;
  /** Account uid used to scope the pinned hero telemetry preference per user. */
  uid?: string;
  /**
   * Live heart rate (bpm) and current zone, from useHeartRate. Null until a
   * live HR source streams (no web/native source yet — see heartRateSource.ts),
   * so the HR readout stays hidden rather than showing a placeholder. Wired now
   * so it lights up the moment the HealthKit plugin lands.
   */
  bpm?: number | null;
  hrZone?: 0 | ZoneNumber | null;
  /** Target pace zone for tempo/interval runs, drawn while the panel is up;
   *  the page draws it over the map once lowered (`onLoweredChange`). */
  paceZone?: {
    currentPace: number;
    targetPace: number;
    tolerance: number;
  } | null;
}

// Visible sheet height as fraction of viewport: compact, splits, full.
// The full one is the most it may take: the panel is as tall as its figures
// and buttons, and the map has the rest (until December 2026 it was always
// 91%, most of it empty, over a strip of map too thin to read).
// idx 2 = expanded timer view; idx 1 = glance bar + live splits list;
// idx 0 = compact bar (map mostly visible).
// D24 history: the original 0.4 middle detent rendered the IDENTICAL
// collapsed bar inside 341px — ~250px of empty sheet — and was removed
// (owner-delegated, 2026-08-22). This middle is its designed successor,
// built as its own change per that removal's note: the glance bar plus
// the last few splits, with the current-lap progress bar and an honest
// "splits appear after each km" line before the first lap — which is
// also what makes the state filmable on the capture rig's 150m walk.
const SNAPS: [number, number, number] = [0.13, 0.42, 0.91];
const SHEET_SPRING = SPRING_SNAP;
/** A release this long after the last move carries no speed. */
const STALE_VELOCITY_MS = 60;

/* haptic moved to the shared @/lib/haptic implementation in
   W1f, which routes through the Capacitor Haptics plugin in the
   native shell. The old `navigator.vibrate`-only inline was a
   no-op on iOS Safari — the iOS path now fires correctly. */

// ── Live split pace sparkline (last 6 splits + active lap) ────────────────────
const SPARKLINE_MAX = 6;

function SplitSparkline({
  splits,
  distance,
  unit,
  compact = false,
}: {
  splits: Split[];
  distance: number;
  unit: DistanceUnit;
  compact?: boolean;
}) {
  if (splits.length === 0) return null;
  const recent = splits.slice(-SPARKLINE_MAX);
  const paces = recent.map((s) => s.paceSeconds);
  const fastest = Math.min(...paces);
  const slowest = Math.max(...paces);
  const spread = Math.max(slowest - fastest, 10);
  const lap = unit === "mi" ? METRES_PER_MILE : 1000;
  const lapProgress = (distance % lap) / lap;
  const activeLap = Math.floor(distance / lap) + 1;
  const bestOverall = Math.min(...splits.map((s) => s.paceSeconds));

  return (
    <div
      data-testid="live-split-sparkline"
      className={compact ? "w-full mt-2" : "w-full"}
    >
      {!compact && (
        <div className="flex items-baseline justify-between mb-1">
          <p style={{ ...HUD_CAPTION }}>{distanceUnitLabel(unit)} splits</p>
          <p
            style={{
              ...HUD_CAPTION,
              color: THEME.running,
              fontFamily: "var(--font-mono)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            Best {paceMinSec(bestOverall, unit)}
          </p>
        </div>
      )}
      <div
        aria-hidden="true"
        className="flex items-end gap-1.5"
        style={{
          height: compact ? 44 : 52,
        }}
      >
        {recent.map((s) => {
          // Faster pace = taller bar (36%..100% of track height).
          const norm = 1 - (s.paceSeconds - fastest) / spread;
          const heightPct = Math.round(36 + norm * 64);
          const isBest = s.paceSeconds === bestOverall;
          const barColor = isBest
            ? THEME.running
            : norm >= 0.55
              ? THEME.routePace.average
              : THEME.routePace.slow;
          return (
            <div
              key={s.km}
              className="flex-1 h-full flex flex-col items-center justify-end gap-0.5 min-w-0"
            >
              <div className="w-full flex-1 flex items-end">
                <div
                  className="w-full rounded-t"
                  style={{
                    height: `${heightPct}%`,
                    backgroundColor: barColor,
                  }}
                />
              </div>
              <span
                style={{
                  /* A bar's number, as wide as its bar: it keeps its size. */
                  fontSize: 14,
                  lineHeight: 1,
                  fontWeight: isBest ? 700 : 500,
                  color: isBest ? "rgba(255,255,255,0.9)" : HUD_SECONDARY.color,
                  fontFamily: "var(--font-mono)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {s.km}
              </span>
            </div>
          );
        })}
        {distance > 0 && lapProgress > 0.02 && (
          <div className="flex-1 h-full flex flex-col items-center justify-end gap-0.5 min-w-0">
            <div className="w-full flex-1 flex items-end">
              <div
                className="w-full rounded-t border border-dashed"
                style={{
                  height: `${Math.round(30 + lapProgress * 60)}%`,
                  borderColor: THEME.running,
                  backgroundColor: `${THEME.running}26`,
                }}
              />
            </div>
            <span
              style={{
                fontSize: 14,
                lineHeight: 1,
                fontWeight: 700,
                color: THEME.running,
                fontFamily: "var(--font-mono)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {activeLap}*
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Splits list (middle snap) ────────────────────────────────────────────────
/** The middle detent's content — the reason it exists. Newest lap first
 *  (the lap a runner mid-run actually checks), capped at the FIVE most
 *  recent with an honest "last 5 of N" header rather than an inner
 *  scroller: the whole sheet is a pointer-drag surface, and a scrollable
 *  list inside it would fight the drag for the same gesture. The full
 *  list lives on the post-run summary. Best lap carries the coral the
 *  expanded SplitSparkline already uses for it; each later lap shows a
 *  signed delta vs the lap before (green = faster). Before the first
 *  lap completes, the current-lap progress bar plus a quiet line — the
 *  designed cold-start, not an empty box. */
const SPLITS_LIST_MAX = 5;
// Exported for the unit suite: the capture rig's 150m walk films the
// sub-first-lap state, so the ROWS branch is pinned by test instead.
export function SplitsList({
  splits,
  distance,
  unit,
}: {
  splits: Split[];
  distance: number;
  unit: DistanceUnit;
}) {
  const u = distanceUnitLabel(unit);
  if (splits.length === 0) {
    return (
      <div className="px-5 pt-1 pb-4 flex-shrink-0">
        {distance > 0 && <KmProgress distance={distance} unit={unit} />}
        <p className="text-center" style={{ ...HUD_CAPTION, marginTop: 10 }}>
          Splits appear after each {u === "mi" ? "mile" : "km"}
        </p>
      </div>
    );
  }
  const bestPace = Math.min(...splits.map((s) => s.paceSeconds));
  const recent = splits.slice(-SPLITS_LIST_MAX).reverse();
  return (
    <div className="px-5 pt-1 pb-4 flex-shrink-0">
      {distance > 0 && <KmProgress distance={distance} unit={unit} />}
      <SplitSparkline splits={splits} distance={distance} unit={unit} compact />
      <div className="flex items-baseline justify-between mt-2.5 mb-1">
        <p style={{ ...HUD_CAPTION }}>
          {splits.length > SPLITS_LIST_MAX
            ? `Splits · last ${SPLITS_LIST_MAX} of ${splits.length}`
            : "Splits"}
        </p>
        <p style={{ ...HUD_CAPTION }}>Best {paceMinSec(bestPace, unit)}</p>
      </div>
      {recent.map((s) => {
        const prev = splits[s.km - 2];
        const delta = prev
          ? Math.round(
              (s.paceSeconds - prev.paceSeconds) *
                (unit === "mi" ? KM_PER_MILE : 1)
            )
          : null;
        const isBest = s.paceSeconds === bestPace;
        return (
          <div
            key={s.km}
            className="flex items-center justify-between"
            style={{ minHeight: 32 }}
          >
            {/* Widths in em: room for "km 12" at any text size. */}
            <p style={{ ...HUD_SECONDARY, width: "3.4em" }}>
              {u} {s.km}
            </p>
            <p
              style={{
                fontSize: hudTextSize(15),
                fontWeight: 700,
                color: isBest ? THEME.running : "rgba(255,255,255,0.85)",
                fontVariantNumeric: "tabular-nums",
                fontFamily: "var(--font-mono)",
              }}
            >
              {paceMinSec(s.paceSeconds, unit)}
            </p>
            <p
              style={{
                fontSize: hudTextSize(12),
                fontWeight: 600,
                width: "4.4em",
                textAlign: "right",
                color:
                  delta === null
                    ? HUD_SECONDARY.color
                    : delta < 0
                      ? THEME.success
                      : HUD_SECONDARY.color,
                fontVariantNumeric: "tabular-nums",
                fontFamily: "var(--font-mono)",
              }}
            >
              {delta === null
                ? "—"
                : `${delta < 0 ? "−" : "+"}${formatDeltaSeconds(Math.abs(delta))}`}
            </p>
          </div>
        );
      })}
    </div>
  );
}

/** "8" → "0:08", "72" → "1:12" — split deltas read as pace-style m:ss. */
const formatDeltaSeconds = formatClock;

// ── Current km progress bar ───────────────────────────────────────────────────
function KmProgress({
  distance,
  unit,
}: {
  distance: number;
  unit: DistanceUnit;
}) {
  /* One LAP of the reader's unit, not a hardcoded kilometre — otherwise a
     miles reader gets a bar that fills on a boundary their distance
     readout never shows. */
  const lap = unit === "mi" ? METRES_PER_MILE : 1000;
  const kmDone = Math.floor(distance / lap);
  const progress = (distance % lap) / lap;
  const next = kmDone + 1;
  const u = distanceUnitLabel(unit);
  /* `w-full`: the expanded sheet centres its column, which sizes a row
     to its content, and the bar's `flex-1` then had no width at all —
     the two labels sat side by side with nothing between them. */
  return (
    <div className="flex w-full items-center gap-2">
      <p
        style={{
          ...HUD_SECONDARY,
          /* Room for "100 km" in tabular figures, so the bar does not move
             as the count gains a digit. */
          width: "3.7em",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {`${kmDone} ${u}`}
      </p>
      <div
        className="flex-1 h-1 rounded-full overflow-hidden"
        style={{ background: "rgba(255,255,255,0.08)" }}
      >
        {/* Full width, slid into place: a transform, not a layout
            change, on a bar that moves with every GPS fix. */}
        <div
          className="h-full w-full rounded-full transition-transform duration-300"
          style={{
            transform: `translateX(${(progress - 1) * 100}%)`,
            background: THEME.running,
          }}
        />
      </div>
      <p
        style={{
          ...HUD_SECONDARY,
          width: "3.7em",
          textAlign: "right",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {`${next} ${u}`}
      </p>
    </div>
  );
}

// ── One figure under the big one ──────────────────────────────────────────────
/** A caption on the lowered panel, whose height is a share of the screen's:
 *  one line's height at every text size, so larger text keeps the bar's. */
const LOWERED_CAPTION = { ...HUD_CAPTION, lineHeight: "20px" } as const;

/** What a pace reads while there is none. */
const NO_PACE = "--:--";

/** Every figure under the big one is drawn by this, at one size, with its
 *  word beneath: no tile, no box. In px, so three still fit across 320px:
 *  "1:23:45" is the widest. */
const FIGURE_STYLE = {
  fontSize: "clamp(24px, 7.6vw, 32px)",
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
  fontFamily: "var(--font-figure)",
  lineHeight: 1.05,
} as const;

function FigureText({
  value,
  unit,
  caption,
  dim = false,
  testId,
  zoneColour = null,
}: {
  value: string;
  unit?: string;
  caption: string;
  dim?: boolean;
  testId?: string;
  zoneColour?: string | null;
}) {
  return (
    <>
      <span
        data-testid={testId}
        className="whitespace-nowrap"
        style={{
          ...FIGURE_STYLE,
          color: dim ? HUD_SECONDARY.color : "hsl(var(--stage-foreground))",
        }}
      >
        {value}
        {unit && (
          <span
            style={{
              fontFamily: "var(--font-sans)",
              fontSize: HUD_CAPTION.fontSize,
              fontWeight: 500,
              color: HUD_CAPTION.color,
            }}
          >
            {" "}
            {unit}
          </span>
        )}
      </span>
      <span
        className="mt-1 flex items-center justify-center gap-1 whitespace-nowrap"
        style={{ ...HUD_CAPTION, lineHeight: 1.2 }}
      >
        {zoneColour && (
          <span
            aria-hidden="true"
            data-testid="hr-zone-dot"
            style={{
              width: 8,
              height: 8,
              borderRadius: 99,
              background: zoneColour,
            }}
          />
        )}
        <span>{caption}</span>
      </span>
    </>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function RunBottomSheet({
  onCoverChange,
  onLoweredChange,
  riseFrom = 0,
  expandRequest = 0,
  elapsed,
  distance,
  points,
  pointsVersion,
  formatTime,
  onPause,
  onLock,
  isPaused,
  paceHeld = false,
  onResume,
  onStop,
  onDiscard,
  onLap,
  manualLapCount = 0,
  isInvalid = false,
  intervalDisplay,
  timedEfforts = false,
  name,
  weightKg,
  uid,
  bpm = null,
  hrZone = null,
  paceZone = null,
}: RunBottomSheetProps) {
  const zoneColour = hrZone && hrZone >= 1 ? ZONE_COLOR[hrZone] : null;
  const unit = useDistanceUnit();
  const [snapIdx, setSnapIdx] = useState<0 | 1 | 2>(2);
  const heroStorageKey = `${uid ?? "anon"}:tropos.run.hudHero`;
  const [heroMetric, setHeroMetric] = useState<RunHeroMetric>(() =>
    parseHeroMetric(readString(heroStorageKey))
  );
  const [seenHeroKey, setSeenHeroKey] = useState(heroStorageKey);
  if (heroStorageKey !== seenHeroKey) {
    setSeenHeroKey(heroStorageKey);
    setHeroMetric(parseHeroMetric(readString(heroStorageKey)));
  }
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  const stopTitleId = useId();
  const isExpanded = snapIdx === 2;
  const activeHero: RunHeroMetric =
    heroMetric === "hr" && bpm == null ? "time" : heroMetric;
  const pinHeroMetric = (metric: RunHeroMetric) => {
    setHeroMetric(metric);
    writeString(heroStorageKey, metric);
    haptic("select");
  };
  // A tap on the map raises a lowered panel (the map itself takes pans and
  // pinches, so nothing covers it any more). Adjusted while rendering, as
  // React advises for state that follows a prop.
  const [seenExpandRequest, setSeenExpandRequest] = useState(expandRequest);
  if (expandRequest !== seenExpandRequest) {
    setSeenExpandRequest(expandRequest);
    if (snapIdx !== 2) setSnapIdx(2);
  }
  const isSplitsView = snapIdx === 1;

  // ── Draggable bottom sheet ────────────────────────────────────────────
  // Was a touchstart→touchend Y-delta wired ONLY to the 36px handle: tiny
  // target, no live feedback, and — with no touch-action — the browser
  // scrolled / rubber-banded the page underneath mid-drag ("it just swipes
  // the page"). Now the WHOLE sheet is a pointer-drag surface that follows
  // the finger and snaps with momentum; touch-action:none stops the page
  // from moving while you drag.
  const [vh, setVh] = useState(() =>
    typeof window !== "undefined" ? window.innerHeight : 800
  );
  useEffect(() => {
    const onResize = () => setVh(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  // Sheet `top` in px for each snap (smaller top = taller sheet).
  const handleRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  /** The expanded view's own height, handle included; null until measured. */
  const [contentH, setContentH] = useState<number | null>(null);
  /** Its row of buttons and Pause; null until measured. */
  const [footH, setFootH] = useState<number | null>(null);
  /** The lowered bar's, handle included; 0 until it is first shown. */
  const [barH, setBarH] = useState(0);
  useLayoutEffect(() => {
    const content = contentRef.current;
    const foot = footRef.current;
    if (!content || !foot || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const h =
        content.offsetHeight +
        foot.offsetHeight +
        (handleRef.current?.offsetHeight ?? 0);
      if (content.offsetHeight > 0) setContentH(h);
      setFootH(foot.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    observer.observe(foot);
    return () => observer.disconnect();
  }, [isExpanded]);
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const measure = () =>
      setBarH(bar.offsetHeight + (handleRef.current?.offsetHeight ?? 0));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [isExpanded]);
  const snapTops = useMemo(
    () =>
      SNAPS.map((s, i) => {
        const tallest = s * vh;
        // A short phone's 13% cut the bar's captions and Pause off, and
        // larger text more of them.
        if (i === 0) return vh - Math.max(tallest, barH);
        // Never shorter than the splits view under it.
        return (
          vh -
          (i === 2 && contentH !== null
            ? Math.min(tallest, Math.max(contentH, SNAPS[1] * vh + 1))
            : tallest)
        );
      }),
    [vh, contentH, barH]
  );
  const top = useMotionValue(riseFrom > 0 ? vh - riseFrom : snapTops[snapIdx]);
  // The first measurement places the panel; only later ones move it. One
  // that rises from another sheet is moved by every one.
  const placedRef = useRef(riseFrom > 0);
  useLayoutEffect(() => {
    if (placedRef.current || contentH === null) return;
    placedRef.current = true;
    top.jump(snapTops[snapIdx]);
  }, [contentH, snapIdx, snapTops, top]);
  const covered = Math.round(vh - snapTops[snapIdx]);
  /* Not before the open panel is measured: it stands at its tallest until
     then, and the map would start for the top of the screen and come back. */
  const measuring =
    snapIdx === 2 && contentH === null && typeof ResizeObserver !== "undefined";
  useEffect(() => {
    if (!measuring) onCoverChange?.(covered);
  }, [covered, measuring, onCoverChange]);
  useEffect(() => {
    onLoweredChange?.(!isExpanded);
  }, [isExpanded, onLoweredChange]);
  /* A toast stands clear of the run's buttons: above the foot while the
     panel is open, above the whole panel while it is lowered, when Pause is
     on its top edge. */
  const toastFloor = snapIdx === 2 ? footH : covered;
  useLayoutEffect(() => {
    if (toastFloor === null) return;
    const root = document.documentElement.style;
    root.setProperty(RUN_CONTROLS_VAR, `${toastFloor}px`);
    return () => {
      root.removeProperty(RUN_CONTROLS_VAR);
    };
  }, [toastFloor]);
  const draggingRef = useRef(false);
  const dragStartY = useRef(0);
  const dragStartTop = useRef(0);
  const lastY = useRef(0);
  const lastT = useRef(0);
  const velRef = useRef(0);

  // Settle to the active snap when it changes externally (tap-to-expand,
  // keyboard, viewport resize) — never while a drag is in flight.
  useEffect(() => {
    if (draggingRef.current) return;
    const controls = animate(top, snapTops[snapIdx], SHEET_SPRING);
    return () => controls.stop();
  }, [snapIdx, snapTops, top]);

  const onSheetPointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    const isHandle = Boolean(target.closest("[data-sheet-handle]"));
    if (!isHandle) {
      // Let interactive controls keep their taps — don't hijack into a drag.
      if (target.closest("button,[role='button'],a,input,select,textarea")) {
        return;
      }
      // Let overflowing scroll containers scroll natively on touch; the
      // drag handle (and non-overflowing sheet surface) still resizes the sheet.
      const scrollHost = target.closest<HTMLElement>("[data-sheet-scroll]");
      if (scrollHost && scrollHost.scrollHeight > scrollHost.clientHeight + 2) {
        return;
      }
    }
    draggingRef.current = true;
    // Caught mid-settle: the spring stops where the sheet is, so the
    // finger takes it from there rather than fighting it for the frames.
    top.stop();
    dragStartY.current = e.clientY;
    dragStartTop.current = top.get();
    lastY.current = e.clientY;
    lastT.current = e.timeStamp;
    velRef.current = 0;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* setPointerCapture can throw if the pointer already released */
    }
  };
  const onSheetPointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    const minTop = snapTops[SNAPS.length - 1];
    const maxTop = snapTops[0];
    const raw = dragStartTop.current + (e.clientY - dragStartY.current);
    // Past the tallest or the shortest stop the sheet still gives, less
    // the further it goes, as an iOS sheet does, and springs back on
    // release.
    const next =
      raw < minTop
        ? minTop - rubberBand(minTop - raw, vh)
        : raw > maxTop
          ? maxTop + rubberBand(raw - maxTop, vh)
          : raw;
    top.set(next);
    const dt = e.timeStamp - lastT.current;
    if (dt > 0) velRef.current = ((e.clientY - lastY.current) / dt) * 1000;
    lastY.current = e.clientY;
    lastT.current = e.timeStamp;
  };
  const onSheetPointerUp = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    // The speed is the last move's, and pointermove stops when the finger
    // does: drag, hold still, then lift, and that old speed flung the
    // panel on to the next stop. A finger still for 60 ms has no speed
    // (the weight dial's rule).
    const velocity =
      e.timeStamp - lastT.current > STALE_VELOCITY_MS ? 0 : velRef.current;
    const target = projectAndSnap(top.get(), velocity, snapTops) as 0 | 1 | 2;
    if (target !== snapIdx) {
      setSnapIdx(target);
      haptic("light");
    } else {
      // Same snap — settle back (the effect won't re-fire: snapIdx unchanged).
      animate(top, snapTops[snapIdx], SHEET_SPRING);
    }
  };

  const pace =
    distance < 10 ? NO_PACE : paceMinSec((elapsed / distance) * 1000, unit);
  const trailKey = pointsVersion ?? points.length;
  /* Rolling 30s pace = "what am I doing right now" — the live signal
     runners actually want during a run. The all-time average lags
     badly once you've banked a few km, so it's demoted to a small
     "AVG" caption beneath the live pace. The post-run summary still
     records the all-time average — that's the right number for the
     historical entry. */
  const rawRollingPaceS = useMemo(
    () => rollingPaceSeconds(points, 30),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trailKey tracks in-place trail pushes alongside array replacement
    [points, trailKey]
  );
  const livePaceS = isPaused || paceHeld ? null : rawRollingPaceS;
  const livePace = livePaceS === null ? NO_PACE : paceMinSec(livePaceS, unit);
  const calories = estimateRunCalories(distance, weightKg);
  const elevation = useMemo(
    () => totalElevationGain(points),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trailKey tracks in-place trail pushes alongside array replacement
    [points, trailKey]
  );
  /* Live splits are cut on the READER's lap — a mile runner watching the
     strip wants mile splits, not kilometres relabelled. The SAVED record
     stays metric (Run.tsx uses SPLIT_LAP_IS_METRIC); this is display. */
  const splits = useMemo(
    () => calculateSplits(points, lapMetresFor(unit)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trailKey tracks in-place trail pushes alongside array replacement
    [points, trailKey, unit]
  );

  // Mid-run split milestone pill (Apple Workout / NRC / Strava): announces
  // each newly completed km/mi at the top of the HUD for 4.5s without making
  // the runner drag the sheet up. Initializes to `splits.length` so a resumed
  // run never replays old splits on mount.
  const reducedMotion = useReducedMotion();
  const [seenSplits, setSeenSplits] = useState(splits.length);
  const [splitBanner, setSplitBanner] = useState<{
    split: Split;
    deltaS: number | null;
    isFastest: boolean;
  } | null>(null);
  if (splits.length !== seenSplits) {
    setSeenSplits(splits.length);
    if (splits.length > seenSplits) {
      const latest = splits[splits.length - 1];
      const prev = splits.length >= 2 ? splits[splits.length - 2] : null;
      const bestPace = Math.min(...splits.map((s) => s.paceSeconds));
      const paceFactor = unit === "mi" ? KM_PER_MILE : 1;
      setSplitBanner({
        split: latest,
        deltaS: prev
          ? Math.round((latest.paceSeconds - prev.paceSeconds) * paceFactor)
          : null,
        isFastest: splits.length >= 2 && latest.paceSeconds === bestPace,
      });
    }
  }
  useEffect(() => {
    if (!splitBanner) return;
    haptic("split");
    const timer = window.setTimeout(() => setSplitBanner(null), 4500);
    return () => window.clearTimeout(timer);
  }, [splitBanner]);

  return (
    <>
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed left-[var(--safe-left)] right-[var(--safe-right)] top-[calc(var(--safe-top)+0.75rem)] z-50 flex justify-center px-4"
      >
        <AnimatePresence>
          {splitBanner && (
            <m.button
              key={`split-${splitBanner.split.km}`}
              type="button"
              data-motion-driven
              data-testid="live-split-banner"
              /* The split itself, then what a tap does: the region reads
                 out this label, not the text inside. */
              aria-label={`${[
                `${distanceUnitLabel(unit)} ${splitBanner.split.km}`,
                `${paceMinSec(splitBanner.split.paceSeconds, unit)} ${paceUnitLabel(unit)}`,
                splitBanner.isFastest
                  ? "fastest"
                  : splitBanner.deltaS
                    ? `${Math.abs(splitBanner.deltaS)} s ${splitBanner.deltaS < 0 ? "faster" : "slower"}`
                    : null,
              ]
                .filter(Boolean)
                .join(", ")}. Dismiss`}
              onClick={() => setSplitBanner(null)}
              initial={
                reducedMotion ? false : { opacity: 0, y: -16, scale: 0.96 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                reducedMotion ? undefined : { opacity: 0, y: -10, scale: 0.98 }
              }
              whileTap={reducedMotion ? undefined : { scale: 0.97 }}
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { duration: DURATION_BASE, ease: EASE_OUT }
              }
              className="pointer-events-auto flex min-h-[44px] max-w-[calc(100vw-2rem)] flex-wrap items-center justify-center gap-x-2.5 gap-y-1 rounded-2xl border border-white/15 bg-stage-raised/95 px-4 py-2 text-center text-white elevated-shadow backdrop-blur-md transparency-reduce:backdrop-blur-none transparency-reduce:bg-stage-raised"
            >
              <span className="text-xs font-semibold text-white/70">
                {distanceUnitLabel(unit)} {splitBanner.split.km}
              </span>
              <span className="font-mono text-sm font-bold tabular-nums text-white">
                {paceMinSec(splitBanner.split.paceSeconds, unit)}{" "}
                {paceUnitLabel(unit)}
              </span>
              {splitBanner.isFastest ? (
                <span className="rounded-full bg-running-fill px-2 py-0.5 text-xs font-semibold text-white">
                  Fastest
                </span>
              ) : splitBanner.deltaS !== null && splitBanner.deltaS !== 0 ? (
                <span
                  className="font-mono text-xs font-semibold tabular-nums"
                  style={{
                    color:
                      splitBanner.deltaS < 0
                        ? THEME.success
                        : HUD_SECONDARY.color,
                  }}
                >
                  {splitBanner.deltaS < 0
                    ? `−${Math.abs(splitBanner.deltaS)} s`
                    : `+${splitBanner.deltaS} s`}
                </span>
              ) : null}
            </m.button>
          )}
        </AnimatePresence>
      </div>

      {/* No layer over the map when the panel is lowered: the map takes
          pans and pinches, as Strava's and Nike Run Club's do mid-run
          (its Recenter brings the runner back), and a tap on it raises
          the panel through `expandRequest` (DESIGN_GUIDE
          §14h). The grip still raises it by keyboard. */}
      <m.div
        /* The panel's ground runs to the screen's edges; its figures keep
           clear of the iPhone Duo's side column (0 on a portrait iPhone). */
        className="fixed left-0 right-0 bottom-0 z-40 flex flex-col rounded-t-[28px] pl-[var(--safe-left)] pr-[var(--safe-right)]"
        style={{
          top,
          background: `linear-gradient(180deg, ${THEME.surface} 0%, ${THEME.bg} 100%)`,
          boxShadow: "0 -12px 60px rgba(0,0,0,0.7)",
          borderTop: "1px solid rgba(255,255,255,0.07)",
          touchAction: "none",
        }}
        onPointerDown={onSheetPointerDown}
        onPointerMove={onSheetPointerMove}
        onPointerUp={onSheetPointerUp}
        onPointerCancel={onSheetPointerUp}
      >
        {/* Drag handle — the whole sheet is draggable now, but the handle
            stays as the visible affordance + a keyboard target. */}
        <div
          // The sheet is the run's dark stage in both themes, so its focus
          // ring is the running coral (5:1 on it), not the lifting purple
          // with a page-coloured offset.
          ref={handleRef}
          data-sheet-handle
          className="flex justify-center pt-3 pb-2 cursor-grab active:cursor-grabbing select-none flex-shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-running"
          role="button"
          tabIndex={0}
          aria-label="Drag to resize the run panel"
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" && snapIdx < 2) {
              setSnapIdx((snapIdx + 1) as 0 | 1 | 2);
              haptic("light");
            } else if (e.key === "ArrowDown" && snapIdx > 0) {
              setSnapIdx((snapIdx - 1) as 0 | 1 | 2);
              haptic("light");
            }
          }}
        >
          <div
            style={{
              width: 40,
              height: 5,
              borderRadius: 99,
              background: "rgba(255,255,255,0.22)",
            }}
          />
        </div>

        {/* ── EXPANDED VIEW ── */}
        {isExpanded &&
          (() => {
            const metricItems: Record<
              RunHeroMetric,
              {
                key: RunHeroMetric;
                value: string;
                unit?: string;
                caption: string;
                pinLabel: string;
              }
            > = {
              time: {
                key: "time",
                value: formatTime(elapsed),
                caption: isPaused ? "Paused" : "Time",
                pinLabel: "elapsed time",
              },
              distance: {
                key: "distance",
                value: distanceValue(distance, unit, 2),
                unit: distanceUnitLabel(unit),
                caption: "Distance",
                pinLabel: "distance",
              },
              pace: {
                key: "pace",
                value: livePace,
                unit: paceUnitLabel(unit),
                caption: "Pace",
                pinLabel: "live pace",
              },
              hr: {
                key: "hr",
                value: bpm != null ? String(bpm) : "--",
                unit: "bpm",
                caption: zoneColour ? `HR Z${hrZone}` : "HR",
                pinLabel: "heart rate",
              },
            };

            const availableKeys: RunHeroMetric[] =
              bpm != null
                ? ["time", "distance", "pace", "hr"]
                : ["time", "distance", "pace"];
            const hero = metricItems[activeHero];
            const secondaryMetrics = availableKeys
              .filter((k) => k !== activeHero)
              .map((k) => metricItems[k]);

            /* The last whole lap's pace stands where the heart rate goes when
               there is one, so the block is always two rows of three. */
            const lastSplit = splits[splits.length - 1];
            const plainFigures: {
              key: string;
              value: string;
              unit?: string;
              caption: string;
            }[] = [
              { key: "avg", value: pace, caption: "Average" },
              ...(bpm != null
                ? []
                : [
                    {
                      key: "last-split",
                      value: lastSplit
                        ? paceMinSec(lastSplit.paceSeconds, unit)
                        : NO_PACE,
                      caption: unit === "mi" ? "Last mile" : "Last km",
                    },
                  ]),
              {
                key: "elev",
                value: elevationLabel(elevation, unit, false),
                unit: elevationUnitLabel(unit),
                caption: "Climb",
              },
              {
                key: "calories",
                value: String(calories),
                /* The unit the run summary and run pages print. */
                caption: CALORIE_UNIT,
              },
            ];

            return (
              <>
                <div
                  data-sheet-scroll
                  className="min-h-0 flex-1 overflow-y-auto touch-pan-y"
                >
                  <div
                    ref={contentRef}
                    className={`flex flex-col ${timedEfforts ? "gap-2" : "gap-[20px]"} px-[20px] pb-[8px] pt-[4px]`}
                  >
                    {intervalDisplay}
                    {paceZone && (
                      <PaceZoneBar
                        currentPace={paceZone.currentPace}
                        targetPace={paceZone.targetPace}
                        tolerance={paceZone.tolerance}
                      />
                    )}

                    {/* The big figure: tap another to put it here. */}
                    <m.div
                      key={hero.key}
                      data-testid={`run-hero-${hero.key}`}
                      initial={
                        reducedMotion ? false : { opacity: 0.65, scale: 0.94 }
                      }
                      animate={{ opacity: 1, scale: 1 }}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { duration: DURATION_FAST, ease: EASE_OUT }
                      }
                      className="text-center"
                    >
                      {name && (
                        <p className="mb-2" style={{ ...HUD_SECONDARY }}>
                          {name}
                        </p>
                      )}
                      <div className="inline-flex items-baseline justify-center gap-1.5">
                        <p
                          data-testid={
                            hero.key === "time" ? "run-hud-time" : undefined
                          }
                          style={{
                            fontSize: timedEfforts
                              ? 36
                              : heroFontSize(hero.value),
                            fontWeight: 700,
                            fontVariantNumeric: "tabular-nums",
                            fontFamily: "var(--font-figure)",
                            color: isPaused
                              ? HUD_SECONDARY.color
                              : THEME.running,
                            lineHeight: 0.9,
                            letterSpacing: "-0.02em",
                          }}
                        >
                          {hero.value}
                        </p>
                        {hero.unit && (
                          <span
                            style={{
                              fontSize: 18,
                              fontWeight: 600,
                              color: HUD_CAPTION.color,
                              fontFamily: "var(--font-sans)",
                            }}
                          >
                            {hero.unit}
                          </span>
                        )}
                      </div>
                      <p
                        className="mt-1.5 flex items-center justify-center gap-1.5"
                        style={{ ...HUD_CAPTION }}
                      >
                        {hero.key === "hr" && zoneColour && (
                          <span
                            aria-hidden="true"
                            data-testid="hr-zone-dot"
                            style={{
                              width: 9,
                              height: 9,
                              borderRadius: 99,
                              background: zoneColour,
                            }}
                          />
                        )}
                        {/* The big figure is the one pinned: a tap on any
                            of the first three below pins that instead. */}
                        <Pin
                          className="size-[14px]"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                        <span>{hero.caption}</span>
                      </p>
                    </m.div>

                    {/* Every other figure, two rows of three at one size. The
                      ones that can be the big figure are buttons. */}
                    <div className="grid grid-cols-3 gap-y-[16px]">
                      {secondaryMetrics.map((mItem) => {
                        const caption =
                          mItem.key === "distance"
                            ? distanceUnitLabel(unit)
                            : mItem.key === "pace"
                              ? `Pace ${paceUnitLabel(unit)}`
                              : mItem.caption;
                        /* The figure first, as it is drawn: a label takes
                           the place of the text inside the button, and one
                           that said only what a tap does hid the number. */
                        const reads =
                          mItem.value === NO_PACE
                            ? `${caption}, no reading`
                            : `${mItem.value} ${caption}`;
                        return (
                          <Button
                            key={mItem.key}
                            type="button"
                            variant="ghost"
                            data-testid={`run-metric-tile-${mItem.key}`}
                            aria-label={`${reads}. Pin ${mItem.pinLabel} as main figure`}
                            onClick={() => pinHeroMetric(mItem.key)}
                            className="h-auto min-h-11 flex-col items-center justify-center gap-0 rounded-xl p-0 text-center font-normal hover:bg-white/10 focus-visible:ring-running"
                          >
                            <FigureText
                              value={mItem.value}
                              caption={caption}
                              dim={mItem.key === "time" && isPaused}
                              testId={
                                mItem.key === "time"
                                  ? "run-hud-time"
                                  : undefined
                              }
                              zoneColour={
                                mItem.key === "hr" ? zoneColour : null
                              }
                            />
                          </Button>
                        );
                      })}
                      {plainFigures.map((figure) => (
                        <div
                          key={figure.key}
                          data-testid={`run-figure-${figure.key}`}
                          className="flex min-h-11 flex-col items-center justify-center"
                        >
                          <FigureText
                            value={figure.value}
                            unit={figure.unit}
                            caption={figure.caption}
                          />
                        </div>
                      ))}
                    </div>

                    {distance > 0 && (
                      <KmProgress distance={distance} unit={unit} />
                    )}
                    <SplitSparkline
                      splits={splits}
                      distance={distance}
                      unit={unit}
                    />
                  </div>
                </div>
                {/* The run's buttons, in the workout's order: the small
                      ones in a row of equals, then the one that matters
                      along the foot, where Pause becomes Resume. Each names
                      its action in full for a screen reader. Outside the
                      part that scrolls: on a small phone the figures give
                      way, never Pause. */}
                <div
                  ref={footRef}
                  data-sheet-foot
                  className="flex shrink-0 flex-col gap-[12px] px-[20px] pb-[calc(16px+var(--safe-bottom))] pt-[12px]"
                >
                  <div className="flex gap-[12px]">
                    {!isPaused && (
                      <RunControlButton
                        aria-label="Lock screen"
                        label="Lock"
                        size="sm"
                        onClick={() => {
                          onLock();
                          haptic("light");
                        }}
                        icon={<Lock className="size-[18px]" />}
                      />
                    )}
                    {!isPaused && onLap && (
                      <RunControlButton
                        aria-label={
                          manualLapCount > 0
                            ? `Mark lap ${manualLapCount + 1}`
                            : "Mark lap"
                        }
                        label={
                          manualLapCount > 0
                            ? `Lap ${manualLapCount + 1}`
                            : "Lap"
                        }
                        size="sm"
                        onClick={onLap}
                        icon={<RotateCw className="size-[18px]" />}
                      />
                    )}
                    {/* A hold finishes; a tap, a key or a screen reader
                          opens "Finish run?", which has Discard too. Grey,
                          not red: finishing keeps the run. */}
                    <HoldToFinishButton
                      onFinish={onStop}
                      onRequestConfirm={() => {
                        haptic("light");
                        setShowStopConfirm(true);
                      }}
                    />
                  </div>
                  {isPaused ? (
                    <RunControlButton
                      aria-label="Resume run"
                      label="Resume"
                      variant="primary"
                      onClick={() => {
                        onResume();
                        haptic("medium");
                      }}
                      icon={<Play className="size-[22px] fill-current" />}
                    />
                  ) : (
                    <RunControlButton
                      aria-label="Pause run"
                      label="Pause"
                      variant="filled"
                      onClick={() => {
                        onPause();
                        haptic("medium");
                      }}
                      icon={<Pause className="size-[22px] fill-current" />}
                    />
                  )}
                </div>
              </>
            );
          })()}

        {/* ── COLLAPSED BAR ── (both lower snaps: alone at compact, the
            glance row above the splits list at the middle detent) */}
        {!isExpanded && (
          <div
            ref={barRef}
            data-sheet-bar
            className="flex items-center justify-between px-5 py-3 flex-shrink-0"
          >
            <div className="text-center">
              <p
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  color: isPaused ? HUD_SECONDARY.color : "white",
                  fontVariantNumeric: "tabular-nums",
                  fontFamily: "var(--font-figure)",
                }}
              >
                {formatTime(elapsed)}
              </p>
              <p style={LOWERED_CAPTION}>{isPaused ? "Paused" : "Time"}</p>
            </div>
            <div className="text-center">
              <p
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  color: THEME.running,
                  fontVariantNumeric: "tabular-nums",
                  fontFamily: "var(--font-figure)",
                }}
              >
                {distanceValue(distance, unit, 2)}
              </p>
              <p style={LOWERED_CAPTION}>{distanceUnitLabel(unit)}</p>
            </div>
            <div className="text-center">
              <p
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  color: "white",
                  fontVariantNumeric: "tabular-nums",
                  fontFamily: "var(--font-figure)",
                }}
              >
                {livePace}
              </p>
              <p style={LOWERED_CAPTION}>{paceUnitLabel(unit)}</p>
            </div>
            <RunControlButton
              aria-label={isPaused ? "Resume run" : "Pause run"}
              variant={isPaused ? "primary" : "filled"}
              size="sm"
              className="w-[56px] shrink-0"
              onClick={() => {
                if (isPaused) {
                  onResume();
                } else {
                  onPause();
                }
                haptic("medium");
              }}
              icon={
                isPaused ? (
                  <Play className="size-5 fill-current" />
                ) : (
                  <Pause className="size-5 fill-current" />
                )
              }
            />
          </div>
        )}

        {/* ── SPLITS LIST (middle snap only) ── */}
        {isSplitsView && (
          <div
            data-sheet-scroll
            className="min-h-0 flex-1 overflow-y-auto touch-pan-y pb-[calc(1rem+var(--safe-bottom))]"
          >
            <SplitsList splits={splits} distance={distance} unit={unit} />
          </div>
        )}
      </m.div>
      {/* Sprint 3: stop-confirmation migrated onto the shared <Dialog>
          primitive. Pre-Sprint-3 this modal had no escape-to-close
          handler — useFocusTrap was wired but Escape did nothing.
          Dialog adds escape + backdrop dismiss (closeOnBackdrop=false
          here because the dark run surface is intentional and a
          mis-tap on the backdrop shouldn't cancel out of "Finish run?").
          Bespoke dark surface styling is forwarded via Dialog's
          className prop; the title is rendered inline (not via the
          `title` prop) because the run surface needs white centred
          large text, not the default text-foreground/text-base. */}
      <Dialog
        open={showStopConfirm}
        onClose={() => setShowStopConfirm(false)}
        labelledBy={stopTitleId}
        size="sm"
        role="alertdialog"
        closeOnBackdrop={false}
        className="!bg-transparent !p-0 !shadow-none"
      >
        <div
          className="p-6 rounded-2xl"
          style={{
            background: THEME.surface,
            border: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <h3
            id={stopTitleId}
            className="text-h3 font-bold text-white text-center mb-4"
          >
            Finish run?
          </h3>
          <div className="flex flex-wrap justify-around gap-3 mb-6">
            <div className="text-center">
              <p
                className="text-2xl font-bold font-figure text-white"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {distanceValue(distance, unit, 2)}
              </p>
              <p style={{ ...HUD_CAPTION }}>{distanceUnitLabel(unit)}</p>
            </div>
            <div className="text-center">
              <p
                className="text-2xl font-bold font-figure text-white"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {formatTime(elapsed)}
              </p>
              <p style={{ ...HUD_CAPTION }}>Time</p>
            </div>
            <div className="text-center">
              <p
                className="text-2xl font-bold font-figure text-white"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {pace}
              </p>
              {/* The reader's unit, as the bar behind this dialog says it:
                  the pace above is converted, so its label must be too. */}
              <p style={{ ...HUD_CAPTION }}>{paceUnitLabel(unit)}</p>
            </div>
          </div>
          {/* Primary-action swap: for sub-threshold runs the safest
              default is to discard, so Discard run becomes the red
              CTA and ending the run drops to a small text link
              ("Review anyway"). DOM order matches visual priority
              so VoiceOver reaches the primary action first. The
              link calls onStop() and routes to RunSummary /
              InvalidRunReview — it does NOT save the run, so
              "Save anyway" would lie. "Review anyway" is honest
              about what happens next: the user gets to see the
              summary screen and choose then. */}
          {isInvalid && onDiscard ? (
            <div className="space-y-2">
              <Button
                variant="destructive"
                fullWidth
                onClick={() => {
                  haptic("warning");
                  setShowStopConfirm(false);
                  onDiscard();
                }}
                className="min-h-12 focus-visible:ring-white focus-visible:ring-offset-black"
              >
                Discard run
              </Button>
              <Button
                variant="ghost"
                fullWidth
                onClick={() => {
                  haptic("light");
                  setShowStopConfirm(false);
                }}
                className="min-h-12 border border-white/20 text-white/85 hover:bg-white/10 hover:text-white focus-visible:ring-white focus-visible:ring-offset-black"
              >
                Keep going
              </Button>
              <Button
                variant="ghost"
                size="sm"
                fullWidth
                onClick={() => {
                  haptic("light");
                  setShowStopConfirm(false);
                  onStop();
                }}
                className="min-h-11 font-medium text-white/75 hover:bg-white/10 hover:text-white focus-visible:ring-white focus-visible:ring-offset-black"
              >
                Review anyway
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Button
                variant="sport"
                fullWidth
                onClick={() => {
                  setShowStopConfirm(false);
                  onStop();
                }}
                /* Ending keeps the run, so it is the run's own button;
                   red belongs to Discard, which deletes it. */
                className="min-h-12 focus-visible:ring-white focus-visible:ring-offset-black"
              >
                Finish run
              </Button>
              {onDiscard && (
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => {
                    haptic("warning");
                    setShowStopConfirm(false);
                    onDiscard();
                  }}
                  className="min-h-12 hover:bg-destructive/15 focus-visible:ring-white focus-visible:ring-offset-black"
                  style={{
                    color: HUD_DESTRUCTIVE,
                    border: `1px solid ${HUD_DESTRUCTIVE}4D`,
                  }}
                >
                  Discard run
                </Button>
              )}
              <Button
                variant="ghost"
                fullWidth
                onClick={() => {
                  haptic("light");
                  setShowStopConfirm(false);
                }}
                className="min-h-12 border border-white/20 text-white/85 hover:bg-white/10 hover:text-white focus-visible:ring-white focus-visible:ring-offset-black"
              >
                Keep going
              </Button>
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}

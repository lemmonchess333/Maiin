/**
 * HoldToFinishButton — the active-run end affordance (run fast-launch arc,
 * PR-B, 2026-07).
 *
 * Kills the "Stop is hidden behind Pause → 3 taps to end" friction by putting
 * an end control back on the ACTIVE cluster as a press-and-hold: hold ≥1.5s and
 * the run finishes directly (the hold IS the confirmation — Strava/Runna "hold
 * to finish" parity). The button fills from its left edge as it is held (a
 * transform only). On iPhone a buzz swells under the finger as it fills and ends in a knock; elsewhere two
 * taps mark a third and two thirds of the way.
 *
 * Accessible + accidental-safe fallback: a plain tap, keyboard Enter/Space, or
 * a screen-reader activation opens the existing Stop confirm dialog instead
 * (via onRequestConfirm) — so hold users get the fast path and everyone else
 * (and every stray brush) gets the safe path. A completed hold ends the run
 * directly and swallows its trailing click. A hold let go early only resets
 * the fill and swallows its click too: the runner changed their mind, and a
 * dialog mid-run would interrupt them (DESIGN_GUIDE §14h). See spec
 * `spec-run-fast-launch.md` §12.
 *
 * It is Finish on the running screen and on the paused one, in the same row.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Flag } from "lucide-react";
import { RunControlButton } from "@/components/ui/RunControlButton";
import { THEME } from "@/lib/theme";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { startHapticHold, type HapticHold } from "@/lib/hapticHold";

const HOLD_MS = 1500;
/** A press longer than this was a hold, not a tap. */
const TAP_MAX_MS = 300;
/** How long after a hold is let go its click is taken as that release's
 *  own; a click later than this is a separate activation (Enter, a
 *  VoiceOver double-tap) and opens the dialog. */
const RELEASE_CLICK_MS = 400;

interface HoldToFinishButtonProps {
  /** Completed hold → end the run directly (the same action the confirm
   *  dialog's "Finish run" calls). */
  onFinish: () => void;
  /** Tap / keyboard / screen-reader activation → open the Finish run? dialog
   *  (which also carries the Discard path). */
  onRequestConfirm: () => void;
  /** Hold duration in ms; overridable for tests. */
  holdMs?: number;
}

export default function HoldToFinishButton({
  onFinish,
  onRequestConfirm,
  holdMs = HOLD_MS,
}: HoldToFinishButtonProps) {
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const swellRef = useRef<HapticHold | null>(null);
  /** When the last press, a hold, was let go early: the click that
   *  follows that release is swallowed. */
  const abandonedAtRef = useRef<number | null>(null);
  const tickRef = useRef(0);
  const loopRef = useRef<(() => void) | null>(null);
  const [progress, setProgress] = useState(0);
  /** A press is filling the button (it then follows the clock exactly). */
  const [holding, setHolding] = useState(false);

  const stop = useCallback(() => {
    swellRef.current?.stop();
    swellRef.current = null;
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    startRef.current = null;
    tickRef.current = 0;
    setHolding(false);
    setProgress(0);
  }, []);

  // The hold loop lives in a ref so the rAF callback never references a
  // memoized function recursively (which the react-hooks rule forbids). The
  // effect refreshes the closure so it always sees the latest onFinish/holdMs.
  useEffect(() => {
    loopRef.current = () => {
      if (startRef.current == null) return;
      const p = Math.min(1, (performance.now() - startRef.current) / holdMs);
      setProgress(p);
      const swells = swellRef.current?.swells === true;
      if (p >= 0.34 && tickRef.current < 1) {
        tickRef.current = 1;
        if (!swells) haptic("light");
      }
      if (p >= 0.67 && tickRef.current < 2) {
        tickRef.current = 2;
        if (!swells) haptic("light");
      }
      if (p >= 1) {
        completedRef.current = true;
        haptic("heavy");
        stop();
        onFinish();
        return;
      }
      rafRef.current = requestAnimationFrame(() => loopRef.current?.());
    };
  }, [holdMs, onFinish, stop]);

  const begin = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      /* A touch is held by the button it landed on, so a finger sliding off
       never left it and the hold ran on. Let go of it, and sliding off
       lets go of the hold. */
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      completedRef.current = false;
      abandonedAtRef.current = null;
      tickRef.current = 0;
      startRef.current = performance.now();
      setHolding(true);
      swellRef.current?.stop();
      swellRef.current = startHapticHold(holdMs);
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => loopRef.current?.());
    },
    [holdMs]
  );

  // Release / slide-off / cancel before the threshold → abort silently. The
  // trailing click (from a tap) is handled by handleClick below.
  const cancel = useCallback(() => {
    if (completedRef.current) return;
    const started = startRef.current;
    // No press in progress: an echo of one already ended. On touch the
    // browser fires pointerleave after pointerup, and that second call
    // must not wipe what the first one recorded.
    if (started == null) return;
    const now = performance.now();
    abandonedAtRef.current = now - started > TAP_MAX_MS ? now : null;
    stop();
  }, [stop]);

  const handleClick = useCallback(() => {
    // A completed hold already ended the run during the pointer press; swallow
    // the trailing click so it doesn't also open the confirm dialog.
    if (completedRef.current) {
      completedRef.current = false;
      return;
    }
    // A hold let go early: the fill has reset, and that is all. Only the
    // click that comes with that release; a later one is its own press.
    const abandonedAt = abandonedAtRef.current;
    abandonedAtRef.current = null;
    if (
      abandonedAt != null &&
      performance.now() - abandonedAt < RELEASE_CLICK_MS
    ) {
      return;
    }
    onRequestConfirm();
  }, [onRequestConfirm]);

  useEffect(
    () => () => {
      swellRef.current?.stop();
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    },
    []
  );

  return (
    <RunControlButton
      /* The word says what the control does, as its neighbours' do; the
         fill that runs across it under a press shows it wants a hold. The
         accessible name CONTAINS the word (WCAG 2.5.3 Label in Name), so a
         voice-control user saying "tap finish" reaches it, and it names the
         gesture for a screen-reader user. */
      aria-label="Hold to finish run"
      label="Finish"
      size="sm"
      variant="neutral"
      className="touch-none"
      onClick={handleClick}
      onPointerDown={begin}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      underlay={
        <span
          aria-hidden="true"
          data-testid="hold-fill"
          className={cn(
            "absolute inset-0 origin-left bg-running-fill",
            /* Let go early, it runs back out rather than vanishing; while
               held it follows the clock frame by frame, with nothing easing
               it. */
            !holding &&
              "transition-transform duration-150 ease-out motion-reduce:transition-none"
          )}
          style={{ transform: `scaleX(${progress})` }}
        />
      }
      icon={
        <Flag
          className="size-[18px]"
          style={{ color: progress > 0 ? "white" : THEME.running }}
        />
      }
    />
  );
}

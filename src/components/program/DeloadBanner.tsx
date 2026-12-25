import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { useEffect, useRef, useState } from "react";
import { m, AnimatePresence } from "framer-motion";
import { Feather, X } from "lucide-react";
import { haptic } from "@/lib/haptic";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import { track as trackProgrammeEvent } from "@/lib/programmeAnalytics";
import { Button } from "@/components/ui/Button";
import { deloadDismissKey } from "@/lib/programNotices";
import type { RaceLiftWeek } from "@/features/program/weekPrescription";

interface DeloadBannerProps {
  /** When false the banner is hidden regardless of dismissal state.
   *  Drive this from `resolveDeloadRecommended(currentWeek)`
   *  (@/lib/performanceDocFields) — NOT from `flags?.deloadRecommended`,
   *  which no writer emits and which kept this banner dark for every
   *  user until 2026-08-09. */
  visible: boolean;
  /** Stable identifier for the active week (e.g. ISO week-key like
   *  "2026-W21"). Dismissal is keyed against this so a new week
   *  reopens the banner if the signal still applies. */
  weekKey: string;
  /** PROGRAM-DELOAD-01: true while the active week is already a deload
   *  week (`programState.currentPhase === "deload"` — user-applied OR
   *  the automatic week-4 cycle). Swaps the recommendation copy + Apply
   *  CTA for a calm "active" confirmation so the user is never offered
   *  an Apply that the server would reject as already-deloaded. */
  deloadActive?: boolean;
  /**
   * How many of this week's runs the deload stepped down a rung
   * (`deloadRunSwapCount`). Appended to the ACTIVE copy so the sentence
   * describes everything the reduction changed, not just the lift half.
   *
   * Zero for the AUTOMATIC week-4 deload, which is lift-only — and that
   * is the point: the same component then tells the truth about whichever
   * deload the athlete is in, instead of one sentence covering both.
   */
  runsEased?: number;
  /** Why a lighter week is offered, in the words of the reason that
   *  fired and the sport that carried the week (`lighterWeekOffer`, whole-app
   *  grill Q11). It said "Your running load has been high, with signs of
   *  reduced recovery" for all three of the engine's reasons, in either
   *  sport. Without one the offer is its title and button alone. */
  reason?: string;
  /** Lift4 (10): which of a race's final weeks this lighter week is
   *  (`programState.raceWeek`), so the confirmation says so. A lighter week
   *  taken in a build week is an ordinary one. */
  raceWeek?: RaceLiftWeek;
  /** The week is a runner's first back from a break, which a run-only plan
   *  says in place of the taper's line. */
  returning?: boolean;
  /** In the week after a race, what the plan can say of it (`lastRaceWas`):
   *  run, once it is logged, as here without one; only that its day has
   *  passed; or not run. */
  lastRace?: "run" | "past" | "not-run";
  /** In the week after a race: the days with nothing heavy for the legs
   *  (`legFreeLine`), null after a race too short to have any. In the week
   *  before race week: the days whose leg lifts are light
   *  (`lightLegsBeforeLine`), null where every weight is the plan's. */
  legFree?: string | null;
  /** How the week after that one starts, where it is not simply the plan
   *  again (`weekAfterNextLine`). */
  nextWeek?: string | null;
  /** Whether a week to build in is left after it, in a race plan. */
  buildsAgain?: boolean;
  /** In a taper, that the leg lifts are still a step back from the race
   *  before it (`legsComingBack`). */
  legsBack?: boolean;
  /** The weeks to the next race (`weeksToNextRace`). In the week after one a
   *  run-only plan with the next that near is in its taper already. */
  nextRaceIn?: number | null;
  /** Lift4 (10): today is one of the race's rest days (`isRaceRestDay`),
   *  when a session not done is skipped, so the banner says why. */
  raceRest?: boolean;
  /** In a run-only plan's week after a race: next week is still recovery,
   *  or one the plan keeps easy (`easingBackFrom`). */
  runsStayEasy?: boolean;
  /** PROGRAM-DELOAD-01: applies the deload to the active week (the
   *  server `applyDeloadWeek` command). Resolves true on success —
   *  the banner fires the reserved `action: 'applied'` telemetry;
   *  the caller owns the success/undo toast. Absent → the banner
   *  stays informational (pre-wire behaviour). */
  onApply?: () => Promise<boolean>;
  /** Whether this week's recommendation was dismissed, and how to dismiss
   *  it, when the page owns that answer: Train does, so it can hold other
   *  advice back while this notice shows (one advice notice at a time,
   *  `programNotices`). Omitted, the banner keeps its own. Dismissal is
   *  per week either way (`deloadDismissKey`): a new week reopens the
   *  banner if the signal still applies. */
  dismissed?: boolean;
  onDismiss?: () => void;
  /** This phone already drew the offer this week
   *  (`lighterWeekOfferMemory`). One on screen from the banner's first
   *  draw is then drawn open, in the place it held last visit, and does
   *  not open again. The week's first one still opens. */
  drawnBefore?: boolean;
  /** Sport-coded accent for the banner: lifting purple by default (lift &
   *  hybrid weeks), running coral for run-only athletes in taper/recovery. */
  sport?: "lift" | "run";
}

/** Why the week after a race has fewer sets, as far as the plan knows. */
const AFTER_CLAUSE = {
  run: " while you recover from the race",
  past: ", after your race day",
  "not-run": "",
} as const;

/**
 * Pgm3 locked deload banner. Sits above the DayStepper at the week
 * level so it's visible regardless of which day the user is
 * inspecting — deload is a week-level signal, not a day-level one.
 *
 * PROGRAM-DELOAD-01 delivers the Apply CTA that v1 reserved: `onApply`
 * routes through the server `applyDeloadWeek` programme command, which
 * applies the SAME recipe as the calendar's lighter week (deloadEngine
 * mirror of programEngine.applyDeload: half the sets at the same
 * weights). While the week is already a lighter one (`deloadActive`) the
 * banner renders a calm confirmation instead of the CTA.
 *
 * Telemetry per Pgm3 lock:
 *   - programme_deload_banner_viewed: fires once per session when
 *     the banner first becomes visible (deloadRecommended flips
 *     true AND the user hasn't dismissed for this week).
 *   - programme_deload_banner_action: fires on dismiss with
 *     action: 'dismissed', and on a successful apply with
 *     action: 'applied' (the action v1 reserved). The undo action
 *     is tracked by the caller ('undo') since undo lives in its
 *     toast.
 *
 * Animation: framer-motion AnimatePresence slide-down + fade on
 * first appearance. Subsequent navigations between days find the
 * banner already-mounted (no re-animation — wouldn't want jitter
 * on every day-stepper tap).
 */
export default function DeloadBanner({
  visible,
  weekKey,
  deloadActive = false,
  reason,
  runsEased,
  raceWeek: liftRaceWeek,
  lastRace = "run",
  legFree = null,
  nextWeek = null,
  legsBack = false,
  nextRaceIn = null,
  raceRest = false,
  runsStayEasy = false,
  returning = false,
  buildsAgain = true,
  onApply,
  dismissed: dismissedProp,
  onDismiss,
  drawnBefore = false,
  sport = "lift",
}: DeloadBannerProps) {
  const raceWeek =
    sport === "run" &&
    liftRaceWeek === "after" &&
    nextRaceIn !== null &&
    nextRaceIn <= 2
      ? "taper"
      : liftRaceWeek;
  const own = useDismissOnce(deloadDismissKey(weekKey));
  const dismissed = dismissedProp ?? own.dismissed;
  const dismiss = onDismiss ?? own.dismiss;
  /* The run half, named. Empty when the deload did not touch the runs —
     which is the automatic week-4 case, and silence is then correct. */
  const runsEasedClause =
    runsEased && runsEased > 0
      ? ` ${runsEased === 1 ? "One run is" : `${runsEased} runs are`} a step shorter too.`
      : "";
  /* The race's final weeks say what each is for (Lift4 (10)), and its rest
     days why nothing is left to lift. Run-only athletes get running copy
     rather than "fewer sets at the same weights". */
  const active =
    sport === "run" && returning && !raceRest && raceWeek !== "race"
      ? {
          title: "First week back",
          body: buildsAgain
            ? "No hard sessions this week, and the plan builds again from here."
            : "No hard sessions this week.",
        }
      : sport === "run"
        ? raceRest && (raceWeek === "taper" || raceWeek === "race")
          ? {
              title: raceWeek === "race" ? "Race week" : "Taper",
              body: "Rest before your race so your legs are fresh for the start line.",
            }
          : raceWeek === "taper"
            ? {
                title: "Taper",
                body: "Lower mileage and easier efforts this week so you reach the race fresh.",
              }
            : raceWeek === "race"
              ? {
                  title: "Race week",
                  body: "Short, easy runs this week so your legs stay sharp for race day.",
                }
              : raceWeek === "after"
                ? {
                    title: "Recovery",
                    body: runsStayEasy
                      ? "Recovery this week after the race, and next week is easy too."
                      : "Easy recovery mileage this week after the race. The full plan is back next week.",
                  }
                : {
                    title: "Lighter week",
                    body:
                      runsEased && runsEased > 0
                        ? `${runsEased === 1 ? "One run is" : `${runsEased} runs are`} a step shorter this week so you can recover. The full plan is back next week.`
                        : "Lighter running volume this week so you can recover. The full plan is back next week.",
                  }
        : raceRest && (raceWeek === "taper" || raceWeek === "race")
          ? {
              title: raceWeek === "race" ? "Race week" : "Taper",
              body: "No lifting in the two days before your race, or on the day, so your legs are fresh for it.",
            }
          : raceWeek === "taper"
            ? {
                title: "Taper",
                body: [
                  legsBack
                    ? "Fewer sets this week so you start the race fresh, with your leg lifts a little lighter after your last race."
                    : legFree
                      ? "Fewer sets this week, so you start the race fresh."
                      : "Fewer sets this week, at the same weights, so you start the race fresh.",
                  legFree,
                ]
                  .filter(Boolean)
                  .join(" "),
              }
            : raceWeek === "race"
              ? {
                  title: "Race week",
                  body: "One short session this week, with nothing heavy for your legs, at least three days before the race.",
                }
              : raceWeek === "after"
                ? {
                    title: lastRace === "not-run" ? "Lighter week" : "Recovery",
                    body: `Fewer sets this week${AFTER_CLAUSE[lastRace]}.${legFree ? ` ${legFree}` : ""} ${nextWeek ?? "The full plan is back next week."}`,
                  }
                : {
                    title: "Lighter week",
                    body: `Fewer sets this week, at the same weights.${runsEasedClause} The full plan is back next week.`,
                  };
  const prefersReducedMotion = useReducedMotion();
  // viewedFiredRef ensures the viewed event fires at most once per
  // mount-visible cycle. If the week changes or the flag re-trips
  // after dismissal-window expiry, the parent will remount this
  // component (key on weekKey) and the ref resets.
  const viewedFiredRef = useRef(false);
  const [applying, setApplying] = useState(false);

  // An ACTIVE deload renders unconditionally: it overrides a previous
  // dismissal (the state changed materially) AND it does not need
  // `visible`, because "your week is already eased" is worth saying
  // whether or not this week's performance doc also RECOMMENDS a deload.
  //
  // It used to read `visible && (!dismissed || deloadActive)`, which made
  // the active confirmation a strict subset of the recommendation. The
  // automatic week-4 deload sets `programState.currentPhase === "deload"`
  // server-side without any deload RECOMMENDATION, so those users saw
  // nothing — no confirmation, and none of the tier-split copy LIFT-EV-03
  // added for them. Found by an adversarial verifier reviewing the fix
  // for the caller's dead `flags.deloadRecommended` read: repairing that
  // read alone would have left this half still dark.
  const shouldRender = (visible && !dismissed) || deloadActive;
  /* A banner known when the page first draws is drawn open: a lighter
     week already under way, which is the plan's own state, and an offer
     this phone drew earlier in the week. Opening from nothing on every
     load, it slid the session's exercises down 250 ms after they
     appeared. An offer that turns up with the week's figures still opens,
     and so does any banner that comes after this one has closed. */
  const [drawnOpen, setDrawnOpen] = useState(
    shouldRender && (deloadActive || drawnBefore)
  );

  const handleApply = async () => {
    if (!onApply || applying) return;
    haptic("light");
    setApplying(true);
    try {
      const ok = await onApply();
      if (ok) {
        trackProgrammeEvent("programme_deload_banner_action", {
          action: "applied",
        });
      }
    } finally {
      setApplying(false);
    }
  };

  useEffect(() => {
    if (!shouldRender || viewedFiredRef.current) return;
    viewedFiredRef.current = true;
    trackProgrammeEvent("programme_deload_banner_viewed");
  }, [shouldRender]);

  const handleDismiss = () => {
    haptic("light");
    trackProgrammeEvent("programme_deload_banner_action", {
      action: "dismissed",
    });
    dismiss();
  };

  const accentBg = sport === "run" ? "bg-running/10" : "bg-lifting/10";
  const accentText =
    sport === "run" ? "text-running-strong" : "text-lifting-strong";

  return (
    <AnimatePresence onExitComplete={() => setDrawnOpen(false)}>
      {shouldRender && (
        <m.div
          initial={
            prefersReducedMotion || drawnOpen
              ? false
              : { opacity: 0, y: -8, height: 0 }
          }
          animate={{ opacity: 1, y: 0, height: "auto" }}
          exit={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, y: -8, height: 0 }
          }
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: DURATION_BASE, ease: EASE_OUT }
          }
          className="overflow-hidden"
        >
          <div
            className={`@container p-4 rounded-xl relative ${accentBg}`}
            role="region"
            aria-label={deloadActive ? active.title : "Lighter week suggested"}
          >
            {/* The feather gives its room to the words under 14em of banner
                (larger text on the phone), where "Consider" no longer
                fitted beside it. */}
            <div className="flex items-start gap-3">
              <Feather
                className={`size-5 shrink-0 mt-0.5 @max-[14em]:hidden ${accentText}`}
                aria-hidden="true"
              />
              <div className="flex-1 min-w-0">
                <p className={`text-sm font-semibold ${accentText}`}>
                  {deloadActive ? active.title : "Consider a lighter week"}
                </p>
                {/* Foreground on the tinted banner, where the grey misses
                    AA. */}
                {(deloadActive || reason) && (
                  <p className="text-xs text-foreground mt-0.5 leading-snug">
                    {deloadActive ? active.body : reason}
                  </p>
                )}
              </div>
              {!deloadActive && (
                <button
                  type="button"
                  onClick={handleDismiss}
                  aria-label="Dismiss the lighter week suggestion"
                  className="size-7 -m-1 relative before:absolute before:-inset-2 before:content-[''] rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-black/[0.04] active:scale-90 transition"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>
            {!deloadActive && onApply && (
              <div className="mt-3 pl-8 @max-[14em]:pl-0">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={applying}
                  onClick={() => void handleApply()}
                >
                  Take a lighter week
                </Button>
              </div>
            )}
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}

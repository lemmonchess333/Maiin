/**
 * PR-L L4 client UI — fell-behind prompt sheet (Q24 — adaptive plan).
 *
 * Surfaced when `programState.pendingFellBehindPrompt` is set by the
 * server-side `weeklyFellBehindCheck` Cloud Function (Mondays 05:00
 * UTC, after a week where the user ran <50% of their weekly target).
 *
 * Run9 phase-3 (Slice DE) reframe — the three plan actions collapse to one
 * primary + one route (matching Runna's one-tap realign tray):
 *
 *   1. Realign my plan — keep the race date, re-plan remaining weeks from
 *      today (compresses, or drops to finish-safely below the taper floor)
 *   2. My race moved → — route to /settings/run-plan to edit the race date
 *   3. Not now — dismiss without plan change
 *
 * Realign + Not-now clear `pendingFellBehindPrompt` so the sheet won't
 * re-surface until next Monday's check writes a fresh flag. "My race moved"
 * also clears it (the user is going to fix the date directly).
 *
 * Mounted from Home so the prompt lands on the user's first app
 * open after Monday's sweep. Home also opens it for a race plan's run
 * return (`runReturn.ts`): a runner three weeks or more away whom the
 * weekly check has not flagged. That opening has no weekly ledger, so it
 * is always in the welcome-back register, and "Not now" there changes
 * nothing on the server.
 *
 * D3 — what the sheet may say:
 *   - a rebuild that would give the same week is not offered: "Your plan
 *     already starts from where you are" (`rebuildChangesWeek`);
 *   - back from a break with no build week left, the sheet is about the race
 *     instead (`NearRaceSheet`);
 *   - someone who has run two or three times a week for a month is asked
 *     once a block whether to plan for that (`plannedDaysOffer`).
 *
 * The choice machine (pending state + double-tap guard + opacity
 * dim on non-active siblings + "Verb…" label idiom) lives in the
 * `ChoiceSheet` primitive; this file owns only the prompt copy +
 * which buttons appear when.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { RunIcon } from "@/components/icons/TroposIcons";
import SectionLabel from "@/components/ui/SectionLabel";
import { ChoiceSheet, type Choice } from "@/components/ui/ChoiceSheet";
import type { DatedRun, LayoffClass } from "@/features/program/layoffDetection";
import type { ProgramState } from "@/features/program/programTypes";
import { nearRaceAfterBreak } from "@/features/program/nearRace";
import { raceLongRunReach } from "@/features/program/raceWeeksAhead";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { returnWeekOf } from "@/features/program/returnWeek";
import { rebuildChangesWeek } from "@/features/program/rebuildPreview";
import { ADJUST_WEEK_PATH } from "@/lib/runPause";
import { hardRunsIn } from "@/lib/returnRunWhy";
import { raceOutOfReach } from "@/features/program/runPlanTiming";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import type { UserProfile } from "@/lib/auth";
import { formatDuration } from "@/utils/formatters";
import { resolveDistanceUnit, type DistanceUnit } from "@/lib/distanceUnits";
import { PLAN_STARTS_HERE, WEEK_STAYS } from "@/lib/fellBehindPrompt";
import { plannedDaysCopy, plannedDaysOffer } from "@/lib/plannedDaysOffer";
import { distanceLabel } from "@/lib/runLabels";
import type { ProgramOutcome } from "@/features/program/programOutcome";
import {
  track as trackLifecycleEvent,
  type ReturnChoice,
  type ReturnSurface,
} from "@/lib/lifecycleAnalytics";
import NearRaceSheet, { MOVE_RACE_PATH } from "./NearRaceSheet";

interface FellBehindSheetProps {
  open: boolean;
  /** Closes the sheet without writing — leaves the flag in place so
   *  the sheet re-opens on next app launch. Use sparingly; the
   *  three action buttons are the intended dismissal path. */
  onClose: () => void;
  /** Server-written flag payload — drives the body copy. Absent when the
   *  run return opened the sheet: with no week's ledger to show, it speaks
   *  in the welcome-back register whatever `recentLayoff` says. */
  prompt?: {
    weekKey: string;
    completedRatio: number;
    realRunCount: number;
    weeklyTarget: number;
  };
  /** Which return surface opened the sheet, for `return_choice`: the
   *  weekly check's prompt, or the run return. */
  surface?: Extract<ReturnSurface, "fell-behind" | "run-return" | "race-check">;
  /** Writers from useProgram. */
  dismissFellBehindPrompt: () => Promise<ProgramOutcome>;
  /** Re-anchor the plan to today (keep the race date). Already wrapped by the
   *  caller to clear the flag, persist, and toast the timing result. */
  realignRacePlan: () => Promise<void>;
  /** Open the run plan at `path`, to move the race, plan without it or
   *  change the run days. Should also clear the flag (the user is changing
   *  the plan directly). */
  onRaceMoved: (path: string) => void;
  /** D3: save that the race will be run easy. Throws when it didn't land,
   *  so the sheet stays open to try again. Without it the sheet never asks
   *  about a near race. */
  onRunEasy?: () => Promise<void>;
  /** True when the user is in race_prep mode AND has a raceGoal.
   *  When false, the realign / race-moved actions are hidden — only the
   *  dismiss path applies (e.g. structured-mode users). */
  raceModeActive: boolean;
  /** Run15 packet — the layoff class from useProgram (the SAME value the
   *  regen sites consume, so the copy below never promises a rebuild the
   *  generator wouldn't produce). At `detrained` the sheet drops the
   *  missed-runs ledger for a welcome-back register: a 3+ week layoff is
   *  not a scheduling miss, and "1 of 4 runs (25%)" reads as a scoreboard
   *  of failure to someone coming back. The ACTION is unchanged — realign
   *  already regenerates through the detrained branch (easy running first,
   *  the long run rebuilt gradually) because `recentLayoff` is threaded
   *  through every regen site; this prop only makes the words match what
   *  the button will actually do. */
  recentLayoff: LayoffClass;
  /** Run15 (deep dive D11): what the plan's weeks to the race are built
   *  from, for a returning runner on a race plan. When its long run can't
   *  build up to the race in time (`raceOutOfReach`), the welcome-back
   *  register says how far each is and leads with moving the race; the
   *  rebuild stays one tap below. Never a verdict on the race: the two
   *  distances, and what each choice gives. Worked out here, in the
   *  sheet's own chunk, so the engine loads with the sheet and not with
   *  every visit to Home. */
  /** Run24 (11), deep dive D14: the weekly check from the long runs
   *  actually done (`raceLongRunCheck`), when its reach is under half the
   *  race. Opens the sheet in its race register: the runner's longest run,
   *  what it builds to before the taper and the race, and moving the race
   *  first. In km. */
  raceCheck?: {
    longestKm: number;
    reachKm: number;
    raceKm: number;
    distance: string;
    unit: DistanceUnit;
  } | null;
  raceReach?: {
    profile: UserProfile;
    programState: ProgramState | null | undefined;
    /** The recent runs the layoff was read from; null when unread. */
    recentRuns: readonly DatedRun[] | null;
    /** Local "YYYY-MM-DD". */
    today: string;
  } | null;
}

/** A race, as the welcome-back sheet names it (Run15, deep dive D11). */
const RACE_NAME: Record<string, string> = {
  "5k": "A 5K",
  "10k": "A 10K",
  half: "A half marathon",
  marathon: "A marathon",
};

export default function FellBehindSheet({
  open,
  onClose,
  prompt,
  dismissFellBehindPrompt,
  realignRacePlan,
  onRaceMoved,
  raceModeActive,
  recentLayoff,
  raceReach = null,
  raceCheck = null,
  onRunEasy,
  surface = "fell-behind",
}: FellBehindSheetProps) {
  /** D3: back from a break with no build week left. A break three weeks and
   *  longer, or the weekly check's flag, opens the sheet; what it says is
   *  then the race's. */
  const asksAboutRace = raceModeActive && !!onRunEasy;
  const nearRace = useMemo(
    () => (asksAboutRace && raceReach ? nearRaceAfterBreak(raceReach) : null),
    [asksAboutRace, raceReach]
  );
  // The week's ledger, when there is one to show and the gap is a missed
  // week rather than a return.
  // A week the plan has already eased for the return: a rebuild would give
  // the same week, and a score of the week away says nothing useful.
  const returnWeek = raceReach
    ? returnWeekOf(
        raceReach.programState?.runPlan?.comingBack,
        localWeekKey(parseLocalDate(raceReach.today))
      )
    : null;
  const alreadyEased = !raceCheck && returnWeek !== null;
  const holdsOneHarder =
    !!raceReach &&
    hardRunsIn(
      raceReach.programState?.runDays,
      localWeekKey(parseLocalDate(raceReach.today)),
      raceReach.programState?.runPlan?.comingBack
    ) === 1;
  const ledger =
    raceCheck || alreadyEased || recentLayoff === "detrained"
      ? null
      : (prompt ?? null);
  const detrained = ledger === null && !raceCheck;
  /** A return's race the plan can't build up to in time, in the reader's
   *  unit. Only walked while the sheet is open in that register. */
  const outOfReach = useMemo(() => {
    if (!open || !detrained || !raceModeActive || !raceReach) return null;
    const reach = raceLongRunReach({ ...raceReach, recentLayoff: "detrained" });
    if (!reach || !raceOutOfReach(reach)) return null;
    const unit = resolveDistanceUnit(raceReach.profile.preferredDistanceUnit);
    const label = (km: number) =>
      distanceLabel(km * 1000, unit).replace(/\.0(?= )/, "");
    return {
      // A long run by time (C1) is said in minutes: no pace is known.
      longest: reach.longestMinutes
        ? formatDuration(reach.longestMinutes * 60)
        : label(reach.longestKm),
      raceName:
        RACE_NAME[raceReach.profile.raceGoal?.distance ?? ""] ?? "The race",
      race: label(reach.raceKm),
    };
  }, [open, detrained, raceModeActive, raceReach]);
  /** The race register's distances, in the reader's unit. */
  const checked = raceCheck
    ? (() => {
        const label = (km: number) =>
          distanceLabel(km * 1000, raceCheck.unit).replace(/\.0(?= )/, "");
        return {
          longest: label(raceCheck.longestKm),
          reach: label(raceCheck.reachKm),
          race: label(raceCheck.raceKm),
          raceName: RACE_NAME[raceCheck.distance] ?? "The race",
        };
      })()
    : null;
  /** D3: whether the rebuild or realign would give this week other runs. A
   *  week already eased for the return is what the rebuild would give. */
  const changesWeek = useMemo(
    () =>
      !alreadyEased &&
      (!raceModeActive ||
        !raceReach ||
        rebuildChangesWeek({ ...raceReach, recentLayoff })),
    [alreadyEased, raceModeActive, raceReach, recentLayoff]
  );
  /** D3: "Plan for three?", in place of the missed week's realign, once a
   *  block. */
  const daysOffer = useMemo(
    () =>
      ledger && raceModeActive && raceReach
        ? plannedDaysOffer(raceReach)
        : null,
    [ledger, raceModeActive, raceReach]
  );
  const { dismissed: daysAnswered, dismiss: answerDays } = useDismissOnce(
    daysOffer?.dismissKey ?? "tropos-planned-days:none"
  );
  /* Closing answers it, and the sheet keeps its words while it slides
     away. */
  const [daysJustAnswered, setDaysJustAnswered] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setDaysJustAnswered(false);
  }
  const planDays =
    daysOffer && (!daysAnswered || daysJustAnswered) ? daysOffer : null;
  const daysCopy = planDays ? plannedDaysCopy(planDays) : null;
  /** Lead with moving the race: a return whose race is past what the
   *  plan can build to, or the weekly check's race register. */
  const moveFirst = outOfReach !== null || checked !== null;

  /**
   * `return_choice`, paired with the `return_surface_shown` the coordinator
   * emits. Reported at most once per opening: an outside-tap close after a
   * button has already run would otherwise land a second `dismissed` on top
   * of the real answer and read as indecision that never happened.
   */
  const choiceReported = useRef(false);
  // Re-arm per opening. The sheet is not guaranteed to unmount between
  // openings, and a ref that survived one would silence every opening
  // after the first.
  useEffect(() => {
    if (open) choiceReported.current = false;
  }, [open]);
  const reportChoice = (choice: ReturnChoice) => {
    if (choiceReported.current) return;
    choiceReported.current = true;
    trackLifecycleEvent("return_choice", { returnSurface: surface, choice });
  };

  /* `sport`, not `primary`: this is the RUN return sheet, and the canonical
     CTA mapping gives running its coral. Its icon carries the running
     identity already, so purple here was the one element on the sheet not
     sport-coded. `LiftReturnSheet`, the same sheet for lifting, is purple
     throughout and stays that way. One of the choices takes it; a second
     way beside it takes the secondary look. */
  const realign: Choice = {
    id: "realign",
    label: detrained ? "Rebuild my plan" : "Realign my plan",
    pendingLabel: detrained ? "Rebuilding…" : "Realigning…",
    variant: "sport" as const,
    onSelect: async () => {
      reportChoice(detrained ? "rebuild" : "realign");
      await realignRacePlan();
    },
  };
  const raceMoved: Choice = {
    id: "race-moved",
    label: moveFirst ? "Move my race →" : "My race moved →",
    variant: moveFirst ? ("sport" as const) : ("secondary" as const),
    onSelect: async () => {
      reportChoice("shift");
      onRaceMoved(MOVE_RACE_PATH);
    },
  };
  /** A missed week the plan hasn't eased, and wouldn't: the week as it is, or
   *  a lighter one. */
  const canEase =
    raceModeActive && !changesWeek && !alreadyEased && !detrained && !checked;
  // D3: a realign that would give the same week is not among them.
  let offered: Choice[] = [];
  if (planDays && daysCopy)
    offered = [
      {
        id: "plan-days",
        label: daysCopy.accept,
        variant: "sport",
        onSelect: async () => {
          reportChoice("plan_days");
          onRaceMoved(daysCopy.path);
        },
      },
      ...(changesWeek ? [{ ...realign, variant: "secondary" as const }] : []),
    ];
  else if (canEase)
    offered = [
      {
        id: "ease",
        label: "Make this week easier",
        variant: "sport",
        onSelect: async () => {
          reportChoice("ease_back");
          onRaceMoved(ADJUST_WEEK_PATH);
        },
      },
      raceMoved,
    ];
  else if (raceModeActive && !changesWeek) offered = [raceMoved];
  else if (raceModeActive && moveFirst)
    // Moving the race first: it takes the sport colour.
    offered = [raceMoved, { ...realign, variant: "secondary" as const }];
  else if (raceModeActive) offered = [realign, raceMoved];
  const choices: Choice[] = [
    ...offered,
    {
      id: "skip",
      label: "Not now",
      pendingLabel: "Dismissing…",
      variant: "ghost" as const,
      onSelect: async () => {
        reportChoice("skip");
        await dismissFellBehindPrompt();
      },
    },
  ];

  if (nearRace && onRunEasy)
    return (
      <NearRaceSheet
        open={open}
        onClose={onClose}
        race={nearRace}
        onRunEasy={onRunEasy}
        onEditPlan={onRaceMoved}
        onNotNow={dismissFellBehindPrompt}
        surface={surface}
      />
    );

  /** What the sheet says under its heading, and what moving the race or
   *  taking the rebuild gives. */
  const body = checked
    ? `Building on that a little each week, your long run gets to about ${checked.reach} before the taper. ${checked.raceName} is ${checked.race}. Moving the race gives your running time to build up to it${changesWeek ? ", or realign the plan and keep the date" : ""}.`
    : outOfReach
      ? `By race day your long run gets to ${outOfReach.longest}. ${outOfReach.raceName} is ${outOfReach.race}. Moving the race gives your running time to build up to it${changesWeek ? ", or rebuild the plan and keep the date" : ""}.`
      : daysCopy
        ? `${daysCopy.title}. ${daysCopy.body}`
        : alreadyEased
          ? returnWeek?.of === 1
            ? `After a few days off, the week starts with an easy run${holdsOneHarder ? " and holds one harder session" : ""}. Then the plan carries on.`
            : `Your plan eases you back in and builds again from here.${raceModeActive ? " Your race date stays unless you move it." : ""}`
          : !changesWeek
            ? null
            : detrained
              ? raceModeActive
                ? "Your plan eases you back in with easy running first. Your race goal stays."
                : "Ease back in with a couple of short, easy runs this week."
              : raceModeActive
                ? "Want to adjust the plan to match where you are now?"
                : "Your weekly target stays the same.";

  // What a race plan's sheet says is read from the runs: whether the week
  // would change, whether the race is what to ask about, or the run days.
  // Drawn before they land it changed its question under the thumb.
  if (raceModeActive && raceReach && !raceReach.recentRuns) return null;

  return (
    <ChoiceSheet
      open={open}
      onClose={() => {
        reportChoice("dismissed");
        if (planDays) {
          setDaysJustAnswered(true);
          answerDays();
        }
        onClose();
      }}
      title={
        checked
          ? "Your long runs and your race"
          : detrained
            ? "Welcome back"
            : "Last week didn’t go to plan"
      }
      description="Pick how you want to adjust"
      hideHeader
      choices={choices}
      logTag="fellBehind"
    >
      <div className="flex items-start gap-2.5">
        <RunIcon
          className="mt-0.5 size-5 shrink-0 text-running"
          aria-hidden="true"
        />
        <div>
          <SectionLabel>
            {checked ? "Long runs" : detrained ? "Welcome back" : "Last week"}
          </SectionLabel>
          <p className="text-base font-semibold text-foreground mt-0.5">
            {checked
              ? `Your longest run in 30 days: ${checked.longest}`
              : ledger
                ? `${ledger.realRunCount} of ${ledger.weeklyTarget} runs (${Math.round(ledger.completedRatio * 100)}%)`
                : alreadyEased
                  ? holdsOneHarder
                    ? "This week has one harder session"
                    : "This week is already easier"
                  : "It’s been a while between runs"}
          </p>
        </div>
      </div>

      {body && <p className="text-sm text-muted-foreground">{body}</p>}
      {!changesWeek && !alreadyEased && !daysCopy && (
        <p className="text-sm text-muted-foreground">
          {canEase ? WEEK_STAYS : PLAN_STARTS_HERE}
        </p>
      )}
    </ChoiceSheet>
  );
}

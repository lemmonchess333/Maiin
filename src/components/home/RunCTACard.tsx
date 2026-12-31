import { nameWithOffer } from "@/lib/offeredTrial";
import { Button } from "@/components/ui/Button";
import { withPlannedRest } from "@/lib/intervalRest";
import { localDateString } from "@/lib/dateHelpers";
import { Check, ChevronRight, Lock, Play } from "lucide-react";
import EasierLink from "@/components/home/EasierLink";
import HeroActions from "@/components/home/HeroActions";
import HeroInProgress from "@/components/home/HeroInProgress";
import { inProgressMeta, standingWords } from "@/lib/sessionStanding";
import { haptic } from "@/lib/haptic";
import { track as trackHomeEvent } from "@/lib/homeAnalytics";
import { track as trackPaywall } from "@/lib/paywallAnalytics";
import { RACE_PLAN_UPGRADE_PATH } from "@/lib/racePlanAccess";
import { unlockSpeech } from "@/lib/speechUnlock";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { runPhoto } from "@/lib/homePhotos";
import type { RacePaceWork } from "@/lib/racePace";
import { runSessionName } from "@/lib/runSessionAbout";
import {
  runHeroLine,
  runHeroRepeats,
  runHeroTitle,
  type HeroLine,
} from "@/lib/homeHero";
import type { HeroEasyPace } from "@/lib/runPaces";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { finishedRunName } from "@/lib/runLabels";
import type { DoneRun } from "@/lib/todaySession";
import { formatDuration } from "@/utils/formatters";
import type { ScheduledRunDay } from "@/features/program/runScheduler";
import {
  getScheduledRunStatus,
  isScheduledRunCompleted,
  isScheduledRunStartable,
  skippedRunLabel,
} from "@/lib/scheduledRunStatus";
import ResumeButton from "@/components/session/ResumeButton";
import ReadinessStrip from "@/components/home/ReadinessStrip";
import SessionHero from "@/components/home/SessionHero";
import type { TodayReadiness } from "@/hooks/useTodayReadiness";
import type { SessionInProgress } from "@/lib/sessionsInFlight";
import { useEffect } from "react";
import { useProCtaLabel } from "@/hooks/useProCtaLabel";
import { getCurrentWeather } from "@/lib/weather";
import { isHeatAdjustable } from "@/lib/heatAdjustment";

/** Why a planned run on a locked race plan does not start. True of someone
 *  whose free week is over and of someone whose Pro is, who may never have
 *  used a free week. */
const LOCKED_LINE: HeroLine = {
  title: "Your race plan is part of Pro",
  detail: "Race day and the runs you record stay free.",
  mark: "run",
};

/** The lock's way to Pro, in the words Train's gives it for the same run. */
function ProButton({
  hero,
  navigate,
}: {
  hero: boolean;
  navigate: (p: string) => void;
}) {
  const label = useProCtaLabel();
  return (
    <Button
      variant={hero ? "secondary" : "ghost"}
      className={
        hero
          ? "pointer-events-auto w-full text-base"
          : "pointer-events-auto shrink-0"
      }
      onClick={() => {
        haptic();
        trackPaywall("paywall_cta_clicked", { source: "race_plan" });
        navigate(RACE_PLAN_UPGRADE_PATH);
      }}
    >
      <Lock className="size-4" aria-hidden="true" />
      {label}
    </Button>
  );
}

/**
 * Today's run, as Home's hero (DS4; `SessionHero` draws it). Twin of
 * LiftCTACard: Start begins the run, straight into finding the GPS
 * (`startOnArrival`), anywhere else on the hero opens it in Train, a
 * finished or skipped run says so instead of offering Start, and a run
 * under way offers Resume in its place. The hero names the run and its
 * dose, and its line is the run in its own numbers (`runHeroLine`); why
 * this run matters lives in Train's day details ("Why this run"). Its
 * photograph is the run's kind (`runPhoto`). A free run has
 * no plan to put in numbers, so its line is the week's distance, which
 * Home reads and words (`freeRunHeroLine`); once one is done the hero is
 * that run (`doneRun`), and another starts from a smaller button. A planned
 * session that waits on Pro (`locked`, Q85) keeps its name and dose, says
 * why it does not start, and offers a free run and Pro: the free run is the
 * filled button, since Home leads with something the person can do today.
 */
export default function RunCTACard({
  todayRun,
  racePace = null,
  navigate,
  completed,
  doneRun = null,
  startLabel,
  locked = false,
  dose,
  unit,
  todayKey,
  inProgress = null,
  startTarget,
  easyPaceSPerKm = null,
  intervalPaceSPerKm = null,
  firstHard = false,
  freeLine = null,
  variant = "hero",
  readiness = null,
  offerEasier = false,
}: {
  todayRun: ScheduledRunDay | null;
  /** A long run that finishes at race pace says so in its name
   *  (Run21 (2)). */
  racePace?: RacePaceWork | null;
  navigate: (p: string) => void;
  completed?: boolean;
  /** The free run done today (`todaySession`): the card is that run. */
  doneRun?: DoneRun | null;
  /** What Start is called on race day (`goalDayStart`). */
  startLabel?: string;
  /** The planned run waits on Pro (`todaySession`); Start is a free run's. */
  locked?: boolean;
  /** F3: the first hard session back, run by feel. */
  firstHard?: boolean;
  /** The session's dose, as `todaySession` decided it (Run21 (5)). */
  dose?: string | null;
  /** The reader's unit: a long run is named in it. */
  unit: DistanceUnit;
  /** Local "yyyy-MM-dd" from Home's `useLocalDateKey`, so preview deep links
   *  roll over at midnight with the rest of Home. */
  todayKey?: string;
  /** A run is under way on this phone (`todaySession`). */
  inProgress?: SessionInProgress | null;
  /** Where Start goes, as `todaySession` decided it (`runStartTarget`). */
  startTarget: string;
  /** The confirmed easy pace, s/km (`planningEasyPaceSPerKm`), for the
   *  line of an easy or long run. */
  easyPaceSPerKm?: HeroEasyPace;
  /** The confirmed interval pace, s/km (`plannedIntervalPaceSPerKm`): the
   *  rest an interval session's line states (deep dive D15). */
  intervalPaceSPerKm?: number | null;
  /** A free run's line (`freeRunHeroLine`): this week's distance against
   *  last week's. Drawn only where no planned run is named. */
  freeLine?: HeroLine | null;
  /** Today's readiness for the run hero (`useTodayReadiness`), shown above
   *  Start on the hero card only. */
  readiness?: {
    today: TodayReadiness;
    easierTarget?: string | null;
    easierSummary?: string;
    connectBody?: (() => Promise<void>) | null;
  } | null;
  /** The morning after a missed day: the easy run is offered under the
   *  name of a hard one, in place of its line (`EasierLink`). */
  offerEasier?: boolean;
  /** `compact`: the second session of a day with two, under the hero. */
  variant?: "hero" | "compact";
}) {
  const tmpl = todayRun
    ? RUN_TEMPLATES.find(function (t) {
        return t.id === (todayRun.userOverride || todayRun.templateId);
      })
    : null;
  /* A run day with no planned run yet (a new plan, or a legacy schedule)
     is a free run, the name Train's Run tab gives the same choice. */
  const planned = runSessionName(tmpl, racePace, unit, "Free run");
  // The trial an easy run offers is a choice until it is being run.
  const runLabel = doneRun
    ? finishedRunName(doneRun.distanceM, unit)
    : inProgress
      ? planned
      : nameWithOffer(planned, todayRun);

  // HOME-ACTION-01: a terminal/reconciliation run must not relaunch the run
  // flow, so it gets no Start. No todayRun (cold-start) is startable.
  const status = todayRun ? getScheduledRunStatus(todayRun) : "planned";
  const isCompleted =
    !!doneRun || (completed ?? isScheduledRunCompleted(status));
  const startable = !isCompleted && isScheduledRunStartable(status);
  const statusLabel = isCompleted
    ? "Completed"
    : status === "skipped"
      ? skippedRunLabel(todayRun)
      : "Needs review";

  // The hero opens today's run in Train's Run tab to look it over; Start
  // begins the run. A finished or skipped run has no Start. A free run done
  // is not the plan's, so it opens the run itself.
  const day = todayKey ?? localDateString(new Date());
  const dayTarget = doneRun?.target ?? "/program?tab=run&rday=" + day;
  /* No rationale and no plan week on the hero: the plan's position is the
     kicker's beside the date, and the reasons are Train's ("Why this
     run"). */
  /* The run being recorded is not always the planned one: "Go easier
     today" and a free run both start on a planned day. The card then names
     that run, and the planned one's dose, repeats and line are not its. */
  const other =
    tmpl && startable && inProgress && inProgress.name !== runLabel
      ? inProgress.name
      : null;
  const meta = doneRun
    ? doneRun.duration >= 60
      ? [formatDuration(doneRun.duration)]
      : []
    : tmpl && dose && !other
      ? dose.split(" · ")
      : [];
  const line: HeroLine | null = other
    ? null
    : locked
      ? LOCKED_LINE
      : tmpl
        ? runHeroLine(
            withPlannedRest(tmpl, intervalPaceSPerKm),
            easyPaceSPerKm,
            unit,
            firstHard
          )
        : freeLine;

  /* A planned run to start today reads the weather now, so the run page
     finds it known and, on a hot day, shows the run's card with its heat
     offer instead of starting (startOnArrival) without a wait. The hero
     itself says nothing of it. */
  const readsWeather =
    startable && !locked && !inProgress && isHeatAdjustable(tmpl?.type);
  useEffect(
    function () {
      if (readsWeather) void getCurrentWeather();
    },
    [readsWeather]
  );

  /* The hero's line states an interval run's repeats, so its name does not;
     a locked run's line says why it does not start instead. */
  const saysRepeats = variant === "hero" && !locked && !other;
  const openLabel = doneRun
    ? `View your ${runLabel === "Run" ? "run" : runLabel}`
    : tmpl
      ? `Open ${runLabel} in Train`
      : "Open today in Train";
  const openDay = function () {
    haptic();
    trackHomeEvent("home_card_tapped", {
      card: "today_run",
      action: "details",
    });
    navigate(dayTarget);
  };
  const start = function () {
    // The run starts as the Run page opens, so the voice cues are
    // unlocked here, inside the tap.
    unlockSpeech();
    haptic();
    trackHomeEvent("home_card_tapped", {
      card: "today_run",
      action: "start",
    });
    navigate(startTarget);
  };
  const easierTarget = readiness?.easierTarget;
  const startEasier = easierTarget
    ? function () {
        unlockSpeech();
        trackHomeEvent("home_card_tapped", {
          card: "today_run",
          action: "start",
        });
        navigate(easierTarget);
      }
    : null;
  const easierFirst =
    offerEasier &&
    !!startEasier &&
    startable &&
    !inProgress &&
    !locked &&
    variant === "hero";

  const resume = function () {
    if (!inProgress) return;
    trackHomeEvent("home_card_tapped", {
      card: "today_run",
      action: inProgress.reviewPending ? "review" : "resume",
    });
    navigate(inProgress.resumeTarget);
  };
  const underWay = startable && variant === "hero" ? inProgress : null;
  /* The compact card says it in its own three lines, with Resume where
     Start was: a panel of its own inside the card made it twice the height
     and showed as a second tone when pressed (owner, 30 December 2026). */
  const secondUnderWay =
    startable && variant === "compact" && inProgress
      ? standingWords(inProgress)
      : null;

  // Padding in px: at the largest text the word needs the room on a small
  // phone, and the chip ran to the screen's edge.
  const state = (
    <p
      className={
        isCompleted
          ? "pointer-events-none inline-flex min-h-11 items-center gap-[6px] rounded-full bg-muted px-[16px] text-sm font-semibold text-foreground chip-edge dark:border-transparent"
          : "pointer-events-none inline-flex min-h-11 items-center rounded-full bg-muted px-4 text-sm font-semibold text-muted-foreground"
      }
    >
      {isCompleted && <Check className="size-4 shrink-0" aria-hidden="true" />}
      <span>{statusLabel}</span>
      {isCompleted && (
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      )}
    </p>
  );

  const action = underWay ? (
    <HeroInProgress session={underWay} onResume={resume} />
  ) : startable && inProgress ? (
    <ResumeButton session={inProgress} tinted onResume={resume} />
  ) : startable && locked ? (
    <div
      className={
        variant === "hero" ? "space-y-2" : "flex flex-wrap items-center gap-2"
      }
    >
      <Button
        variant={variant === "hero" ? "neutral" : "sport-tinted"}
        className={
          variant === "hero"
            ? "pointer-events-auto w-full text-base"
            : "pointer-events-auto shrink-0"
        }
        onClick={start}
      >
        <Play className="size-4 fill-current" aria-hidden="true" />
        Free run
      </Button>
      <ProButton hero={variant === "hero"} navigate={navigate} />
    </div>
  ) : startable ? (
    variant === "hero" ? (
      <div className="space-y-3">
        {easierFirst && (
          <EasierLink
            summary={readiness?.easierSummary}
            onEasier={startEasier}
          />
        )}
        {readiness && (
          <ReadinessStrip
            readiness={readiness.today.readiness}
            feel={readiness.today.feel}
            onFeel={readiness.today.setFeel}
            easierSummary={readiness.easierSummary}
            onConnectBody={readiness.connectBody ?? null}
            onEasier={easierFirst ? null : startEasier}
          />
        )}
        {/* The screen's one full-width filled button is neutral (DS4,
              DESIGN_GUIDE §14i): the running colour stays on the data. */}
        <HeroActions openLabel={openLabel} onOpen={openDay}>
          <Button
            variant="neutral"
            /* The right side grows with the text: "Start your half marathon"
               takes three lines on a small phone at the largest, and the
               first and last ran up to the pill's round end. */
            className="pointer-events-auto w-full min-w-0 gap-[8px] pr-4 text-base"
            onClick={start}
          >
            {/* px, as the disc's own icon is: at the largest text the race
                day's label needs the room. */}
            <Play
              className="size-[16px] shrink-0 fill-current"
              aria-hidden="true"
            />
            {startLabel ?? "Start run"}
          </Button>
        </HeroActions>
      </div>
    ) : (
      /* The compact card under the hero keeps the screen to one filled
           button (DESIGN_GUIDE §14m rule 21): coral, but tinted. */
      <Button
        variant="sport-tinted"
        aria-label={startLabel ?? "Start run"}
        className="pointer-events-auto shrink-0"
        onClick={start}
      >
        <Play className="size-4 fill-current" aria-hidden="true" />
        Start
      </Button>
    )
  ) : doneRun && variant === "hero" ? (
    <div className="flex flex-wrap items-center gap-2">
      {state}
      <Button
        variant="secondary"
        className="pointer-events-auto"
        onClick={start}
      >
        Start another run
      </Button>
    </div>
  ) : (
    state
  );

  return (
    <SessionHero
      sport="run"
      variant={variant}
      title={other ?? (saysRepeats ? runHeroTitle(tmpl, runLabel) : runLabel)}
      repeats={saysRepeats ? runHeroRepeats(tmpl) : null}
      meta={
        underWay
          ? inProgressMeta(underWay)
          : secondUnderWay
            ? secondUnderWay.facts
            : meta
      }
      kicker={secondUnderWay?.state}
      /* The compact card draws no line, so a locked run says why here. */
      description={
        locked && !other && !inProgress && variant === "compact"
          ? LOCKED_LINE.title
          : undefined
      }
      photo={runPhoto(tmpl?.type, day)}
      line={underWay || easierFirst ? null : line}
      action={action}
      preview={{
        label: openLabel,
        onOpen: openDay,
        hasButton: startable && !locked && !inProgress && variant === "hero",
      }}
    />
  );
}

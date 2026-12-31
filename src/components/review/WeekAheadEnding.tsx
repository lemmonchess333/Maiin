/**
 * The weekly review's ending (App1 Q36): the week ahead as the plan holds
 * it, and any change the app offers for it, each taken in one tap.
 *
 * Rev1 made the review a passive recap; Q36 makes its last card where next
 * week is agreed. It opens on the next session's photograph and the two
 * sessions that come next (`upNext`, owner, 26 December 2026), with the
 * seven days (`weekAheadView`, the week Home and Train read) a tap away,
 * then the offers (`reviewWeekOffers`: the ones Home's
 * sheets and Train's banner already make, through the same commands), then
 * one button. With nothing offered the button is "Looks good". With an
 * offer still open it is "Keep my plan", which sets each one aside as its
 * own "Not now" does, so Home and Train do not ask again that week.
 *
 * The plan is read live (`useHomeProgram`): opened from Monday's
 * notification before Home, the review still shows the week after its
 * rollover, and the commands run through the same engine Home's run.
 */
import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useHomeProgram } from "@/features/program/useHomeProgram";
import {
  raceCheckDismissKey,
  raceLongRunCheck,
} from "@/features/program/raceLongRunCheck";
import { nearRaceAfterBreak } from "@/features/program/nearRace";
import { useRebuildChanges } from "@/features/program/useRebuildChanges";
import { lighterWeekAllowed } from "@/features/program/weekPrescription";
import { usePerformanceWeeks } from "@/hooks/usePerformance";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useClaimMapForProgram } from "@/hooks/useClaimMapForProgram";
import { useSavedRuns } from "@/hooks/useSavedRuns";
import { useSavedSessions } from "@/hooks/useSavedSessions";
import { usePaceInsightFromRuns } from "@/hooks/usePaceInsight";
import {
  localDateString,
  parseLocalDate,
  rollingWindowStart,
} from "@/lib/dateHelpers";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { currentFellBehindPrompt } from "@/lib/fellBehindPrompt";
import { haptic } from "@/lib/haptic";
import { restPhoto } from "@/lib/homePhotos";
import { layOutWeek } from "@/lib/layOutWeek";
import { lighterWeekOffer } from "@/lib/lighterWeekOffer";
import { planDeloadWeek } from "@/lib/planDeloadWeek";
import { deloadDismissKey } from "@/lib/programNotices";
import { realignResultMessage } from "@/lib/realignCopy";
import {
  reviewWeekOffers,
  type WeekOffer,
  type WeekOfferKind,
} from "@/lib/reviewWeekOffers";
import { resolveRunPlan } from "@/lib/runPlanResolver";
import { liftsWait } from "@/lib/runPause";
import { SAVED_WORKOUTS } from "@/lib/savedWorkouts";
import { NOT_THIS_WEEK } from "@/lib/scheduledRunStatus";
import { toast } from "@/lib/toast";
import { upNext, type UpNextSession } from "@/lib/upNext";
import { cn } from "@/lib/utils";
import {
  weekAheadView,
  type WeekAheadDay,
  type WeekAheadView,
} from "@/lib/weekAhead";
import {
  formatShortWeekday,
  formatWeekday,
  formatWeekdayDayMonth,
  joinFacts,
} from "@/utils/formatters";
import { HeroTitle, PhotoHeroFrame } from "@/components/home/SessionHero";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import InlineNumerals from "@/components/ui/InlineNumerals";
import RecapHero from "@/components/review/RecapHero";
import SlideFoot from "@/components/review/SlideFoot";
import SectionHeading from "@/components/ui/SectionHeading";
import type { RaceDistance } from "@/features/program/programTypes";
import MomentumCheckinCard from "./MomentumCheckinCard";

type HomeProgram = ReturnType<typeof useHomeProgram>;

/** Where one offer stands on the card (docs/state-machines.md): open to
 *  take, being taken or routed, taken (with its result), or being undone. */
type OfferStatus = "open" | "busy" | "done" | "undoing";

interface OfferCardState {
  offer: WeekOffer;
  status: OfferStatus;
  /** What the offer did, once taken. */
  line: string | null;
}

/** The offers in the order the card shows them. The two race-plan offers
 *  never show together: the weekly check's prompt speaks first. */
const ORDER: readonly WeekOfferKind[] = [
  "fell-behind",
  "race-check",
  "lighter-week",
  "paces",
];
const REALIGN: readonly WeekOfferKind[] = ["fell-behind", "race-check"];

/** How far back new paces read a race or tempo: the run summary's window. */
const PACE_WINDOW_DAYS = 90;

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** What the week holds: "6 sessions" over "3 lifts and 3 runs", or one
 *  sport's count alone. */
function weekCount(
  lifts: number | null,
  runs: number | null
): { value: number; noun: string; parts: string | null } {
  const lift = plural(lifts ?? 0, "lift", "lifts");
  const run = plural(runs ?? 0, "run", "runs");
  if (lifts !== null && runs !== null) {
    const value = lifts + runs;
    return {
      value,
      noun: plural(value, "session", "sessions"),
      parts: `${lifts} ${lift} and ${runs} ${run}`,
    };
  }
  return lifts !== null
    ? { value: lifts, noun: lift, parts: null }
    : { value: runs ?? 0, noun: run, parts: null };
}

function DayRow({ day }: { day: WeekAheadDay }) {
  const date = parseLocalDate(day.dateKey);
  const quiet = day.past || day.beforeStart;
  // A run taken out of a crowded week says so in its dose's place.
  const runNote = day.run?.notThisWeek ? NOT_THIS_WEEK : day.run?.dose;
  return (
    <li className="row-divider flex min-h-11 items-start gap-3 py-2 [--row-start:calc(3.5*var(--text-sm)+0.75rem)] [--row-end:0px]">
      {/* In ems, so the column grows with larger text and "Today" stays
          inside it. */}
      <p className="w-[3.5em] shrink-0 text-sm leading-snug">
        <span className="sr-only">
          {day.isToday ? "Today, " : ""}
          {formatWeekdayDayMonth(date)}
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "block font-semibold",
            quiet ? "text-muted-foreground" : "text-foreground"
          )}
        >
          {day.isToday ? "Today" : formatShortWeekday(date)}
        </span>
        <span
          aria-hidden="true"
          className="block font-mono text-xs tabular-nums text-muted-foreground"
        >
          {date.getDate()}
        </span>
      </p>
      <div
        className={cn(
          "min-w-0 flex-1 space-y-1 text-sm leading-snug",
          quiet ? "text-muted-foreground" : "text-foreground"
        )}
      >
        {day.beforeStart ? (
          <p className="text-muted-foreground">Before you started</p>
        ) : !day.lift && !day.run ? (
          <p className="text-muted-foreground">Rest</p>
        ) : (
          <>
            {day.lift && (
              <p className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full bg-lifting"
                />
                Lift
              </p>
            )}
            {day.run && (
              <p className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    day.run.notThisWeek ? "bg-muted-foreground" : "bg-running"
                  )}
                />
                <span
                  className={cn(
                    "min-w-0",
                    day.run.notThisWeek && "text-muted-foreground"
                  )}
                >
                  {day.run.name}
                  {runNote && (
                    <span className="text-muted-foreground">
                      {"\u00A0· "}
                      {runNote}
                    </span>
                  )}
                </span>
              </p>
            )}
          </>
        )}
      </div>
    </li>
  );
}

/** What the week plans of each sport; null for one it plans none of. */
function plannedCounts({ days, lifts, runs }: WeekAheadView): {
  lifts: number | null;
  runs: number | null;
} {
  /* A runner with no run plan has no count of runs, but the days still
     draw the ones they run: the figure counted the lifts alone over a list
     that held both. */
  const drawn = days.filter(
    (d) => d.run && !d.run.notThisWeek && !d.beforeStart
  ).length;
  return { lifts, runs: runs ?? (drawn > 0 ? drawn : null) };
}

function LiftOrder({ order }: { order: readonly string[] }) {
  /* Lifts follow their order, not a weekday (ADR-0002): the order is said
     once, as Train's plan says it. */
  return order.length > 0 ? (
    <p className="mt-1 text-sm text-muted-foreground">
      Lifts in order: {joinFacts([...order])}
    </p>
  ) : null;
}

function DayList({ days }: { days: readonly WeekAheadDay[] }) {
  return (
    <ul aria-label="Your week">
      {days.map((day) => (
        <DayRow key={day.dateKey} day={day} />
      ))}
    </ul>
  );
}

/** The reason stays visible even when the seven-day list is closed. */
function PauseNotice({
  reason,
}: {
  reason: NonNullable<WeekAheadView["runsOff"]>;
}) {
  return (
    <div className="space-y-1">
      <p className="text-base font-semibold text-foreground">{reason.title}</p>
      <p className="text-sm text-muted-foreground">{reason.body}</p>
    </div>
  );
}

/** The week ahead's figure, its seven days and the lifts' order. */
function WeekPlan({
  view,
  loading,
}: {
  view: WeekAheadView;
  /** The plan is still being read: the days wait rather than show a week
   *  without its runs. */
  loading: boolean;
}) {
  const { days, liftOrder, planLine, runsOff } = view;
  const { lifts, runs } = plannedCounts(view);
  const count = weekCount(lifts, runs);
  if (loading) {
    return (
      <div
        role="status"
        aria-label="Loading the week ahead"
        className="h-72 rounded-2xl bg-muted motion-safe:animate-pulse"
      />
    );
  }
  return (
    <div className="space-y-4">
      {planLine && <p className="text-sm text-muted-foreground">{planLine}</p>}
      {lifts !== null || runs !== null ? (
        <div>
          <RecapHero value={count.value} noun={count.noun}>
            {count.parts}
          </RecapHero>
          <LiftOrder order={liftOrder} />
        </div>
      ) : (
        !runsOff && (
          <p className="text-base text-muted-foreground">
            Train when it suits you. Log it and it counts.
          </p>
        )
      )}
      {/* D2: why the week holds no runs, or nothing at all, in the plan's
          own words for it. */}
      {runsOff && <PauseNotice reason={runsOff} />}
      <DayList days={days} />
    </div>
  );
}

function UpNextRow({
  session,
  todayKey,
}: {
  session: UpNextSession;
  todayKey: string;
}) {
  const days = Math.round(
    (parseLocalDate(session.day).getTime() -
      parseLocalDate(todayKey).getTime()) /
      86_400_000
  );
  const when =
    days === 0
      ? "Today"
      : days === 1
        ? "Tomorrow"
        : formatWeekday(parseLocalDate(session.day));
  return (
    <li className="row-divider flex items-center gap-3 py-2.5 [--row-end:0px] [--row-start:0px]">
      <span
        aria-hidden="true"
        className="flex h-[56px] w-[64px] shrink-0 items-center justify-center"
      >
        {session.art && (
          <img
            src={session.art}
            alt=""
            draggable={false}
            decoding="async"
            className="exercise-drawing max-h-[56px] w-auto max-w-full object-contain"
          />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold text-foreground">
          <InlineNumerals>{session.title}</InlineNumerals>
        </span>
        <span className="block text-sm text-muted-foreground">
          <InlineNumerals>
            {joinFacts([when, ...(session.dose?.split(" · ") ?? [])])}
          </InlineNumerals>
        </span>
      </span>
    </li>
  );
}

/**
 * The card's opening: the next session's photograph, what the week plans,
 * the next two sessions and, a tap away, all seven days. The sessions are
 * read from the week as Home lays it out, on the lifts and runs saved this
 * week, so a session done this morning is not up next.
 */
function UpNext({
  view,
  program,
  todayKey,
}: {
  view: WeekAheadView;
  program: HomeProgram;
  todayKey: string;
}) {
  const { user, profile } = useAuth();
  const { programState } = program;
  const [open, setOpen] = useState(false);
  const daysId = useId();
  const window = useMemo(
    () => ({ since: view.weekKey, until: todayKey }),
    [view.weekKey, todayKey]
  );
  const workouts = useSavedSessions(SAVED_WORKOUTS, user?.uid ?? null, window);
  const runs = useClaimMapForProgram(programState, todayKey);
  // An illness preserves the lift queue for later. The mere presence of
  // unfinished sessions must not put them on the review as "Up next".
  const resting = liftsWait(programState?.runPlan?.pause);
  const loading =
    program.loading || (!resting && (workouts.loading || runs.loading));
  const next = useMemo(
    () =>
      loading || resting
        ? []
        : upNext({
            week: layOutWeek({
              weekKey: view.weekKey,
              today: todayKey,
              profile,
              programState,
              workouts: workouts.items,
              runs: runs.runs,
              claimMap: runs.claimMap,
            }),
            profile,
            programState,
          }),
    [
      loading,
      resting,
      view.weekKey,
      todayKey,
      profile,
      programState,
      workouts.items,
      runs.runs,
      runs.claimMap,
    ]
  );
  const { lifts, runs: runCount } = plannedCounts(view);
  const planned = lifts !== null || runCount !== null;
  const count = weekCount(lifts, runCount);
  const named = loading || next.length > 0;
  return (
    <>
      <PhotoHeroFrame
        story
        photo={loading ? null : (next[0]?.photo ?? restPhoto(todayKey))}
      >
        {named && (
          <p className="text-sm font-semibold text-foreground">
            The week ahead
          </p>
        )}
        <HeroTitle title={named ? "Up next" : "The week ahead"} oneLine />
        {(program.loading || planned || !view.runsOff) && (
          <p className="mt-2 text-base font-semibold text-foreground">
            {program.loading ? (
              "\u00A0"
            ) : planned ? (
              <InlineNumerals>
                {`${count.parts ?? `${count.value} ${count.noun}`} this week`}
              </InlineNumerals>
            ) : (
              "Train when it suits you. Log it and it counts."
            )}
          </p>
        )}
        {view.planLine && !program.loading && (
          <p className="text-sm text-muted-foreground">
            <InlineNumerals>{view.planLine}</InlineNumerals>
          </p>
        )}
      </PhotoHeroFrame>
      {!program.loading && view.runsOff && (
        <div className="mt-3 rounded-2xl bg-card p-4 surface-flat">
          <PauseNotice reason={view.runsOff} />
        </div>
      )}
      {loading ? (
        <div
          role="status"
          aria-label="Loading the week ahead"
          className="mt-3 h-[153px] rounded-2xl bg-muted motion-safe:animate-pulse"
        />
      ) : (
        next.length > 0 && (
          <ul
            aria-label="Up next"
            className="mt-3 rounded-2xl bg-card px-4 surface-flat"
          >
            {next.map((session) => (
              <UpNextRow
                key={session.key}
                session={session}
                todayKey={todayKey}
              />
            ))}
          </ul>
        )
      )}
      {!program.loading && (planned || view.runsOff) && (
        <div className="mt-1">
          <Button
            variant="ghost"
            aria-expanded={open}
            aria-controls={daysId}
            className="-ml-2 gap-1.5 px-2 font-semibold"
            onClick={() => {
              haptic("light");
              setOpen((was) => !was);
            }}
          >
            {open ? "Hide the seven days" : "See all seven days"}
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-4 text-muted-foreground transition-transform duration-150 ease-out motion-reduce:transition-none",
                open && "rotate-180"
              )}
            />
          </Button>
          <Collapse open={open} id={daysId}>
            <LiftOrder order={view.liftOrder} />
            <DayList days={view.days} />
          </Collapse>
        </div>
      )}
    </>
  );
}

function OfferCard({
  offer,
  status,
  busyAction,
  line,
  locked,
  onAccept,
  onRoute,
  onUndo,
}: {
  offer: WeekOffer;
  status: OfferStatus;
  /** Which of its buttons is under way, while `status` is "busy". */
  busyAction: "accept" | "route" | null;
  /** The result, once taken. */
  line: string | null;
  /** Another offer, or closing, is under way. */
  locked: boolean;
  onAccept: () => void;
  onRoute: () => void;
  onUndo: () => void;
}) {
  /* The screen's one filled button is "Looks good" (§14i): an offer's
     action is its sport's tinted form, or a neutral one for a change to
     both sports. */
  const lead = offer.sport === "run" ? "sport-tinted" : "secondary";
  const taken = status === "done" || status === "undoing";
  const accept = offer.acceptLabel && (
    <Button
      key="accept"
      variant={offer.routeFirst ? "ghost" : lead}
      loading={status === "busy" && busyAction === "accept"}
      disabled={locked || status === "busy"}
      onClick={onAccept}
    >
      {offer.acceptLabel}
    </Button>
  );
  const route = offer.route && (
    <Button
      key="route"
      variant={offer.routeFirst || !offer.acceptLabel ? lead : "ghost"}
      loading={status === "busy" && busyAction === "route"}
      disabled={locked || status === "busy"}
      onClick={onRoute}
    >
      {offer.route.label}
    </Button>
  );
  return (
    <section
      aria-label={offer.title}
      className="space-y-2 rounded-2xl bg-card p-4 surface-flat"
    >
      <SectionHeading size="compact" as="h3">
        {offer.title}
      </SectionHeading>
      {taken ? (
        <>
          <p role="status" className="text-sm text-foreground">
            {line}
          </p>
          {offer.undoable && (
            <Button
              variant="ghost"
              loading={status === "undoing"}
              disabled={locked}
              onClick={onUndo}
            >
              Undo
            </Button>
          )}
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{offer.reason}</p>
          {offer.change && (
            <p className="text-sm text-muted-foreground">{offer.change}</p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            {offer.routeFirst ? [route, accept] : [accept, route]}
          </div>
        </>
      )}
    </section>
  );
}

/** Swallows a rejection: a step whose failure is already said, or that
 *  only sets an offer aside. */
async function settle(step: Promise<unknown>): Promise<void> {
  try {
    await step;
  } catch {
    /* said by the writer, or nothing to say */
  }
}

/**
 * The offers and the closing button. Its own component so its reads (the
 * score's last week, the runs new paces come from) are made only on the
 * review's last card, not on the page before a first review.
 */
function WeekAgreement({
  program,
  todayKey,
  unit,
  onClose,
  children,
}: {
  program: HomeProgram;
  todayKey: string;
  unit: DistanceUnit;
  onClose: () => void;
  /** Why the person trains and the check-in, between the offers and the
   *  button. */
  children: ReactNode;
}) {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const programState = program.programState;

  /* Train's lighter-week offer, as Train decides it (Program.tsx,
     `lighterWeekOffer`), set aside per programme week under Train's own
     key. The one place the review asks: Train's words for the reason that
     fired are handed on as `why`. */
  const {
    weeks: perfWeeks,
    currentWeek: perfWeek,
    previousWeek: perfPreviousWeek,
  } = usePerformanceWeeks(3);
  const deloadNotice = useDismissOnce(
    deloadDismissKey(`w${programState?.weekNumber ?? 1}`)
  );
  const raceGoal = resolveRunPlan(profile, programState, todayKey).raceGoal;
  const trainOffer =
    programState && !deloadNotice.dismissed
      ? lighterWeekOffer({
          week: perfWeek,
          previous: perfPreviousWeek,
          // The week before that, only when the series has no gap between.
          before:
            perfWeeks.length >= 3 && perfWeeks.at(-2) === perfPreviousWeek
              ? perfWeeks.at(-3)
              : null,
          plan: {
            lifts: programState.workouts?.length ?? 0,
            runs: programState.runDays?.length ?? 0,
          },
          lighterWeekAllowed: lighterWeekAllowed(programState),
          currentWeek: programState.runPlan?.currentWeek,
          totalWeeks: programState.runPlan?.totalWeeks,
          distance: raceGoal?.distance as RaceDistance | undefined,
        })
      : null;
  const lighterWeek: { why: string | null } | null = trainOffer
    ? { why: trainOffer.why }
    : null;

  /* Home's race check (Run24 (11)), set aside per week under Home's key. */
  const raceCheck = useMemo(
    () =>
      raceLongRunCheck({
        profile,
        programState,
        recentRuns: program.recentRuns,
        today: todayKey,
      }),
    [profile, programState, program.recentRuns, todayKey]
  );
  const raceCheckNotice = useDismissOnce(
    raceCheckDismissKey(raceCheck?.weekKey ?? null)
  );
  const raceModeActive = profile?.runMode === "race_prep" && !!profile.raceGoal;
  const prompt = currentFellBehindPrompt(programState, todayKey);
  /* D3: a race with no week left to build in is asked about on Home and
     Train, where the person is first asked whether they have been ill. A
     realign changes nothing there, so the review offers none. */
  const raceIsNext = useMemo(
    () =>
      nearRaceAfterBreak({
        profile,
        programState,
        recentRuns: program.recentRuns,
        today: todayKey,
      }) !== null,
    [profile, programState, program.recentRuns, todayKey]
  );
  const realignAsked =
    raceModeActive &&
    !raceIsNext &&
    (prompt !== null || (raceCheck !== null && !raceCheckNotice.dismissed));
  const realignChanges = useRebuildChanges(
    realignAsked
      ? {
          profile,
          programState,
          recentLayoff: program.recentLayoff,
          recentRuns: program.recentRuns,
          today: todayKey,
        }
      : null
  );

  /* New paces, as the run summary offers them (Run24 (4)). Read only for
     someone with paces to change. */
  const paceWindow = useMemo(
    () =>
      profile?.runFitness
        ? {
            since: localDateString(
              rollingWindowStart(PACE_WINDOW_DAYS, parseLocalDate(todayKey))
            ),
            until: todayKey,
          }
        : null,
    [profile?.runFitness, todayKey]
  );
  const paceRuns = useSavedRuns(paceWindow);
  const pace = usePaceInsightFromRuns(paceRuns.runs, {
    enabled: paceWindow !== null,
    loading: paceRuns.loading,
    firstPaces: true,
  });

  const offers = reviewWeekOffers({
    fellBehind:
      raceModeActive && prompt && !raceIsNext && realignChanges !== null
        ? {
            realRunCount: prompt.realRunCount,
            weeklyTarget: prompt.weeklyTarget,
          }
        : null,
    realignChanges: realignChanges !== false,
    recentLayoff: program.recentLayoff,
    raceCheck:
      raceCheck &&
      !raceCheckNotice.dismissed &&
      profile?.raceGoal &&
      realignChanges !== null
        ? { ...raceCheck, distance: profile.raceGoal.distance }
        : null,
    lighterWeek:
      lighterWeek && programState
        ? {
            why: lighterWeek.why,
            liftSessions: programState.workouts.filter(
              (workout) => !workout.completed && !workout.skipped
            ).length,
            runsEased: planDeloadWeek(programState.runDays ?? [], todayKey)
              .length,
          }
        : null,
    paces: pace.insight
      ? {
          direction: pace.insight.direction,
          currentVdot: pace.insight.currentVdot,
          suggestedVdot: pace.insight.suggestedVdot,
        }
      : null,
    unit,
  });

  /* An offer being taken, routed or undone, held as it was tapped: the
     live plan can stop offering it before the command answers. */
  const [pending, setPending] = useState<{
    offer: WeekOffer;
    action: "accept" | "route" | "undo";
  } | null>(null);
  /* The offers taken here, with what each did. */
  const [taken, setTaken] = useState<
    Partial<Record<WeekOfferKind, { offer: WeekOffer; line: string }>>
  >({});
  const [closing, setClosing] = useState(false);
  const busyRef = useRef(false);

  const realignTaken = REALIGN.some((kind) => taken[kind]);
  const cards = ORDER.flatMap((kind): OfferCardState[] => {
    const done = taken[kind];
    const mine = pending?.offer.kind === kind ? pending : null;
    if (done) {
      const status = mine?.action === "undo" ? "undoing" : "done";
      return [{ offer: done.offer, status, line: done.line }];
    }
    if (mine) return [{ offer: mine.offer, status: "busy", line: null }];
    if (realignTaken && REALIGN.includes(kind)) return [];
    const live = offers.find((offer) => offer.kind === kind);
    return live ? [{ offer: live, status: "open", line: null }] : [];
  });
  const open = cards.filter((card) => card.status === "open");

  async function accept(offer: WeekOffer) {
    if (pending || closing || busyRef.current) return;
    busyRef.current = true;
    haptic("light");
    setPending({ offer, action: "accept" });
    let line: string | null = null;
    try {
      if (offer.kind === "fell-behind" || offer.kind === "race-check") {
        const result = await program.realignRacePlan();
        // A refusal or a failed save has already been said by the writer.
        if (result.status === "applied") {
          line = profile?.raceGoal
            ? realignResultMessage({
                timing: result.timing,
                distance: profile.raceGoal.distance,
                weeksLeft: result.weeksLeft,
              })
            : "Plan realigned.";
          if (offer.kind === "race-check") raceCheckNotice.dismiss();
        }
      } else if (offer.kind === "lighter-week") {
        if (await program.applyDeloadWeek()) line = offer.doneLine;
        else
          toast.error(
            "Couldn’t take a lighter week. Check your connection and try again."
          );
      } else {
        const result = await pace.accept();
        if (result === "success") line = offer.doneLine;
        else if (result === "failure")
          toast.error("Couldn’t update your paces. Try again.");
      }
      if (line) {
        haptic("success");
        const result = line;
        setTaken((now) => ({ ...now, [offer.kind]: { offer, line: result } }));
      }
    } catch {
      toast.error(
        "Couldn’t change your plan. Check your connection and try again."
      );
    } finally {
      busyRef.current = false;
      setPending(null);
    }
  }

  async function undo(offer: WeekOffer) {
    if (pending || closing || busyRef.current) return;
    busyRef.current = true;
    haptic("light");
    setPending({ offer, action: "undo" });
    let undone = false;
    try {
      undone = await program.revertDeloadWeek();
      if (undone) {
        setTaken((now) => {
          const next = { ...now };
          delete next[offer.kind];
          return next;
        });
      } else {
        toast.error("Couldn’t undo the lighter week.");
      }
    } catch {
      toast.error("Couldn’t undo the lighter week.");
    } finally {
      busyRef.current = false;
      setPending(null);
    }
  }

  /** Set one offer aside, as its own "Not now" does where it lives. */
  async function setAside(offer: WeekOffer) {
    if (offer.kind === "fell-behind")
      await settle(program.dismissFellBehindPrompt());
    else if (offer.kind === "race-check") raceCheckNotice.dismiss();
    else if (offer.kind === "lighter-week") deloadNotice.dismiss();
    else pace.dismiss();
  }

  async function route(offer: WeekOffer) {
    if (!offer.route || pending || closing || busyRef.current) return;
    busyRef.current = true;
    haptic("light");
    setPending({ offer, action: "route" });
    try {
      // The race's date is changed on its own page: the offer is answered.
      await setAside(offer);
      navigate(offer.route.to);
    } finally {
      busyRef.current = false;
    }
  }

  async function keepPlan() {
    if (pending || closing || busyRef.current) return;
    busyRef.current = true;
    haptic("light");
    setClosing(true);
    try {
      for (const card of open) await setAside(card.offer);
      onClose();
    } finally {
      busyRef.current = false;
    }
  }

  return (
    <>
      {cards.length > 0 && (
        <div className="mt-4 space-y-3">
          {cards.map((card) => (
            <OfferCard
              key={card.offer.kind}
              offer={card.offer}
              status={card.status}
              busyAction={
                pending && pending.offer.kind === card.offer.kind
                  ? pending.action === "undo"
                    ? null
                    : pending.action
                  : null
              }
              line={card.line}
              locked={
                closing || (!!pending && pending.offer.kind !== card.offer.kind)
              }
              onAccept={() => void accept(card.offer)}
              onRoute={() => void route(card.offer)}
              onUndo={() => void undo(card.offer)}
            />
          ))}
        </div>
      )}
      <div className="mt-4 mb-6 space-y-6">{children}</div>
      <SlideFoot>
        <Button
          variant="neutral"
          fullWidth
          loading={closing}
          disabled={!!pending}
          onClick={() => (open.length > 0 ? void keepPlan() : onClose())}
        >
          {open.length > 0 ? "Keep my plan" : "Looks good"}
        </Button>
      </SlideFoot>
    </>
  );
}

/**
 * The week ahead. As the review's last card (`preview` false) it carries
 * its heading, the offers and the closing button; before a first review
 * (`preview`) it is the plan alone, under the page's own heading and Done.
 */
export default function WeekAheadEnding({
  reviewedWeekKey,
  trainingWhy,
  uid,
  onClose,
  preview = false,
}: {
  /** The reviewed week: the momentum check-in's key. */
  reviewedWeekKey: string;
  trainingWhy: string | undefined;
  uid: string | null;
  onClose: () => void;
  preview?: boolean;
}) {
  const { profile } = useAuth();
  const program = useHomeProgram();
  const todayKey = useLocalDateKey();
  const unit = useDistanceUnit();
  const view = useMemo(
    () =>
      weekAheadView({
        todayKey,
        profile,
        programState: program.programState,
        unit,
      }),
    [todayKey, profile, program.programState, unit]
  );

  const extras = (
    <>
      {/* D16: the personal "why", resurfaced in the user's own words, on a
          review only: never on the page before a first one. */}
      {trainingWhy && !preview && (
        <div className="space-y-2">
          <SectionHeading size="compact">Why you train</SectionHeading>
          <p className="text-xl font-semibold text-foreground">
            &ldquo;{trainingWhy}&rdquo;
          </p>
          <p className="text-sm text-muted-foreground">
            You wrote this when you started.
          </p>
        </div>
      )}
      {/* CHECKIN-01: gone for the week once answered or dismissed. Not
          asked before a first review: no week has gone by to have felt
          like anything (a quiet week still can: "A bit much"). */}
      {uid && !preview && (
        <MomentumCheckinCard uid={uid} weekKey={reviewedWeekKey} />
      )}
    </>
  );

  if (preview) {
    return (
      <div className="space-y-6">
        {program.controller}
        <WeekPlan view={view} loading={program.loading} />
        {extras}
      </div>
    );
  }
  return (
    <div className="flex flex-1 flex-col">
      {program.controller}
      <UpNext view={view} program={program} todayKey={todayKey} />
      <WeekAgreement
        program={program}
        todayKey={todayKey}
        unit={unit}
        onClose={onClose}
      >
        {extras}
      </WeekAgreement>
    </div>
  );
}

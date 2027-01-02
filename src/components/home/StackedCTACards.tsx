import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { m } from "framer-motion";
import type { TodaySession } from "@/lib/todaySession";
import LiftCTACard from "@/components/home/LiftCTACard";
import RunCTACard from "@/components/home/RunCTACard";
import RestDayCard from "@/components/home/RestDayCard";
import FirstMealCard from "@/components/home/FirstMealCard";
import InProgressStrip from "@/components/session/InProgressStrip";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import { track as trackHomeEvent } from "@/lib/homeAnalytics";
import type { DistanceUnit } from "@/lib/distanceUnits";
import type { LiftUnit } from "@/lib/liftLoad";
import { heroLead, type HeroLine, type LastSetsOf } from "@/lib/homeHero";
import type { ComponentProps, ReactNode } from "react";

const stagger = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.08 } },
};
const fadeUp = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATION_BASE, ease: EASE_OUT },
  },
};

/**
 * Today's session as Home's hero (DS4), with the stack's other pieces:
 * a session under way that is not today's leads on a strip of its own, so
 * it is the first thing seen; on a day with two sessions the second is a
 * compact card under the hero; a lifting day with no workout linked says
 * so. Under them, while something hurts or the person is ill (D2), what
 * the plan is doing about the runs and the way to say how it is. Water,
 * weight and food live further down Home: they are the day's
 * vitals, not its session.
 *
 * Which sessions show, and what each says, is decided by `todaySession`;
 * this draws the answer, and `heroLead` (homeHero.ts) gives the same lead
 * for the kicker.
 */
export default function StackedCTACards({
  session,
  navigate,
  unit,
  todayKey,
  liftUnit = "kg",
  smallPlates = false,
  freeRunLine = null,
  runReturnHero,
  liftReadiness = null,
  runReadiness = null,
  offerEasier = false,
  lastSetsOf,
  isPro = false,
  longRunNotice = null,
}: {
  /** Today's session, as `todaySession` decided it. */
  session: TodaySession;
  navigate: (p: string) => void;
  /** The reader's unit: a long run is named in it. */
  unit: DistanceUnit;
  /** Local "yyyy-MM-dd" from Home's `useLocalDateKey`. */
  todayKey: string;
  /** The lifter's unit, for the hero line's loads. */
  liftUnit?: LiftUnit;
  /** The plan's small plates, for the lift line's loads. */
  smallPlates?: boolean;
  /** A free run's line, the week's distance (`freeRunHeroLine`), drawn
   *  when the hero is a run with no plan behind it. */
  freeRunLine?: HeroLine | null;
  /** The first easy run back takes the leading run's slot, never a second Start. */
  runReturnHero?: ReactNode;
  /** Readiness for the lift hero (`useTodayReadiness`); the compact card
   *  under a run hero shows none. */
  liftReadiness?: ComponentProps<typeof LiftCTACard>["readiness"];
  /** Readiness for the run hero (`useTodayReadiness`); the compact card
   *  under a lift hero shows none. */
  runReadiness?: ComponentProps<typeof RunCTACard>["readiness"];
  /** The morning after a missed day, the hero offers its easier session
   *  under its name (`EasierLink`). */
  offerEasier?: boolean;
  /** Last time's counted sets for each lift, as Train's "Last:" line
   *  reads them (`lastSetsBySlot`), for the lift hero's line. */
  lastSetsOf: LastSetsOf;
  /** Whether the user has Pro photo meal logging (FirstMealCard copy). */
  isPro?: boolean;
  /** D4: Sunday's long run, offered on Monday, or the way back once it is
   *  on tomorrow (`LongRunNotice`). */
  longRunNotice?: ReactNode;
}) {
  const { lift, run, rest, pause } = session;
  // On a day with both, the run leads when running is the person's aim,
  // when the lift has no workout to draw, and when the lift is done and
  // the run is not (`heroLead`, which the label beside the date reads too).
  const runLeads = !!run && heroLead(session) === "run";
  const runCard = run && !runReturnHero && (
    <m.div key="run" variants={fadeUp}>
      <RunCTACard
        todayRun={run.runDay}
        racePace={run.racePace}
        completed={run.completed}
        doneRun={run.done}
        startLabel={run.startLabel}
        locked={run.locked}
        navigate={navigate}
        dose={run.dose}
        unit={unit}
        todayKey={todayKey}
        inProgress={run.inProgress}
        startTarget={run.startTarget}
        easyPaceSPerKm={run.easyPaceSPerKm}
        intervalPaceSPerKm={run.intervalPaceSPerKm}
        firstHard={run.firstHard}
        freeLine={freeRunLine}
        variant={runLeads ? "hero" : "compact"}
        readiness={runLeads ? runReadiness : null}
        offerEasier={offerEasier}
      />
    </m.div>
  );
  const liftCard = lift?.workout ? (
    <m.div key="lift" variants={fadeUp}>
      <LiftCTACard
        nextWorkout={lift.workout}
        dayLabel={lift.name ?? undefined}
        rest={session.restContext}
        navigate={navigate}
        muscleGroups={lift.muscleGroups}
        dayTarget={lift.dayTarget}
        startTarget={lift.startTarget}
        isStartable={lift.isStartable}
        status={lift.status}
        movedFrom={lift.movedFrom}
        inProgress={lift.inProgress}
        unit={liftUnit}
        smallPlates={smallPlates}
        isLightForLongRun={lift.isLightForLongRun}
        variant={runLeads ? "compact" : "hero"}
        readiness={runLeads ? null : liftReadiness}
        offerEasier={offerEasier}
        lastSetsOf={lastSetsOf}
      />
    </m.div>
  ) : lift ? (
    <m.div key="lift-recovery" variants={fadeUp}>
      {/* Legacy schedules can outnumber the programme's workouts.
          Keep the next-session choice with Programme's rotation
          (ADR-0002), without deep-linking to an overflow index. */}
      <Banner
        variant="neutral"
        title="Check your lifting plan"
        description="Today is a lifting day, but no workout is linked. Open your programme to review your weekly layout."
        action={
          <Button
            variant="secondary"
            onClick={() => {
              haptic();
              trackHomeEvent("home_card_tapped", {
                card: "today_workout",
                action: "details",
              });
              navigate("/program");
            }}
          >
            Open programme
          </Button>
        }
      />
    </m.div>
  ) : null;

  const pauseCard = pause && (
    <m.div key="pause" variants={fadeUp}>
      <Banner
        variant="info"
        // Over the hero, whose photograph runs up behind the header: a wash
        // there was dark text on a dark picture in the light theme.
        className={pause.race ? "bg-card" : undefined}
        title={pause.title}
        description={pause.body}
        action={
          <Button
            variant="sport-tinted"
            onClick={() => {
              haptic();
              navigate(pause.target);
            }}
          >
            {pause.action}
          </Button>
        }
      />
    </m.div>
  );

  return (
    <m.div
      className="space-y-3"
      initial={false}
      animate="visible"
      variants={stagger}
    >
      {/* D3: whether to race is said over the race's own Start. */}
      {pause?.race && pauseCard}
      {session.inProgressElsewhere?.map((strip) => (
        <m.div key={`in-progress-${strip.sport}`} variants={fadeUp}>
          <InProgressStrip
            session={strip}
            onResume={() => {
              trackHomeEvent("home_card_tapped", {
                card: strip.sport === "run" ? "today_run" : "today_workout",
                action: strip.reviewPending ? "review" : "resume",
              });
              navigate(strip.resumeTarget);
            }}
          />
        </m.div>
      ))}
      {runReturnHero}
      {runLeads ? (
        <>
          {runCard}
          {liftCard}
        </>
      ) : (
        <>
          {liftCard}
          {runCard}
        </>
      )}
      {rest && !runReturnHero && (
        <m.div key="rest" variants={fadeUp}>
          {/* Rest-day hero. Previously neither lift nor run rendered on
              rest days and the page looked half-empty — users couldn't
              distinguish "scheduled rest" from "something broke". The
              first-workout and free-run offers say what they are in the
              kicker beside the date (`heroKicker`). */}
          {rest.kind === "first-workout" ? (
            <LiftCTACard
              nextWorkout={rest.workout}
              dayLabel={rest.name}
              rest={session.restContext}
              navigate={navigate}
              muscleGroups={rest.muscleGroups}
              dayTarget={rest.dayTarget}
              startTarget={rest.startTarget}
              inProgress={rest.inProgress}
              unit={liftUnit}
              smallPlates={smallPlates}
              lastSetsOf={lastSetsOf}
            />
          ) : rest.kind === "free-run" ? (
            <RunCTACard
              todayRun={null}
              navigate={navigate}
              unit={unit}
              todayKey={todayKey}
              inProgress={rest.inProgress}
              doneRun={rest.done}
              startTarget={rest.startTarget}
              freeLine={freeRunLine}
            />
          ) : rest.kind === "first-meal" ? (
            <FirstMealCard
              navigate={navigate}
              todayKey={todayKey}
              isPro={isPro}
            />
          ) : (
            <RestDayCard
              tomorrow={rest.tomorrow}
              reason={rest.reason}
              navigate={navigate}
              todayKey={todayKey}
              runsOff={pause?.off}
            />
          )}
        </m.div>
      )}
      {!pause?.race && pauseCard}
      {longRunNotice && (
        <m.div key="long-run" variants={fadeUp}>
          {longRunNotice}
        </m.div>
      )}
    </m.div>
  );
}

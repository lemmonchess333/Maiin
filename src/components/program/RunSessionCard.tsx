import { useNavigate } from "react-router-dom";
import { ArrowRight, Lock, Play, RotateCcw } from "lucide-react";
import {
  HeroMeta,
  HeroName,
  PhotoHeroFrame,
} from "@/components/home/SessionHero";
import InProgressStrip from "@/components/session/InProgressStrip";
import { Button } from "@/components/ui/Button";
import { withStartOnArrival } from "@/features/run/startOnArrival";
import { useProCtaLabel } from "@/hooks/useProCtaLabel";
import { useRacePlanLocked } from "@/hooks/useRacePlanLock";
import { useSessionsInFlight } from "@/hooks/useSessionsInFlight";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { haptic } from "@/lib/haptic";
import { runHeroRepeats, runHeroTitle } from "@/lib/homeHero";
import { runPhoto } from "@/lib/homePhotos";
import { track as trackPaywall } from "@/lib/paywallAnalytics";
import { racePaceWorkFor } from "@/lib/racePace";
import { RACE_PLAN_UPGRADE_PATH } from "@/lib/racePlanAccess";
import {
  runInProgress,
  storedRunName,
  storedRunTemplate,
} from "@/lib/sessionsInFlight";
import { unlockSpeech } from "@/lib/speechUnlock";
import type { ProgramState } from "@/features/program/programTypes";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";
import type { RunDay } from "./useRunDay";

/** A run that fills no slot of the plan. Free on every plan. */
const FREE_RUN = "/run?type=freerun";

/** The day, as short as it can be said. */
function dayWord(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return "Today";
  const tomorrow = localDateString(addLocalDays(parseLocalDate(todayKey), 1));
  return dateKey === tomorrow
    ? "Tomorrow"
    : formatShortWeekdayDayMonth(parseLocalDate(dateKey));
}

/**
 * The head of a run's own page: Home's photograph of the same run on Train's
 * short card, with what it is, its name and its one button.
 *
 * The button follows Train's card for the same day. Today's run starts, as
 * Home's does, straight into the run. Another day's opens the run screen
 * with it set up, where the shoe and the treadmill are, and a second button
 * weight, since it is not today's to do. On a race plan that waits on Pro
 * today's is a free run, with Pro and a plan that is free under it; the race
 * itself always starts. A run under way takes Start's place, since a second
 * cannot start beside it. A finished run opens as it was saved, and a
 * skipped one goes back on the plan.
 */
export default function RunSessionCard({
  day,
  profile,
  programState,
}: {
  day: RunDay;
  profile: UserProfile | null;
  programState: ProgramState | null;
}) {
  const navigate = useNavigate();
  const inFlight = useSessionsInFlight(profile?.uid);
  const planLocked = useRacePlanLocked(programState?.runPlan);
  const proLabel = useProCtaLabel();
  const { run, status, template, isRace } = day;
  const locked = planLocked && day.open && day.isToday && !isRace;
  const title = runHeroTitle(template, day.name);
  const go = (to: string) => {
    haptic();
    navigate(to);
  };

  const facts = [
    ...(status ? [status.label] : []),
    status && day.isToday
      ? "Today"
      : status
        ? formatShortWeekdayDayMonth(parseLocalDate(day.dateKey))
        : dayWord(day.dateKey, day.todayKey),
    ...day.dose,
    // A distance and its minutes fill the line; the pace is in the plan.
    ...(day.pace && day.dose.length < 2 && !status ? [day.pace] : []),
  ];

  const underWay =
    day.open && inFlight.run
      ? runInProgress(
          inFlight.run,
          storedRunName(
            inFlight.run.config,
            racePaceWorkFor(
              storedRunTemplate(inFlight.run.config),
              profile,
              programState?.runPlan
            ),
            day.unit
          )
        )
      : null;

  const action = underWay ? (
    <InProgressStrip
      session={underWay}
      onCard={
        !!day.runDay?.id &&
        inFlight.run?.config.planMetadata?.scheduledRunId === day.runDay.id
      }
      raised
      onResume={() => navigate(underWay.resumeTarget)}
    />
  ) : day.open && day.isToday ? (
    <Button
      variant="neutral"
      fullWidth
      className="text-base"
      leftIcon={<Play className="size-4" fill="currentColor" />}
      onClick={() => {
        // The run starts as the run screen opens, so its voice is unlocked
        // inside this tap.
        unlockSpeech();
        go(withStartOnArrival((!locked && run.startUrl) || FREE_RUN));
      }}
    >
      {locked ? "Free run" : isRace ? "Start race" : "Start run"}
    </Button>
  ) : day.open && run.startUrl ? (
    <Button
      variant="secondary"
      fullWidth
      className="text-base"
      rightIcon={<ArrowRight className="size-4" />}
      onClick={() => go(run.startUrl!)}
    >
      {isRace ? "Set up race" : "Set up run"}
    </Button>
  ) : status?.done && day.savedRunId ? (
    <Button
      variant="secondary"
      fullWidth
      className="text-base"
      rightIcon={<ArrowRight className="size-4" />}
      onClick={() => go(`/run/${day.savedRunId}`)}
    >
      View this run
    </Button>
  ) : day.canRestore ? (
    <Button
      variant="secondary"
      fullWidth
      className="text-base"
      disabled={day.pending}
      leftIcon={<RotateCcw className="size-4" />}
      onClick={() => void day.act(() => day.commands.restoreRunDay(day.id))}
    >
      Restore to plan
    </Button>
  ) : null;

  return (
    <div className="space-y-2">
      <PhotoHeroFrame
        card
        brief
        photo={runPhoto(template?.type, day.dateKey)}
        data-session-photo="run"
      >
        <HeroMeta items={facts} sport="run" />
        <HeroName title={title} repeats={runHeroRepeats(template)} />
        {locked && (
          <p className="mt-2 text-sm font-medium text-foreground/80">
            Your race plan is part of Pro. Race day and the runs you record stay
            free.
          </p>
        )}
        {action && <div className="pointer-events-auto mt-4">{action}</div>}
      </PhotoHeroFrame>
      {locked && !underWay && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            className="max-w-full flex-auto"
            leftIcon={<Lock className="size-4" />}
            onClick={() => {
              trackPaywall("paywall_cta_clicked", { source: "race_plan" });
              go(RACE_PLAN_UPGRADE_PATH);
            }}
          >
            {proLabel}
          </Button>
          <Button
            variant="secondary"
            className="max-w-full flex-auto"
            onClick={() => go("/settings/run-plan")}
          >
            Change to a free plan
          </Button>
        </div>
      )}
    </div>
  );
}

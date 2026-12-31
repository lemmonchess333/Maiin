import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { UserProfile } from "@/lib/auth";
import type { ProgramState } from "@/features/program/programTypes";
import { useStreaks } from "@/features/streaks/useStreaks";
import { streakMayNeedToday } from "@/features/streaks/streakNote";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import { useSavedRuns } from "@/hooks/useSavedRuns";
import { reviewViewedKey, useReviewEligibility } from "@/hooks/useWeeklyReview";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { homeMoment, type HomeMoment } from "@/lib/homeMoment";
import { lastRewardKey, parseReward } from "@/lib/lastReward";
import { readString, subscribeLocalStore } from "@/lib/localStore";
import { recapSeen } from "@/lib/recapSeen";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import type { SavedRun } from "@/lib/savedRuns";
import { workoutTonnageKg, type Workout } from "@/lib/savedWorkouts";
import { startDayKey } from "@/lib/startDay";
import { recapsOffered } from "@/lib/trainingRecap";
import { trainingWeek } from "@/lib/trainingWeek";
import { reviewCovers } from "@/lib/reviewCovers";
import { weekName } from "@/lib/weekName";

/** How long the week card waits for what may head it. Past this it is drawn
 *  without: a slow read must not keep the week off Home. */
const HOLD_MS = 1500;

/** Last week, when its review waits to be opened this Monday. */
function useReviewWaiting({
  todayKey,
  uid,
  profile,
  programState,
  workouts,
  workoutsLoading,
  workoutsFailed,
}: {
  todayKey: string;
  uid: string | null;
  profile: UserProfile | null;
  programState: ProgramState | null;
  workouts: readonly Workout[];
  workoutsLoading: boolean;
  workoutsFailed: boolean;
}) {
  const { eligibility, weekKey } = useReviewEligibility();
  const { dismissed } = useDismissOnce(reviewViewedKey(weekKey));
  const today = parseLocalDate(todayKey);
  const startKey = startDayKey(profile?.createdAt);
  /* A month's or a year's recap offered the same day is the bigger look
     back, so the week keeps to its link at the card's foot (owner, 26
     December 2026). Not for someone who joined within the week before it:
     their month holds little but that week, and it is their first. */
  const recapWaits =
    !!uid &&
    !!startKey &&
    startKey <= localDateString(addLocalDays(parseLocalDate(weekKey), -7)) &&
    recapsOffered(today, startKey).some((recap) => !recapSeen(uid, recap.key));
  const wanted =
    !!uid &&
    today.getDay() === 1 &&
    !dismissed &&
    !recapWaits &&
    eligibility !== "none";
  const until = localDateString(addLocalDays(parseLocalDate(weekKey), 6));
  const { runs, answered, failed } = useSavedRuns(
    wanted ? { since: weekKey, until } : null
  );
  /* A saved session is itself enough to qualify for a review. The separate
     eligibility probe also reads meals, which can arrive after Home has
     settled. Wait for it only when the plan alone might be claiming a run
     marked done by hand. The figures still need both session lists. */
  const needsProbe =
    eligibility === "unknown" &&
    !workouts.some((w) => w.date >= weekKey && w.date <= until) &&
    !runs.some(isVolumeEligible);
  const waiting =
    wanted && (needsProbe || workoutsLoading || !(answered || failed));
  const unread = waiting || workoutsFailed || failed;
  const review = useMemo(() => {
    /* Half a week is not said as the week: a list that did not load leaves
       it to the link. */
    if (!wanted || unread) return null;
    /* The week as the review itself counts it. */
    const week = trainingWeek({
      weekKey,
      profile,
      programState,
      workouts,
      runs,
    });
    // A week with no session has no figures to say here; its review keeps
    // to the link.
    if (week.lifts.done + week.runs.done === 0) return null;
    const lifts = workouts.filter((w) => w.date >= weekKey && w.date <= until);
    return {
      covers: reviewCovers(
        lifts,
        runs.filter((r) => r.day >= weekKey && r.day <= until)
      ),
      week: weekName(weekKey, startKey, programState),
      weekKey,
      lifts: week.lifts.done,
      runs: week.runs.done,
      meters: week.runs.km * 1000,
      tonnageKg: lifts.reduce((sum, w) => sum + workoutTonnageKg(w), 0),
    };
  }, [
    wanted,
    unread,
    weekKey,
    until,
    startKey,
    profile,
    programState,
    workouts,
    runs,
  ]);
  /* Pull to refresh asks for the same rows again, and the row stays as it
     was until they answer. */
  const about = `${uid}:${weekKey}`;
  const [told, setTold] = useState({ about, review });
  if (!waiting && (told.about !== about || told.review !== review))
    setTold({ about, review });
  return {
    review: wanted && waiting && told.about === about ? told.review : review,
    waiting,
  };
}

/**
 * What heads Home's week card today, if anything (`homeMoment`), and
 * whether the card should wait for the answer.
 *
 * The card is drawn once, with its row or without it: a row that arrived
 * after the card pushed the week and the food under it down the page. So
 * on the days one is likely, a Monday whose review has not been opened and
 * the mornings after a missed day, a first or a best, `waiting` holds the
 * card's place for a moment, and a row not known by then is left out for
 * that visit. A row that stops being true, because today was logged, goes
 * at once or gives its place to the next one that holds.
 */
export function useHomeMoment({
  ready,
  todayKey,
  uid,
  profile,
  programState,
  workouts,
  workoutsLoading,
  workoutsFailed,
  runs,
  runsLoading,
}: {
  /** The week card has what it needs to be drawn. */
  ready: boolean;
  /** Local "yyyy-MM-dd". */
  todayKey: string;
  uid: string | null;
  profile: UserProfile | null;
  programState: ProgramState | null;
  workouts: readonly Workout[];
  workoutsLoading: boolean;
  workoutsFailed: boolean;
  /** The saved runs since the day before this week. */
  runs: readonly Pick<
    SavedRun,
    "id" | "day" | "distance" | "duration" | "isInvalid" | "savedAnyway"
  >[];
  runsLoading: boolean;
}): { moment: HomeMoment | null; waiting: boolean } {
  const { pickUp: recovery, loading: streakLoading, loadFailed } = useStreaks();
  const { review, waiting: reviewWaiting } = useReviewWaiting({
    todayKey,
    uid,
    profile,
    programState,
    workouts,
    workoutsLoading,
    workoutsFailed,
  });
  const note = useSyncExternalStore(
    subscribeLocalStore,
    () => (uid ? readString(lastRewardKey(uid)) : null),
    () => null
  );
  const reward = useMemo(() => parseReward(note), [note]);
  // Home receives all saved runs. A run saved anyway does not keep a streak.
  const countedRuns = useMemo(() => runs.filter(isVolumeEligible), [runs]);
  const trainedOn = (day: string) =>
    workouts.some((w) => w.date === day) ||
    countedRuns.some((run) => run.day === day);
  const trainedToday = trainedOn(todayKey);
  // The streak read can trail a saved session. Yesterday's counted activity
  // already kept it, even if the streak snapshot still shows a gap.
  const pickUp =
    recovery &&
    !trainedOn(localDateString(addLocalDays(parseLocalDate(todayKey), -1)))
      ? recovery
      : null;
  const moment = homeMoment({
    todayKey,
    trainedToday,
    pickUp,
    review,
    reward,
    // Rows being asked for again are still the rows.
    workouts: workoutsLoading && !workouts.length ? null : workouts,
    runs: runsLoading && !runs.length ? null : countedRuns,
  });

  const streakWaiting =
    !!uid && streakLoading && !loadFailed && streakMayNeedToday(uid, todayKey);
  /* Check both days before claiming either a first or a missed session. */
  const sessionsWaiting =
    (moment?.kind === "reward" || moment?.kind === "streak") &&
    (workoutsLoading || runsLoading);
  const unknown =
    !trainedToday &&
    (streakWaiting || (reviewWaiting && !pickUp) || sessionsWaiting);
  /* Whether the card was drawn with a row, for one account's day. */
  const about = `${uid}:${todayKey}`;
  const [drawn, setDrawn] = useState({ about: "", row: false });
  const [gaveUp, setGaveUp] = useState("");
  const decided = drawn.about === about;
  if (ready && !decided && (!unknown || gaveUp === about))
    setDrawn({ about, row: !unknown && moment !== null });
  const holding = ready && !decided && unknown;
  useEffect(() => {
    if (!holding) return;
    const timer = window.setTimeout(() => setGaveUp(about), HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [holding, about]);

  /* A late answer can lead the card on a new visit, before it paints.
     Layout's Activity reconnects effects when Home becomes visible. A
     backgrounded phone can return without a tab change. Neither a focus
     event nor a late read alone should move the card under a thumb. */
  const onReturn = useEffectEvent(() => {
    if (ready && gaveUp === about && !drawn.row && !unknown && moment)
      setDrawn({ about, row: true });
  });
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Activity reconnects here. Draw the late row once before paint so the Start button never moves under a finger.
    onReturn();
    let hidden = document.visibilityState === "hidden";
    const visibility = () => {
      if (hidden && document.visibilityState === "visible") onReturn();
      hidden = document.visibilityState === "hidden";
    };
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, []);

  return {
    moment: decided && drawn.row ? moment : null,
    waiting: ready && !decided,
  };
}

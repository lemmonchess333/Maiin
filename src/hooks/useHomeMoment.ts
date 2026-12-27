import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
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
import { workoutTonnageKg, type Workout } from "@/lib/savedWorkouts";
import { startDayKey } from "@/lib/startDay";
import { recapsOffered } from "@/lib/trainingRecap";
import { trainingWeek } from "@/lib/trainingWeek";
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
  const waiting =
    wanted &&
    (eligibility === "unknown" || workoutsLoading || !(answered || failed));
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
    return {
      week: weekName(weekKey, startKey, programState),
      weekKey,
      lifts: week.lifts.done,
      runs: week.runs.done,
      meters: week.runs.km * 1000,
      tonnageKg: workouts
        .filter((w) => w.date >= weekKey && w.date <= until)
        .reduce((sum, w) => sum + workoutTonnageKg(w), 0),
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
 * card's place for a moment, and a row not known by then is left out until
 * tomorrow. A row
 * that stops being true, because today was logged, goes at once, or gives
 * its place to the next one that holds.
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
  runs: readonly { id: string; day: string }[];
  runsLoading: boolean;
}): { moment: HomeMoment | null; waiting: boolean } {
  const { pickUp, loading: streakLoading, loadFailed } = useStreaks();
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
  const trainedToday =
    workouts.some((w) => w.date === todayKey) ||
    runs.some((run) => run.day === todayKey);
  const moment = homeMoment({
    todayKey,
    trainedToday,
    pickUp,
    review,
    reward,
    // Rows being asked for again are still the rows.
    workouts: workoutsLoading && !workouts.length ? null : workouts,
    runIds: runsLoading && !runs.length ? null : runs.map((run) => run.id),
  });

  const streakWaiting =
    !!uid && streakLoading && !loadFailed && streakMayNeedToday(uid, todayKey);
  /* A first or a best is about yesterday only until today has a session,
     which the lists say. */
  const sessionsWaiting =
    moment?.kind === "reward" && (workoutsLoading || runsLoading);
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

  return {
    moment: decided && drawn.row ? moment : null,
    waiting: ready && !decided,
  };
}

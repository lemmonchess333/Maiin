/**
 * A lift session's muscles, for its "Muscles worked" card on the finish
 * screen and the saved workout (Hist7 calls 1 and 2).
 *
 * The card used to light one coarse group per exercise from its movement
 * ("Quads & Glutes", "Hamstrings & Glutes"), so a Romanian deadlift lit
 * all of the legs and the card counted a different way from Sets per
 * muscle on Progress. It now reads the plan's own muscle model: the
 * judgement muscles `volumeModel.ts` counts, each session's sets split
 * into the main work (the exercise's primary) and helping (a secondary,
 * counted 1:1, ADR-0010). A session is read as Progress reads it
 * (`performedVolumeDay`), so the two never disagree about a lift.
 *
 * Then the week: each muscle the session worked, its sets this week so far
 * against that muscle's range. While the week is going nothing is called
 * short of it (`weekVerdict`).
 */
import {
  JUDGEMENT_MUSCLE_ORDER,
  judgementLandmark,
  weeklySplitByJudgementMuscle,
  weeklyVolumeByJudgementMuscle,
  type JudgementMuscle,
  type VolumeLandmark,
} from "@/features/program/volumeModel";
import { volumeTargetsFor } from "@/features/program/volumeTargets";
import type { ProgramState } from "@/features/program/programTypes";
import type { UserProfile } from "./auth";
import { localWeekKey, parseLocalDate } from "./dateHelpers";
import { weekBounds } from "./weeklyReviewViewModel";
import { performedVolumeDay, type VolumeExercise } from "./performedVolume";
import { weekVerdict, type WeekVerdict } from "./muscleReadings";

/** One exercise of the session as it was done. */
export type SessionMuscleExerciseInput = VolumeExercise;

export interface SessionMuscleRow {
  muscle: JudgementMuscle;
  /** Sets this session as the main work. */
  main: number;
  /** Sets this session that helped. */
  helping: number;
}

export interface SessionMuscleMapModel {
  /** Each muscle the session worked: main work first, most sets first. */
  rows: readonly SessionMuscleRow[];
}

const ORDER = new Map(JUDGEMENT_MUSCLE_ORDER.map((m, i) => [m, i]));

/**
 * The session's muscles, main and helping. Warm-ups and sets with no reps
 * do not count; an exercise the model does not recognise is left out, so
 * a session of only those has no rows and the card is not drawn.
 */
export function buildSessionMuscleMap(
  exercises: readonly SessionMuscleExerciseInput[]
): SessionMuscleMapModel {
  const rows = weeklySplitByJudgementMuscle([performedVolumeDay({ exercises })])
    .map(({ muscle, main, helping }) => ({ muscle, main, helping }))
    .sort(
      (a, b) =>
        b.main - a.main ||
        b.main + b.helping - (a.main + a.helping) ||
        (ORDER.get(a.muscle) ?? 0) - (ORDER.get(b.muscle) ?? 0)
    );
  return { rows };
}

/** The other saved sessions of the week, as the tally reads them. */
export interface WeekSession {
  id?: string;
  exercises?: readonly VolumeExercise[];
}

export interface SessionWeekRow extends SessionMuscleRow {
  /** The muscle's sets this week so far, this session's included. */
  weekSets: number;
  landmark: VolumeLandmark;
  verdict: WeekVerdict;
}

/**
 * Each of the session's muscles in its week: the week's other saved
 * sessions (this one left out by id, so a saved session is never counted
 * twice) plus this session, against the muscle's range.
 */
export function sessionMusclesInWeek({
  model,
  week,
  sessionId,
  targets,
  weekEnded,
}: {
  model: SessionMuscleMapModel;
  week: readonly WeekSession[];
  /** This session's saved id, when it has one. */
  sessionId?: string | null;
  /** Each muscle's range (`volumeTargetsFor`), as Progress judges it. */
  targets: ReadonlyMap<JudgementMuscle, VolumeLandmark>;
  /** The week is over: a muscle under its floor is short, not to go. */
  weekEnded: boolean;
}): SessionWeekRow[] {
  const others = week.filter((w) => !sessionId || w.id !== sessionId);
  const tally = new Map(
    weeklyVolumeByJudgementMuscle(others.map(performedVolumeDay)).map((v) => [
      v.muscle,
      v.sets,
    ])
  );
  return model.rows.flatMap((row) => {
    const landmark = targets.get(row.muscle);
    if (!landmark) return [];
    const weekSets = (tally.get(row.muscle) ?? 0) + row.main + row.helping;
    return [
      {
        ...row,
        weekSets,
        landmark,
        verdict: weekVerdict(weekSets, landmark, { ended: weekEnded }),
      },
    ];
  });
}

type TargetProfile = Parameters<typeof volumeTargetsFor>[0];
type TargetPlan = Pick<
  ProgramState,
  "workouts" | "primaryGoal" | "sessionMinutes"
>;

/**
 * Each muscle's range for the person, as Progress judges it
 * (`volumeTargetsFor`: the band for their goal and level, its floor
 * lowered to what their days and time fit). A profile that says no lift
 * days and has no plan has nothing to fit, so it takes the band itself,
 * `judgementLandmark(goal, muscle, experience)`.
 */
export function sessionMuscleTargets(
  profile: Partial<UserProfile> | null | undefined,
  plan: TargetPlan | null | undefined
): Map<JudgementMuscle, VolumeLandmark> {
  const days = plan?.workouts?.length || profile?.weeklyWorkoutsTarget;
  if (profile && typeof days === "number" && days > 0) {
    return volumeTargetsFor(profile as TargetProfile, plan);
  }
  const goal = plan?.primaryGoal ?? profile?.primaryGoal;
  return new Map(
    JUDGEMENT_MUSCLE_ORDER.map((m) => [
      m,
      judgementLandmark(goal, m, profile?.experience),
    ])
  );
}

/** What the card shows of the week: its rows once read; nothing while it
 *  is read; and "unavailable" when it will not be (unsaved, or unread). */
export type SessionWeekState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "ready"; rows: SessionWeekRow[]; ended: boolean };

/** A read of the session's week (`useLiftWeek`, `useSessionWeek`). */
export type WeekLiftsRead =
  | { status: "loading" }
  | { status: "failed" }
  | {
      status: "ready";
      lifts: readonly WeekSession[];
      plan: TargetPlan | null;
    };

/**
 * The card's week from a read of it: each muscle the session worked, this
 * week so far against its range. The week has ended once today is past
 * its Sunday; until then nothing is short of its range.
 */
export function sessionWeekState({
  model,
  read,
  profile,
  sessionDay,
  sessionId,
  today,
}: {
  model: SessionMuscleMapModel;
  read: WeekLiftsRead;
  profile: Partial<UserProfile> | null | undefined;
  /** The day the session counts for, "yyyy-MM-dd". */
  sessionDay: string;
  sessionId?: string | null;
  /** Today's local day key. */
  today: string;
}): SessionWeekState {
  if (read.status === "loading") return { status: "loading" };
  if (read.status === "failed") return { status: "unavailable" };
  const { end } = weekBounds(localWeekKey(parseLocalDate(sessionDay)));
  const ended = today > end;
  return {
    status: "ready",
    ended,
    rows: sessionMusclesInWeek({
      model,
      week: read.lifts,
      sessionId,
      targets: sessionMuscleTargets(profile, read.plan),
      weekEnded: ended,
    }),
  };
}

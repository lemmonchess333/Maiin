import type { ProgramState } from "@/features/program/programTypes";
import { cardSessionMinutes } from "@/features/program/expressSession";
import type { UserProfile } from "@/lib/auth";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import { formArtCutoutUrl, sessionLeadArt } from "@/lib/formArtCutouts";
import { aboutMinutes } from "@/lib/homeHero";
import { liftPhoto, runPhoto } from "@/lib/homePhotos";
import type { LayoutSession, WeekLayout } from "@/lib/layOutWeek";
import { plannedSessionName, templateOfRunDay } from "@/lib/plannedSessionName";
import { plannedRunDose } from "@/lib/runDose";
import { liftsWait } from "@/lib/runPause";
import { runPoseFor, runPoseUrl } from "@/lib/runPoses";
import { longRunPaceSPerKm } from "@/lib/sizingPace";
import { muscleGroupsOf, plannedRestContext } from "@/lib/todaySession";

/** A session still to do this week, as the review's last page lists it. */
export interface UpNextSession {
  key: string;
  sport: "lift" | "run";
  /** Named as Home and Train name it ("Full Body A", "Long run"). */
  title: string;
  /** "yyyy-MM-dd". */
  day: string;
  /** What it takes: "about 41 min", "15 km · about 100 min"; null when the
   *  plan has none to state. */
  dose: string | null;
  art: string | null;
  /** The photograph Home shows for it. */
  photo: string;
}

const TO_DO: readonly LayoutSession["state"][] = [
  "in-progress",
  "today",
  "planned",
];

/**
 * The next sessions of the week under way, in order, from the week as Home
 * and Train lay it out (`layOutWeek`): a lift done this morning is not next,
 * and a lift whose day passed is on the day it moved to. A session with no
 * day left this week is not listed: there is no day to say. Someone ill has
 * no lift next either: theirs wait with the runs (D2, `liftsWait`).
 */
export function upNext({
  week,
  profile,
  programState,
  count = 2,
}: {
  week: WeekLayout;
  profile: UserProfile | null;
  programState: ProgramState | null;
  count?: number;
}): UpNextSession[] {
  const waits = liftsWait(programState?.runPlan?.pause);
  return week.days
    .flatMap(({ date, sessions }) =>
      sessions
        .filter(
          (session) =>
            session.plan &&
            TO_DO.includes(session.state) &&
            !(waits && session.sport === "lift")
        )
        .map((session) => ({ day: date, session }))
    )
    .slice(0, count)
    .map(({ day, session }): UpNextSession => {
      const title = plannedSessionName(session, profile, programState);
      if (session.sport === "lift") {
        const exercises = session.workout?.exercises ?? [];
        const lead = sessionLeadArt(exercises);
        const minutes = cardSessionMinutes(
          exercises,
          plannedRestContext(profile, programState)
        );
        return {
          key: `lift:${session.index ?? day}`,
          sport: "lift",
          title,
          day,
          dose: minutes === null ? null : aboutMinutes(minutes),
          art: lead && formArtCutoutUrl(lead.cutout),
          photo: liftPhoto({
            dayType: session.workout?.dayType ?? "",
            title,
            muscleGroups: muscleGroupsOf(session.workout),
          }),
        };
      }
      const template = templateOfRunDay(session.runDay);
      return {
        key: `run:${session.runDay?.id ?? day}`,
        sport: "run",
        title,
        day,
        dose:
          (template &&
            plannedRunDose(
              template,
              profile?.runFitness,
              resolveDistanceUnit(profile?.preferredDistanceUnit),
              longRunPaceSPerKm(profile, programState?.runPlan)
            )) ||
          null,
        art: runPoseUrl(runPoseFor(template?.type)),
        photo: runPhoto(template?.type, day),
      };
    });
}

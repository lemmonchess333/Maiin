import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import SessionPhotoCard from "@/components/program/SessionPhotoCard";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { parseLocalDate } from "@/lib/dateHelpers";
import { distanceIn, distanceUnitLabel } from "@/lib/distanceUnits";
import { getExerciseById } from "@/lib/exercises";
import { haptic } from "@/lib/haptic";
import { liftPhoto, restPhoto, runPhoto } from "@/lib/homePhotos";
import type { LayoutDay } from "@/lib/layOutWeek";
import type { SavedRunDoc } from "@/lib/runClaims";
import type { Workout } from "@/lib/savedWorkouts";
import { workoutTitle } from "@/lib/workoutLabels";
import { formatDuration, formatShortWeekdayDayMonth } from "@/utils/formatters";

interface DoneSession {
  sport: "lift" | "run";
  title: string;
  seconds: number;
  photo: string;
  to: string;
}

/**
 * Train's card for a day with nothing of the plan on it.
 *
 * Most are rest days: the date, the next lift, and Home's rest photograph.
 * A day the person trained anyway (a free run, a routine) says what they
 * did and opens it. The week above ticks such a day as done, and the card
 * under the tick used to say "Rest day".
 */
export default function OpenDayCard({
  day,
  workouts,
  runs,
  nextLift,
  onQuickStart,
  runsOff = false,
}: {
  day: LayoutDay;
  /** The saved sessions, to name the one a done day holds. */
  workouts: readonly Workout[];
  runs: readonly SavedRunDoc[];
  /** The lift to do next, while the week has one. */
  nextLift?: { name: string; onOpen: () => void } | null;
  onQuickStart: () => void;
  /** The plan has taken the runs off (D2): a rest day is only that. */
  runsOff?: boolean;
}) {
  const navigate = useNavigate();
  const unit = useDistanceUnit();
  const date = formatShortWeekdayDayMonth(parseLocalDate(day.date));

  const done = day.sessions.flatMap((session): DoneSession[] => {
    if (session.plan || session.state !== "done") return [];
    if (session.sport === "run") {
      const run = runs.find((r) => r.id === session.savedRunId);
      if (!run) return [];
      const distance = distanceIn(run.distance ?? 0, unit)
        .toFixed(1)
        .replace(/\.0$/, "");
      return [
        {
          sport: "run",
          // A treadmill run can be saved with no distance.
          title:
            distance === "0"
              ? "Run"
              : `${distance} ${distanceUnitLabel(unit)} run`,
          seconds: run.duration ?? 0,
          photo: runPhoto(null, day.date),
          to: `/run/${run.id}`,
        },
      ];
    }
    const workout = workouts.find((w) => w.id === session.savedId);
    if (!workout) return [];
    const title = workoutTitle(workout);
    return [
      {
        sport: "lift",
        title,
        seconds: workout.durationMinutes * 60,
        photo: liftPhoto({
          dayType: title.split(" ")[0].toLowerCase(),
          title,
          muscleGroups: workout.exercises
            .map((ex) => getExerciseById(ex.exerciseId)?.category)
            .find(Boolean),
        }),
        to: `/workout/${workout.id}`,
      },
    ];
  });

  const [first, ...rest] = done;
  if (first)
    return (
      <SessionPhotoCard
        label={`Done: ${first.title}`}
        sport={first.sport}
        photo={first.photo}
        facts={[
          "Done",
          ...(first.seconds >= 60 ? [formatDuration(first.seconds)] : []),
        ]}
        title={first.title}
        description={
          rest.length > 0
            ? `Also done: ${rest.map((session) => session.title).join(", ")}`
            : undefined
        }
        action={
          <Button
            variant="secondary"
            fullWidth
            className="text-base"
            onClick={() => {
              haptic("light");
              navigate(first.to);
            }}
          >
            {first.sport === "run" ? "View this run" : "View this workout"}
          </Button>
        }
      />
    );

  const race = day.rest === "race";
  const title = race ? "Rest before your race" : "Rest day";
  return (
    <SessionPhotoCard
      label={`${date}: ${title}`}
      sport="rest"
      photo={restPhoto(day.date)}
      facts={[date]}
      title={title}
      description={
        race
          ? "Legs off today so you arrive fresh on the start line."
          : "Recovery is part of the plan."
      }
      action={
        <div className="flex flex-wrap gap-2">
          {nextLift && (
            <Button
              variant="secondary"
              onClick={() => {
                haptic("light");
                nextLift.onOpen();
              }}
            >
              Next lift ({nextLift.name})
            </Button>
          )}
          {!runsOff && (
            <Button
              variant="ghost"
              onClick={() => {
                haptic("light");
                onQuickStart();
              }}
            >
              Quick start
            </Button>
          )}
        </div>
      }
    />
  );
}

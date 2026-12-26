import { format } from "date-fns";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { parseLocalDate } from "@/lib/dateHelpers";
import type { RacePaceWork } from "@/lib/racePace";
import type { EasyRunAdvice } from "@/lib/runPaces";
import { runSessionAbout } from "@/lib/runSessionAbout";
import { adjacentDemandingRuns } from "@/lib/runSpacing";
import type { RunTemplate } from "@/lib/workoutTemplates";
import RunAbout from "./RunAbout";
import RunPurpose from "./RunPurpose";

export default function RunPlanPurpose({
  purpose,
  template,
  racePace,
  easyAdvice,
  run,
  runDays,
}: {
  purpose?: string | null;
  /** The session the day holds, override included: its own three lines. */
  template?: RunTemplate | null;
  /** A long run's race-pace finish (`racePaceWorkFor`). */
  racePace?: RacePaceWork | null;
  /** What easy running asks of this runner (`easyRunAdvice`). */
  easyAdvice?: EasyRunAdvice;
  run: ScheduledRunDay | null | undefined;
  runDays: readonly ScheduledRunDay[];
}) {
  const neighbours = run ? adjacentDemandingRuns(run, runDays) : [];
  const timeLimit = !run?.userOverride ? run?.timeLimit : undefined;
  const trainingBasis = !run?.userOverride ? run?.trainingBasis : undefined;
  const about = template
    ? runSessionAbout(template, {
        racePace,
        timedForNow: trainingBasis?.reason === "timed",
        easyAdvice,
      })
    : null;
  if (!about && !purpose && !neighbours.length && !timeLimit && !trainingBasis)
    return null;
  const days = [
    ...new Set(
      neighbours.map((day) => format(parseLocalDate(day.date!), "EEEE"))
    ),
  ].join(" and ");
  return (
    <RunPurpose>
      <RunAbout about={about} why={purpose} />
      {/* A long run by time gives its reason above (`returnRunWhy`). */}
      {trainingBasis && trainingBasis.reason !== "timed" && (
        <p className="text-sm text-muted-foreground leading-relaxed mt-2">
          {trainingBasis.reason === "experience"
            ? "Easy running while your running builds towards the plan."
            : trainingBasis.reason === "review"
              ? "Easy running is in place until you review your current training."
              : trainingBasis.reason === "runs"
                ? "Shorter for now: the long run builds a step after each week you run."
                : "Shorter for now: the plan builds a step a week from the running you gave."}{" "}
          You can review this in your run plan settings.
        </p>
      )}
      {timeLimit && (
        <p className="text-sm text-muted-foreground leading-relaxed mt-2">
          This shorter session fits your saved time of about{" "}
          <span className="font-mono tabular-nums">{timeLimit.minutes}</span>{" "}
          minutes. You can adjust this in your run plan settings.
        </p>
      )}
      {neighbours.length > 0 && (
        <p className="text-sm text-muted-foreground leading-relaxed mt-2">
          Another demanding run is planned for {days}. You can move this run or
          choose an easier session to leave more space between them.
        </p>
      )}
    </RunPurpose>
  );
}

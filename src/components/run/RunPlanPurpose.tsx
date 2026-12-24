import { format } from "date-fns";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { parseLocalDate } from "@/lib/dateHelpers";
import type { RacePaceWork } from "@/lib/racePace";
import type { EasyRunAdvice } from "@/lib/runPaces";
import { runSessionAbout } from "@/lib/runSessionAbout";
import { adjacentDemandingRuns } from "@/lib/runSpacing";
import { RUN_TEMPLATES, type RunTemplate } from "@/lib/workoutTemplates";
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
  // A long run by time, and one that starts from the last long run, give
  // their reason above (`returnRunWhy`).
  const fittedTo =
    trainingBasis &&
    trainingBasis.reason !== "timed" &&
    trainingBasis.reason !== "build"
      ? trainingBasis.reason
      : null;
  // B7: the trial this easy run stands in for, by name: "5K time trial".
  const offeredTrial = RUN_TEMPLATES.find(
    (t) => t.id === trainingBasis?.originalTemplateId
  )?.name;
  const about = template
    ? runSessionAbout(template, {
        racePace,
        timedForNow: trainingBasis?.reason === "timed",
        easyAdvice,
      })
    : null;
  if (!about && !purpose && !neighbours.length && !timeLimit && !fittedTo)
    return null;
  const days = [
    ...new Set(
      neighbours.map((day) => format(parseLocalDate(day.date!), "EEEE"))
    ),
  ].join(" and ");
  return (
    <RunPurpose>
      <RunAbout about={about} why={purpose} />
      {fittedTo && (
        <p className="text-sm text-muted-foreground leading-relaxed mt-2">
          {fittedTo === "trialOffer"
            ? `A ${offeredTrial ?? "time trial"}, or this easy run: you choose on the day. The trial shows what pace you’re in now. To run it, pick it under Template on this day.`
            : fittedTo === "trial"
              ? "Easy for now. If you feel ready, this can be a 3K time trial, which can set your paces: choose it under Template on this day."
              : fittedTo === "experience"
                ? "Easy running while your running builds towards the plan."
                : fittedTo === "review"
                  ? "Easy running is in place until you review your current training."
                  : fittedTo === "runs"
                    ? "Shorter for now: the long run builds a step after each week you run."
                    : "Shorter for now: the plan builds a step a week from the running you gave."}
          {fittedTo !== "trial" &&
            fittedTo !== "trialOffer" &&
            " You can review this in your run plan settings."}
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

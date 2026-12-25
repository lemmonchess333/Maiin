import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import type { LongRunOffer } from "@/features/program/carriedRun";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { runCalled } from "@/lib/crowdedWeek";
import { parseLocalDate } from "@/lib/dateHelpers";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { haptic } from "@/lib/haptic";
import { runTemplateName } from "@/lib/runLabels";
import { isLongScheduledRun } from "@/lib/runSpacing";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { formatWeekday } from "@/utils/formatters";

function named(run: ScheduledRunDay, unit: DistanceUnit): string {
  const template = RUN_TEMPLATES.find(
    (t) => t.id === (run.userOverride || run.templateId)
  );
  return template ? runTemplateName(template.name, unit) : "The long run";
}

/**
 * Sunday's long run, on the Monday after (D4): the offer to do it today, or
 * on Sunday, once it is on tomorrow, the way back. One notice for Home,
 * Train and Monday's own page, so the three say the same.
 */
export default function LongRunNotice({
  offer,
  moved,
  unit,
  onCarry,
  onUndo,
}: {
  /** What today offers (`longRunOffer`). Only Monday's offer is a notice:
   *  on Sunday the run has its card, and its move picker has "Tomorrow". */
  offer: LongRunOffer | null;
  /** Sunday's run already on tomorrow (`movedToTomorrow`). */
  moved: ScheduledRunDay | null;
  unit: DistanceUnit;
  onCarry: (runDayId: string) => Promise<unknown>;
  onUndo: (runDayId: string) => Promise<unknown>;
}) {
  const [pending, setPending] = useState(false);
  const act = (command: () => Promise<unknown>) => {
    haptic();
    setPending(true);
    void command().finally(() => setPending(false));
  };

  if (moved?.id) {
    const id = moved.id;
    return (
      <Banner
        variant="info"
        title="Your long run is tomorrow"
        description={`${named(moved, unit)} takes the place of anything planned for Monday, and the rest of next week is lighter for it.`}
        action={
          <Button
            variant="sport-tinted"
            disabled={pending}
            onClick={() => act(() => onUndo(id))}
          >
            Move it back to today
          </Button>
        }
      />
    );
  }
  if (offer?.when !== "today" || !offer.run.id) return null;
  const { run, comesOut, lighter, alreadyRun } = offer;
  const lighterWeek = lighter.map(({ run: was }) => {
    const day = formatWeekday(parseLocalDate(was.date!));
    return isLongScheduledRun(was)
      ? `Next ${day}’s long run is shorter.`
      : `${day}’s ${runCalled(was)} becomes an easy run.`;
  });
  const description = [
    `${named(run, unit)} is still to do.`,
    comesOut ? `Monday’s ${runCalled(comesOut)} comes out.` : null,
    ...lighterWeek,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Banner
      variant="info"
      title={
        alreadyRun ? "Was today’s run your long run?" : "Sunday’s long run"
      }
      description={
        alreadyRun
          ? [
              "It was long enough for Sunday’s.",
              comesOut ? `Monday’s ${runCalled(comesOut)} comes out.` : null,
              ...lighterWeek,
            ]
              .filter(Boolean)
              .join(" ")
          : description
      }
      action={
        <Button
          variant="sport-tinted"
          disabled={pending}
          onClick={() => act(() => onCarry(run.id!))}
        >
          {alreadyRun
            ? "Count it as the long run"
            : "Do Sunday’s long run today"}
        </Button>
      }
    />
  );
}

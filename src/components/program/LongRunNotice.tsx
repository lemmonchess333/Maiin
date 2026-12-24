import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import type { LongRunOffer } from "@/features/program/carriedRun";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { runCalled } from "@/lib/crowdedWeek";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { haptic } from "@/lib/haptic";
import { runTemplateName } from "@/lib/runLabels";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";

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
        description={`${named(moved, unit)} takes the place of anything planned for Monday.`}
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
  const { run, comesOut, hardNext, alreadyRun } = offer;
  const description = [
    `${named(run, unit)} is still to do.`,
    comesOut ? `Monday’s ${runCalled(comesOut)} comes out.` : null,
    hardNext && !alreadyRun
      ? `Tomorrow’s ${runCalled(hardNext)} comes straight after it.`
      : null,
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

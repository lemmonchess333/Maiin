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
  liftLine,
  unit,
  onCarry,
  onUndo,
}: {
  /** What today offers (`longRunOffer`). Only Monday's offer is a notice:
   *  on Sunday the run has its card, and its move picker has "Tomorrow". */
  offer: LongRunOffer | null;
  /** Sunday's run already on tomorrow (`movedToTomorrow`). */
  moved: ScheduledRunDay | null;
  /** What Monday's lift does (`liftBesideCarriedLine`), when it is one that
   *  works the legs. */
  liftLine: string | null;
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
        description={[
          `${named(moved, unit)} takes the place of any run planned for Monday, and next week’s other runs are lighter for it.`,
          liftLine,
        ]
          .filter(Boolean)
          .join(" ")}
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
    alreadyRun
      ? "It was long enough for Sunday’s."
      : `${named(run, unit)} is still to do.`,
    comesOut ? `Monday’s ${runCalled(comesOut)} comes out.` : null,
    ...lighterWeek,
    liftLine,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Banner
      variant="info"
      title={
        alreadyRun ? "Was today’s run your long run?" : "Sunday’s long run"
      }
      description={description}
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

/**
 * Race day, for a race the person said they will run easy (D3,
 * `easyRace.ts`): in the place of the race-day plan (`RaceDayPlanCard`), so
 * no goal time, tiers or splits ask for more than they chose. Shown from the
 * day it is chosen, whatever the race, with the way back to racing it.
 */
import { Timer } from "lucide-react";
import { Button } from "@/components/ui/Button";
import SectionLabel from "@/components/ui/SectionLabel";

export default function EasyRaceCard({
  onRaceIt,
}: {
  /** Take the choice back. */
  onRaceIt: () => void;
}) {
  return (
    <section
      aria-label="Race-day plan"
      className="space-y-2 rounded-2xl bg-card p-4 surface-flat"
    >
      <SectionLabel
        as="span"
        className="inline-flex items-center gap-1.5 font-bold text-running-strong"
      >
        <Timer className="size-3.5" aria-hidden="true" />
        Race-day plan
      </SectionLabel>
      <p className="text-base font-semibold text-foreground">Run it easy</p>
      <p className="text-sm text-muted-foreground">
        No goal time and no splits. You should be able to talk the whole way,
        and walk breaks are part of it.
      </p>
      <Button variant="ghost" className="-ml-[16px]" onClick={onRaceIt}>
        Race it instead
      </Button>
    </section>
  );
}

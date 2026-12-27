import { RaceIcon } from "@/components/icons/TroposIcons";
import { Link } from "react-router-dom";

import { spaceDef } from "./spaceDefs";
import { resolveRaceEvent, useRaceEventOverrides } from "./raceEventOverrides";
import { localDateString, wholeWeeksBetween } from "@/lib/dateHelpers";
import { haptic } from "@/lib/haptic";
import { PRESS_BUTTON } from "@/components/ui/buttonClasses";
import { cn } from "@/lib/utils";

/**
 * SOC-P2f — the "Training for {race}" identity chip (Runna's race-anchor
 * pattern: the race you're training for IS your social identity).
 *
 * Renders from a public-profile `trainingForSpaceId` value. Display is
 * the safety net for the self-declared field: the chip only renders
 * when the id resolves to a KNOWN race-kind space whose (override-
 * resolved) event date hasn't passed — a stale value after race day, or
 * a non-race id that slipped through, degrades to NOTHING rather than a
 * lie. Coral = running identity; links into the race space.
 */
export default function TrainingForChip({ spaceId }: { spaceId: string }) {
  const overrides = useRaceEventOverrides();
  const def = spaceDef(spaceId);
  if (!def || def.kind !== "race") return null;
  const event = resolveRaceEvent(def, overrides);
  const today = localDateString();
  if (!event || event.dateKey < today) return null;

  const weeksOut = wholeWeeksBetween(today, event.dateKey);

  /* The words and the weeks are one run of text, so the chip wraps as a
     line of text does: "23 weeks" stays on the line with the race's name or
     moves under it whole, and the dot stays with the name. As flex items of their own, the name wrapped
     inside its box and the weeks stood beside it as a narrow column. The
     corner is rounded-2xl, not full: still a pill on one line, where it is
     more than half the height, and no stadium ends cutting into a second
     line. */
  return (
    <Link
      to={`/space/${def.id}`}
      onClick={() => haptic("light")}
      className={cn(
        "relative inline-flex max-w-full items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-2xl bg-running/10 text-running-strong text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary before:content-[''] before:absolute before:inset-x-0 before:-inset-y-1.5",
        PRESS_BUTTON
      )}
    >
      <RaceIcon className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 break-words">
        Training for {def.name}
        {"\u00A0· "}
        <span className="whitespace-nowrap font-medium">
          {weeksOut === 0
            ? "race week"
            : `${weeksOut} ${weeksOut === 1 ? "week" : "weeks"}`}
        </span>
      </span>
    </Link>
  );
}

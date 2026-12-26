import type { ReactNode } from "react";
import MuscleFigures from "@/components/muscles/MuscleFigures";
import MuscleMapLegend from "@/components/muscles/MuscleMapLegend";
import SlideFoot from "@/components/review/SlideFoot";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { ANATOMY_TIERS } from "@/lib/anatomyPaths";
import { regionStates, sessionLooks } from "@/lib/muscleMapRegions";
import { MUSCLE_GROUPS, mostWorkedLine, workedWords } from "@/lib/reviewWeek";
import type { SessionMuscleRow } from "@/lib/sessionMuscleMap";

/**
 * The weekly review's muscles page (owner, 26 December 2026): how many
 * muscle groups the week's lifts worked, which did the most, and the two
 * figures with them lit as an exercise's drawing lights them, dark for main
 * work and light for helping. What was done, never what was missed: the
 * week against its range is Progress's (§14n rule 47).
 */
export default function ReviewMuscles({
  rows,
  foot,
}: {
  rows: readonly SessionMuscleRow[];
  foot: ReactNode;
}) {
  const most = mostWorkedLine(rows);
  const all = rows.length === MUSCLE_GROUPS;
  const looks = sessionLooks(rows);
  const shown = new Set([...looks.values()].map((look) => look.tier));
  return (
    <div className="flex flex-1 flex-col">
      <h2 className="text-h1 font-extrabold text-foreground text-balance">
        You worked{" "}
        <span className="whitespace-nowrap font-figure text-lifting-strong">
          {all ? `all ${MUSCLE_GROUPS}` : `${rows.length} of ${MUSCLE_GROUPS}`}
        </span>{" "}
        muscle groups
      </h2>
      {most && (
        <p className="mt-2 text-base text-muted-foreground text-balance">
          <InlineNumerals>{most}</InlineNumerals>
        </p>
      )}
      <div className="flex flex-1 flex-col items-center justify-center gap-5 py-6 @container">
        <MuscleFigures
          regions={regionStates(looks)}
          label={workedWords(rows)}
          size="page"
          testIdPrefix="review-muscles"
        />
        <MuscleMapLegend
          items={[
            ...(shown.has("mid")
              ? [
                  {
                    label: "Main work",
                    style: { backgroundColor: ANATOMY_TIERS.mid },
                  },
                ]
              : []),
            ...(shown.has("low")
              ? [
                  {
                    label: "Helping",
                    style: { backgroundColor: ANATOMY_TIERS.low },
                  },
                ]
              : []),
          ]}
        />
      </div>
      <SlideFoot>{foot}</SlideFoot>
    </div>
  );
}

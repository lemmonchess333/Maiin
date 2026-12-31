import type { ReactNode } from "react";
import { RestIcon } from "@/components/icons/TroposIcons";
import rigatoniUrl from "@/assets/pro-demo/rigatoni.webp";
import { useMacroPalette } from "@/hooks/useMacroPalette";
import type { ProExamples } from "@/lib/proExamples";
import { cn } from "@/lib/utils";
import GhostRoute from "./GhostRoute";
import HistoryLine from "./HistoryLine";
import TargetSteps from "./TargetSteps";
import { SAMPLE_LIFT, SAMPLE_MACROS, SAMPLE_RACE_WEEKS } from "./proSamples";
import type { ProJob } from "./proIncludesCopy";

/**
 * The small picture beside a job on the offer: the plate the scanner reads,
 * and for the rest a drawing of the thing itself, from the person's own
 * numbers where there are some. It carries no figure, so the shape shown
 * when there are none claims nothing; the line beside it does the saying,
 * and the picture is hidden from a screen reader.
 *
 * Sized in px: a picture has nothing to gain from large text, and the words
 * beside it need the room.
 */
export default function ProJobPicture({
  job,
  examples,
}: {
  job: ProJob;
  examples: ProExamples;
}) {
  // While the person's own is read the box stands empty: a sample drawn
  // first changed into theirs a moment later.
  const loading = examples.reading.has(job);
  return (
    <span
      aria-hidden="true"
      data-pro-picture={job}
      className={cn(
        "relative flex size-[60px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted",
        loading && "ds-skeleton"
      )}
    >
      {loading ? null : <Drawing job={job} examples={examples} />}
    </span>
  );
}

function Drawing({ job, examples }: { job: ProJob; examples: ProExamples }) {
  switch (job) {
    case "ai_meals":
      return (
        <img
          src={rigatoniUrl}
          alt=""
          decoding="async"
          draggable={false}
          className="absolute inset-0 size-full object-cover"
        />
      );
    case "adaptive_target":
      return (
        <TargetSteps
          steps={
            (examples.target?.personal ?? 0) > (examples.target?.now ?? 1)
              ? [1, 2, 3, 4]
              : [4, 3, 2, 1]
          }
          className="h-[34px] w-[44px]"
        />
      );
    case "race_plan":
      return <RaceWeeks {...(examples.race ?? SAMPLE_RACE_WEEKS)} />;
    case "training_macros":
      return <MacroBars macros={examples.macros ?? SAMPLE_MACROS} />;
    case "race_times":
      return <RaceTimes />;
    case "live_ghost":
      return <GhostRoute square className="mx-[8px]" />;
    case "long_charts":
      return (
        <HistoryLine
          points={(examples.lift ?? SAMPLE_LIFT).points}
          freeFrom={(examples.lift ?? SAMPLE_LIFT).freeFrom}
          width={48}
          height={36}
          className="mx-[6px]"
        />
      );
    case "readiness":
      return <Nights />;
  }
}

/** Seven nights, the last one in colour. */
function Nights() {
  return (
    <>
      <RestIcon className="absolute right-[8px] top-[8px] size-[14px] text-muted-foreground" />
      <Columns>
        {[20, 24, 17, 22, 13, 19, 26].map((height, i) => (
          <span
            key={height}
            className={cn(
              "w-[4px] rounded-full",
              i === 6 ? "bg-primary" : "bg-muted-foreground/30"
            )}
            style={{ height }}
          />
        ))}
      </Columns>
    </>
  );
}

function Columns({ children }: { children: ReactNode }) {
  return <span className="flex h-[38px] items-end gap-[3px]">{children}</span>;
}

/** The four distances as lines, each longer than the last: the free 5K in the
 *  running coral, the three Pro adds a shade under it. */
function RaceTimes() {
  return (
    <span className="flex w-[40px] flex-col gap-[5px]">
      {[25, 45, 70, 100].map((width, i) => (
        <span
          key={width}
          className={cn(
            "h-[5px] rounded-full",
            i === 0 ? "bg-running" : "bg-running/45"
          )}
          style={{ width: `${width}%` }}
        />
      ))}
    </span>
  );
}

/** Every week of the plan as a dot, the ones reached in the running coral. */
function RaceWeeks({ week, totalWeeks }: { week: number; totalWeeks: number }) {
  const across = totalWeeks > 16 ? 6 : 4;
  return (
    <span
      className="grid gap-[4px]"
      style={{ gridTemplateColumns: `repeat(${across}, auto)` }}
    >
      {Array.from({ length: Math.min(totalWeeks, 30) }, (_, i) => (
        <span
          key={i}
          className={cn(
            "rounded-full",
            across === 6 ? "size-[4px]" : "size-[7px]",
            i < week ? "bg-running" : "bg-muted-foreground/30"
          )}
        />
      ))}
    </span>
  );
}

/** A training day beside a rest day: carbs over fat, at one height, since
 *  the calories are the same. */
function MacroBars({ macros }: { macros: NonNullable<ProExamples["macros"]> }) {
  const { split } = useMacroPalette();
  return (
    <span className="flex h-[38px] items-stretch gap-[7px]">
      {[macros.training, macros.rest].map((day, i) => (
        <span
          key={i}
          className="flex w-[13px] flex-col gap-[2px] overflow-hidden rounded"
        >
          <span style={{ flexGrow: day.carbs * 4, background: split.carbs }} />
          <span style={{ flexGrow: day.fat * 9, background: split.fat }} />
        </span>
      ))}
    </span>
  );
}

import { BottomSheet } from "@/components/ui/BottomSheet";
import Button from "@/components/ui/Button";
import type { DistanceUnit } from "@/lib/distanceUnits";
import {
  addLabel,
  foundTitle,
  HEALTH_RUNS_COPY,
  runLine,
  runMeta,
} from "@/lib/healthRunCopy";

/** A run as either sheet lists it: one found, or one already added. */
export interface HealthRunsSheetRun {
  runId: string;
  /** Metres. */
  distance: number;
  /** ms */
  startedAt: number;
  /** Seconds. A run already added keeps none here. */
  duration?: number;
  sourceName: string;
  recordedByDevice: boolean;
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  runs: readonly HealthRunsSheetRun[];
  unit: DistanceUnit;
  /** The web's sample, not Apple Health: said under the list. */
  sample: boolean;
} & (
  | {
      /** The question: "Found 3 runs. Add them?" (Run31 call 1). */
      mode: "found";
      adding: boolean;
      onAnswer: (yes: boolean) => void;
    }
  | {
      /** The runs that arrived by themselves, each with a way to remove
       *  it (Run31 call 2). */
      mode: "added";
      onRemove: (run: HealthRunsSheetRun) => void;
      onDone: () => void;
    }
);

/**
 * Runs from Apple Health, as a sheet over Home: the question that names
 * what was found, or the runs that were added since. `HealthRunsRow` owns
 * when it opens and what each answer does; this is the presentation.
 * Closing the question without an answer adds nothing and leaves it open.
 */
export default function HealthRunsSheet(props: Props) {
  const { open, onOpenChange, runs, unit, sample } = props;
  const ownRecord = runs.some((run) => !run.recordedByDevice);
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={
        props.mode === "found"
          ? foundTitle(runs.length)
          : HEALTH_RUNS_COPY.addedKicker
      }
    >
      <div className="flex min-h-0 flex-col px-4 pt-1 pb-4">
        <ul className="min-h-0 overflow-y-auto">
          {runs.map((run) => (
            <li
              key={run.runId}
              className="row-divider flex min-h-11 items-center gap-3 py-2 [--row-end:0px]"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">
                  {runLine(run, unit)}
                </span>
                <span
                  dir="auto"
                  className="block break-words text-xs text-muted-foreground"
                >
                  {runMeta(run)}
                </span>
              </span>
              {props.mode === "added" && (
                <Button
                  variant="ghost"
                  className="shrink-0"
                  onClick={() => props.onRemove(run)}
                >
                  {HEALTH_RUNS_COPY.remove}
                </Button>
              )}
            </li>
          ))}
        </ul>
        <div className="space-y-2 pt-3 text-xs leading-relaxed text-muted-foreground">
          <p>
            {props.mode === "found"
              ? HEALTH_RUNS_COPY.foundBody
              : HEALTH_RUNS_COPY.addedBody}
          </p>
          {ownRecord && <p>{HEALTH_RUNS_COPY.ownRecordNote}</p>}
          {sample && <p>{HEALTH_RUNS_COPY.sampleNote}</p>}
        </div>
        {props.mode === "found" ? (
          <div className="flex flex-wrap gap-2 pt-4">
            <Button
              variant="secondary"
              className="min-w-[min(100%,8em)] flex-1"
              disabled={props.adding}
              onClick={() => props.onAnswer(false)}
            >
              {HEALTH_RUNS_COPY.decline}
            </Button>
            <Button
              variant="primary"
              className="min-w-[min(100%,8em)] flex-1"
              loading={props.adding}
              onClick={() => props.onAnswer(true)}
            >
              {addLabel(runs.length)}
            </Button>
          </div>
        ) : (
          <div className="pt-4">
            <Button variant="primary" fullWidth onClick={props.onDone}>
              {HEALTH_RUNS_COPY.done}
            </Button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

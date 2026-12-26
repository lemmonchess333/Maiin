import { Suspense, useEffect, useState } from "react";
import { AnimatePresence, m } from "framer-motion";
import { Check, SkipForward } from "lucide-react";
import FinishSaid from "@/components/workout/FinishSaid";
import {
  changeStands,
  type ProgramOutcome,
} from "@/features/program/programOutcome";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { paceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import { lazyRetry } from "@/lib/lazyRetry";
import { readString, writeString } from "@/lib/localStore";
import { logger } from "@/lib/logger";
import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import type { CountQuestion } from "@/lib/plannedRun";
import { distanceLabel, paceMinSec, runTypeTitle } from "@/lib/runLabels";
import { toast } from "@/lib/toast";
import type { RouteCoordinate } from "@/lib/routeSegments";
import { joinFacts } from "@/utils/formatters";

const RunCountSheet = lazyRetry(
  () => import("@/components/run/RunCountSheet"),
  { reloadOnChunkError: false }
);

/** The finish is seen first: the distance has counted up, and a reward has
 *  had its moment. */
const AFTER_FINISH_MS = 1200;
const AFTER_REWARD_MS = 2800;

const dismissedKey = (runId: string) => `tropos:reconcileDismissed:${runId}`;

/** Someone writing in one of the page's fields is not interrupted. */
const typing = () =>
  !!document.activeElement?.matches("input, textarea, [contenteditable]");

/**
 * The finish page's one question about the plan, and the line that says
 * what the answer did (`RunCountSheet`, DESIGN_DECISIONS §14bc). Mount it
 * keyed by the saved run: a run decided later is not asked about again.
 */
export default function RunCountQuestion({
  question,
  runId,
  quiet,
  reward,
  run,
  unit,
  markManualComplete,
  skipRunDay,
  onOpenChange,
}: {
  question: CountQuestion | null;
  runId: string;
  /** Nothing else is over the page. */
  quiet: boolean;
  /** The finish is a reward, which is let finish. */
  reward: boolean;
  run: {
    activityType: string | undefined;
    distance: number;
    paceSeconds: number;
    points: ReadonlyArray<Pick<RouteCoordinate, "lat" | "lon" | "breakBefore">>;
  };
  unit: DistanceUnit;
  markManualComplete: (runDayId: string) => Promise<ProgramOutcome>;
  skipRunDay: (refKey: string | number) => Promise<ProgramOutcome>;
  onOpenChange: (open: boolean) => void;
}) {
  const reduced = useReducedMotion();
  const [answer, setAnswer] = useState<
    "pending" | "completed" | "skipped" | "later"
  >(() => (readString(dismissedKey(runId)) === "1" ? "later" : "pending"));
  /* The question as it was asked: its answer changes the plan, and the plan
     then has nothing left to ask while the sheet is still saying so. */
  const [asked, setAsked] = useState<CountQuestion | null>(null);
  const [open, setOpen] = useState(false);

  const due = answer === "pending" && question !== null && quiet && !open;
  useEffect(() => {
    if (!due) return;
    let id = window.setTimeout(
      function ask() {
        if (typing()) {
          id = window.setTimeout(ask, 1000);
          return;
        }
        setAsked(question);
        setOpen(true);
        onOpenChange(true);
      },
      reward ? AFTER_REWARD_MS : AFTER_FINISH_MS
    );
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the question is read when it is asked; a new object for the same one must not start the wait again
  }, [due, reward]);

  const close = (next: "completed" | "skipped" | "later") => {
    setAnswer(next);
    setOpen(false);
    onOpenChange(false);
    // Kept with the run, so opening its finish again asks nothing.
    if (next === "later") writeString(dismissedKey(runId), "1");
  };

  /* Whether the plan took it. A refusal has said why in its own words; a
     write that failed is said here. */
  const change = async (write: () => Promise<ProgramOutcome>) => {
    try {
      return changeStands(await write());
    } catch (err) {
      logger.warn("[RunCountQuestion] the plan was not changed:", err);
      toast.error("Couldn’t update your plan. Try again.");
      return false;
    }
  };

  const said =
    asked && answer === "completed"
      ? asked.counted
      : asked && answer === "skipped"
        ? asked.skipped
        : null;

  return (
    <>
      <div role="status">
        <AnimatePresence>
          {said && (
            <m.div
              className="overflow-hidden"
              initial={reduced ? false : { height: 0, opacity: 0, scale: 0.9 }}
              animate={{ height: "auto", opacity: 1, scale: 1 }}
              transition={{
                duration: reduced ? 0 : DURATION_BASE,
                delay: reduced ? 0 : 0.2,
                ease: EASE_OUT,
              }}
            >
              <div className="px-4 pb-6 pt-px">
                <FinishSaid
                  icon={answer === "completed" ? Check : SkipForward}
                  done={answer === "completed"}
                >
                  {said}
                </FinishSaid>
              </div>
            </m.div>
          )}
        </AnimatePresence>
      </div>
      {asked && (
        <Suspense fallback={null}>
          <RunCountSheet
            open={open}
            question={asked}
            ran={{
              name: runTypeTitle(run.activityType),
              detail: joinFacts([
                distanceLabel(run.distance, unit),
                run.paceSeconds > 0 &&
                  `${paceMinSec(run.paceSeconds, unit)} ${paceUnitLabel(unit)}`,
              ]),
              points: run.points,
            }}
            onCount={async () => {
              const { runDayId } = asked;
              return runDayId
                ? change(() => markManualComplete(runDayId))
                : false;
            }}
            onSkip={() => change(() => skipRunDay(asked.refKey))}
            onLater={() => close("later")}
            onDone={close}
          />
        </Suspense>
      )}
    </>
  );
}

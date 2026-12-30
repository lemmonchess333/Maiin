import { Suspense, useEffect, useState } from "react";
import { ChevronRight, Watch, X } from "lucide-react";
import { useAuth, useUid } from "@/lib/auth";
import { lazyRetry } from "@/lib/lazyRetry";
import { cardClasses } from "@/components/ui/cardClasses";
import IconButton from "@/components/ui/IconButton";
import type { HealthRunsSheetRun } from "@/components/home/HealthRunsSheet";
import { loadHealthRunSteps, useHealthRuns } from "@/hooks/useHealthRuns";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import {
  addedTitle,
  addedToast,
  foundTitle,
  HEALTH_RUNS_COPY as COPY,
} from "@/lib/healthRunCopy";
import {
  acknowledgeAddedHealthRuns,
  dropSampleRun,
  turnOffHealthRuns,
} from "@/lib/healthRunFlow";

/* The sheet and the remove question carry the bottom sheet and the dialog
   (vaul, Radix), which Home's first paint leaves out (its own sheets load
   the same way). They are fetched once a row is on screen, so a tap does
   not wait, and mounted from the first time they open, so they close with
   their own motion. */
const loadSheet = () => import("@/components/home/HealthRunsSheet");
const HealthRunsSheet = lazyRetry(loadSheet);
const loadConfirm = () =>
  import("@/components/ui/ConfirmDialog").then((m) => ({
    default: m.ConfirmDialog,
  }));
const ConfirmDialog = lazyRetry(loadConfirm);

/** The one row Home shows, and what tapping it or its ✕ does. */
interface Row {
  kicker: string;
  title: string;
  /** Absent while a step is under way: the row only says what is happening. */
  onOpen?: () => void;
  dismiss?: { label: string; run: () => void };
}

/**
 * Runs from Apple Health on Home (Run31), as one row at a time:
 *
 *   - the offer, for someone whose plan has running and who has not
 *     answered. Tapping it asks iOS for the workouts permission, then and
 *     not before, and reads Health; ✕ is "no".
 *   - the question, "Found 3 runs. Add them?", which opens as a sheet and
 *     waits here if the sheet is closed without an answer.
 *   - "Added from Apple Health", naming the run that arrived by itself
 *     since the app was last open, with Remove in its sheet. A run is
 *     never added without this line (call 2).
 *
 * Renders nothing for everyone else, and nothing a moment late: where the
 * person stands is known before Home's first paint (`HealthRunsRoot`).
 * On the web the same rows walk through a sample that saves nothing.
 */
export default function HealthRunsRow({ runner }: { runner: boolean }) {
  const uid = useUid();
  const { profile } = useAuth();
  const unit = useDistanceUnit();
  const runs = useHealthRuns();
  const [sheet, setSheet] = useState<"found" | "added" | null>(null);
  const [removing, setRemoving] = useState<HealthRunsSheetRun | null>(null);
  const [sheetMounted, setSheetMounted] = useState(false);
  const [confirmMounted, setConfirmMounted] = useState(false);
  if (sheet !== null && !sheetMounted) setSheetMounted(true);
  if (removing !== null && !confirmMounted) setConfirmMounted(true);
  const rowShown =
    runs.phase === "found" ||
    runs.phase === "adding" ||
    runs.phase === "offer" ||
    runs.added.length > 0;
  useEffect(() => {
    if (!rowShown) return;
    void loadSheet().catch(() => {});
    void loadConfirm().catch(() => {});
  }, [rowShown]);
  if (!uid) return null;
  const weightKg = profile?.weightKg;

  const look = async () => {
    haptic("light");
    const steps = await loadHealthRunSteps();
    const result = await steps.lookForHealthRuns(uid, { weightKg });
    if (result.outcome === "found") setSheet("found");
    else if (result.outcome === "added")
      toast.success(addedToast(result.count));
    else if (result.outcome === "none")
      toast(result.on ? COPY.onNoneYet : COPY.noneYet);
    else if (result.outcome === "unreadable") toast.error(COPY.unreadable);
  };

  const answer = async (yes: boolean) => {
    haptic("light");
    const { sample } = runs;
    const steps = await loadHealthRunSteps();
    const count = await steps.answerHealthRuns(uid, yes, weightKg);
    if (count === null) {
      toast.error(COPY.addFailed);
      return;
    }
    setSheet(null);
    if (!yes) toast(COPY.declined);
    // All of them were added or taken off on another phone meanwhile.
    else if (count === 0) toast(COPY.onNoneYet);
    else toast.success(sample ? COPY.sampleAdded : addedToast(count));
  };

  const remove = async (run: HealthRunsSheetRun) => {
    setRemoving(null);
    haptic("heavy");
    if (runs.sample) {
      dropSampleRun(uid, run.runId);
      toast(COPY.removed);
      return;
    }
    try {
      const { deleteLoggedSession } = await import("@/lib/sessionDelete");
      await deleteLoggedSession({ uid, kind: "run", id: run.runId });
      toast(COPY.removed);
    } catch {
      toast.error(COPY.removeFailed);
    }
  };

  const asking = runs.phase === "found" || runs.phase === "adding";
  const row: Row | null = asking
    ? {
        kicker: COPY.healthKicker,
        title:
          runs.phase === "adding"
            ? COPY.addingTitle
            : foundTitle(runs.found.length),
        onOpen: () => setSheet("found"),
      }
    : runs.added.length > 0
      ? {
          kicker: COPY.addedKicker,
          title: addedTitle(runs.added, unit),
          onOpen: () => setSheet("added"),
          dismiss: {
            label: COPY.addedDismiss,
            run: () => acknowledgeAddedHealthRuns(uid),
          },
        }
      : runs.phase === "looking"
        ? { kicker: COPY.healthKicker, title: COPY.lookingTitle }
        : runs.phase === "offer" && runner
          ? {
              kicker: COPY.offerKicker,
              title: COPY.offerTitle,
              onOpen: () => void look(),
              dismiss: {
                label: COPY.offerDismiss,
                run: () => {
                  turnOffHealthRuns(uid);
                  toast(COPY.declined);
                },
              },
            }
          : null;

  return (
    <>
      {row && (
        <div
          className={cardClasses({
            size: "compact",
            tone: "flat",
            className: "flex items-center gap-1",
          })}
        >
          <button
            type="button"
            disabled={!row.onOpen}
            onClick={() => {
              haptic("light");
              row.onOpen?.();
            }}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-left active:scale-[0.97] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Watch
              className="size-4 shrink-0 text-foreground"
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-medium text-muted-foreground">
                {row.kicker}
              </span>
              <span className="block break-words text-sm font-semibold text-foreground">
                {row.title}
              </span>
            </span>
            {row.onOpen && (
              <ChevronRight
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            )}
          </button>
          {row.dismiss && (
            <IconButton
              aria-label={row.dismiss.label}
              icon={<X className="size-4 text-muted-foreground" />}
              onClick={() => {
                haptic("light");
                row.dismiss?.run();
              }}
              className="-my-1 -mr-2"
            />
          )}
        </div>
      )}
      {sheetMounted && (
        <Suspense fallback={null}>
          {asking ? (
            <HealthRunsSheet
              mode="found"
              open={sheet === "found"}
              onOpenChange={(open) => setSheet(open ? "found" : null)}
              runs={runs.found}
              unit={unit}
              sample={runs.sample}
              adding={runs.phase === "adding"}
              onAnswer={(yes) => void answer(yes)}
            />
          ) : (
            <HealthRunsSheet
              mode="added"
              open={sheet === "added" && runs.added.length > 0}
              onOpenChange={(open) => setSheet(open ? "added" : null)}
              runs={runs.added}
              unit={unit}
              sample={runs.sample}
              onRemove={(run) => {
                haptic("light");
                setSheet(null);
                setRemoving(run);
              }}
              onDone={() => {
                haptic("light");
                setSheet(null);
                acknowledgeAddedHealthRuns(uid);
              }}
            />
          )}
        </Suspense>
      )}
      {confirmMounted && (
        <Suspense fallback={null}>
          <ConfirmDialog
            open={removing !== null}
            title={COPY.removeTitle}
            description={COPY.removeBody}
            confirmLabel={COPY.remove}
            destructive
            onCancel={() => setRemoving(null)}
            onConfirm={() => {
              if (removing) void remove(removing);
            }}
          />
        </Suspense>
      )}
    </>
  );
}

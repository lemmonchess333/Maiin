import { useMemo } from "react";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { formatKitLoad } from "@/features/program/loadSteps";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import AnatomyFigure, {
  type AnatomyMuscleState,
} from "@/components/workout/AnatomyFigure";
import { ANATOMY_TIERS_DARK, ANATOMY_TIERS_LIGHT } from "@/lib/anatomyPaths";
import type {
  SessionMuscleGroupSummary,
  SessionMuscleMapModel,
  SessionMuscleTopSet,
} from "@/lib/sessionMuscleMap";

function formatTopSet(
  top: SessionMuscleTopSet | null,
  liftUnit: ReturnType<typeof useLiftUnit>
): string | null {
  if (!top || top.reps <= 0) return null;
  if (top.timed) return `${top.reps} s`;
  if (top.weightKg > 0) {
    return `${formatKitLoad(top.weightKg, liftUnit, top.exerciseId)} × ${top.reps}`;
  }
  return `${top.reps} ${top.reps === 1 ? "rep" : "reps"}`;
}

export interface SessionMuscleMapCardProps {
  model: SessionMuscleMapModel;
  selectedGroup: string | null;
  onSelectGroup: (group: string | null) => void;
  /** Group highlighted via tapping an exercise card below (without filtering). */
  highlightedGroup?: string | null;
  highlightedExerciseName?: string | null;
  title?: string;
  /** `"sets"` prints `"3 sets"` on each chip; `"count"` prints compact `"3"` with full aria-label. */
  chipFormat?: "sets" | "count";
  /** Hide the dual silhouettes when the muscle figure already leads the hero above. */
  showFigure?: boolean;
  /** Suppress the card's internal "Show all" button when the host renders one
   *  directly above the filtered exercise list. */
  hideClearButton?: boolean;
}

/**
 * Interactive dual Front + Back muscle intensity card for saved workouts and
 * session completion. Uses Tropos's bespoke sculpted cubic-bezier anatomy
 * figures directly on the card surface with 3-tier lifting purples.
 */
export default function SessionMuscleMapCard({
  model,
  selectedGroup,
  onSelectGroup,
  highlightedGroup = null,
  highlightedExerciseName = null,
  title = "Muscles worked",
  chipFormat = "sets",
  showFigure = true,
  hideClearButton = false,
}: SessionMuscleMapCardProps) {
  const isDark = useIsDarkTheme();
  const liftUnit = useLiftUnit();
  const reduceMotion = useReducedMotion();

  const tiers = isDark ? ANATOMY_TIERS_DARK : ANATOMY_TIERS_LIGHT;
  const activeTarget = selectedGroup ?? highlightedGroup;

  const muscleStates = useMemo(() => {
    const groupMap = new Map(model.groups.map((g) => [g.group, g]));
    const out = new Map<string, AnatomyMuscleState>();
    for (const [muscleId, groupName] of model.muscleToGroup.entries()) {
      const summary = groupMap.get(groupName);
      if (!summary) continue;
      const isSelected = Boolean(activeTarget && activeTarget === groupName);
      const isDimmed = Boolean(activeTarget && !isSelected);
      out.set(muscleId, {
        tier: summary.tier,
        selected: isSelected,
        dimmed: isDimmed,
      });
    }
    return out;
  }, [model.groups, model.muscleToGroup, activeTarget]);

  if (model.groups.length === 0) return null;

  const selectedSummary: SessionMuscleGroupSummary | undefined = selectedGroup
    ? model.groups.find((g) => g.group === selectedGroup)
    : undefined;
  const lead = model.groups[0];
  const topSetText = selectedSummary
    ? formatTopSet(selectedSummary.topSet, liftUnit)
    : null;
  const isFocused = Boolean(
    selectedSummary || (highlightedExerciseName && highlightedGroup)
  );

  const handleMuscleSelect = (muscleId: string | null) => {
    if (!muscleId) {
      if (selectedGroup) {
        haptic("select");
        onSelectGroup(null);
      }
      return;
    }
    const groupName = model.muscleToGroup.get(muscleId);
    if (!groupName) {
      if (selectedGroup) {
        haptic("select");
        onSelectGroup(null);
      }
      return;
    }
    haptic("select");
    onSelectGroup(selectedGroup === groupName ? null : groupName);
  };

  return (
    <Card
      tone="flat"
      className="@container space-y-3"
      data-testid="session-muscle-map-card"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-foreground">{title}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Tap a muscle to filter exercises
          </p>
        </div>
        {!hideClearButton && (selectedGroup || highlightedGroup) && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              haptic("select");
              onSelectGroup(null);
            }}
            className="-my-2 -mr-2 shrink-0 text-xs font-semibold text-lifting-strong hover:bg-transparent hover:underline"
          >
            Show all
          </Button>
        )}
      </div>

      {/* Dual Front + Back sculpted anatomy figures directly on the card */}
      {showFigure && (
        <div
          role="img"
          aria-label="Muscles trained this session"
          className="grid grid-cols-2 gap-4 py-1"
        >
          <div className="flex flex-col items-center gap-1.5 min-w-0">
            <AnatomyFigure
              side="front"
              muscles={muscleStates}
              isDark={isDark}
              reduceMotion={reduceMotion}
              onSelectMuscle={handleMuscleSelect}
              testId="session-muscle-front"
              className="h-44 @max-[16rem]:h-32 w-auto"
            />
            <span
              aria-hidden="true"
              className="text-micro font-medium text-muted-foreground"
            >
              Front
            </span>
          </div>
          <div className="flex flex-col items-center gap-1.5 min-w-0">
            <AnatomyFigure
              side="back"
              muscles={muscleStates}
              isDark={isDark}
              reduceMotion={reduceMotion}
              onSelectMuscle={handleMuscleSelect}
              testId="session-muscle-back"
              className="h-44 @max-[16rem]:h-32 w-auto"
            />
            <span
              aria-hidden="true"
              className="text-micro font-medium text-muted-foreground"
            >
              Back
            </span>
          </div>
        </div>
      )}

      {/* Calm default readout; elevates into a subtle focused strip only when
          a muscle or exercise is isolated */}
      <div
        data-testid="session-muscle-readout"
        className={cn(
          "flex flex-wrap items-center justify-between gap-x-3 gap-y-1",
          isFocused
            ? "rounded-xl bg-lifting/10 px-3 py-2.5 ring-1 ring-lifting/20"
            : "border-t border-border/40 pt-3"
        )}
      >
        {selectedSummary ? (
          <>
            <div className="min-w-[min(100%,10rem)] flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full bg-lifting"
                />
                <span className="text-xs font-bold text-foreground">
                  {selectedSummary.group}
                </span>
                {selectedSummary.hasBest && (
                  <span className="rounded-full bg-achievement/15 px-1.5 py-0.5 text-micro font-semibold text-achievement-strong">
                    Best
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground font-mono tabular-nums">
                {selectedSummary.sets}{" "}
                {selectedSummary.sets === 1 ? "set" : "sets"} (
                {selectedSummary.sharePct}%)
                {topSetText ? ` · Top ${topSetText}` : ""}
              </p>
            </div>
            {selectedSummary.volumeKg > 0 && (
              <div className="shrink-0 text-right">
                <p className="text-lg font-extrabold font-figure tabular-nums leading-none text-foreground">
                  {Math.round(
                    liftVolumeIn(selectedSummary.volumeKg, liftUnit)
                  ).toLocaleString()}
                </p>
                <p className="text-micro text-muted-foreground">
                  {liftUnitLabel(liftUnit)}
                </p>
              </div>
            )}
          </>
        ) : highlightedExerciseName && highlightedGroup ? (
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-foreground">
              {highlightedExerciseName}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Highlighting {highlightedGroup}
            </p>
          </div>
        ) : (
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-foreground">
              {lead.group} led · {model.groups.length}{" "}
              {model.groups.length === 1 ? "group" : "groups"}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground font-mono tabular-nums">
              {lead.sets} of {model.totalSets}{" "}
              {model.totalSets === 1 ? "set" : "sets"} ({lead.sharePct}%)
            </p>
          </div>
        )}
      </div>

      {/* Interactive 44px muscle-group filter pills */}
      <ul
        aria-label="Filter exercises by muscle group"
        className="flex flex-wrap gap-1.5"
      >
        {model.groups.map((item) => {
          const active = selectedGroup === item.group;
          const setWord = item.sets === 1 ? "set" : "sets";
          return (
            <li key={item.group}>
              <Button
                type="button"
                variant="ghost"
                aria-pressed={active}
                onClick={() => {
                  haptic("select");
                  onSelectGroup(active ? null : item.group);
                }}
                className={cn(
                  "min-h-[44px] h-auto gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold chip-edge",
                  active
                    ? "bg-lifting-fill text-white hover:bg-lifting-fill"
                    : "bg-muted text-foreground hover:bg-muted/80"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    active && "bg-current"
                  )}
                  style={
                    active ? undefined : { backgroundColor: tiers[item.tier] }
                  }
                />
                <span>{item.group}</span>{" "}
                <span
                  className={cn(
                    "font-mono tabular-nums",
                    active ? "text-white" : "text-muted-foreground"
                  )}
                >
                  {chipFormat === "count" ? (
                    <>
                      {item.sets} <span className="sr-only">{setWord}</span>
                    </>
                  ) : (
                    `${item.sets} ${setWord}`
                  )}
                </span>
              </Button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

import { useId, useMemo } from "react";
import { ANTERIOR, POSTERIOR, type BodyPoly } from "@/lib/bodyModelData";
import { THEME } from "@/lib/theme";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { formatKitLoad } from "@/features/program/loadSteps";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import type {
  SessionMuscleGroupSummary,
  SessionMuscleMapModel,
  SessionMuscleTopSet,
} from "@/lib/sessionMuscleMap";

/* Same contrast-verified body base as `MuscleHeatMap`: 2.2:1 on dark card,
   soft grouped grey on light card. */
const BODY_LIGHT = "#e8e8f0";
const BODY_DARK = "#4E4E57";

/* 3-tier lifting purple progression: darkest = most sets on light, lightest =
   most sets on dark (`MuscleHeatMap.tsx` owner call 28 Nov 2026). */
const TIERS_LIGHT = {
  low: THEME.liftingLight,
  mid: THEME.lifting,
  high: THEME.brandStrong,
} as const;
const TIERS_DARK = {
  low: THEME.brandStrong,
  mid: THEME.lifting,
  high: THEME.liftingLight,
} as const;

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

function DualSilhouette({
  side,
  polys,
  viewBox,
  label,
  model,
  selectedGroup,
  highlightedGroup,
  bodyColor,
  tiers,
  reduceMotion,
  onSelectGroup,
}: {
  side: "front" | "back";
  polys: readonly BodyPoly[];
  viewBox: string;
  label: string;
  model: SessionMuscleMapModel;
  selectedGroup: string | null;
  highlightedGroup: string | null;
  bodyColor: string;
  tiers: typeof TIERS_DARK | typeof TIERS_LIGHT;
  reduceMotion: boolean;
  onSelectGroup: (group: string | null) => void;
}) {
  const glowId = useId().replace(/:/g, "");
  const groupMap = useMemo(
    () => new Map(model.groups.map((g) => [g.group, g])),
    [model.groups]
  );

  const glowPolys = useMemo(() => {
    if (reduceMotion) return [];
    const active = selectedGroup ?? highlightedGroup;
    return polys.filter((p) => {
      const gName = model.muscleToGroup.get(p.muscle);
      if (!gName) return false;
      const summary = groupMap.get(gName);
      if (!summary) return false;
      if (active) return gName === active;
      return summary.tier === "high";
    });
  }, [
    polys,
    model.muscleToGroup,
    groupMap,
    selectedGroup,
    highlightedGroup,
    reduceMotion,
  ]);

  return (
    <div className="flex flex-col items-center gap-1.5 min-w-0">
      <svg
        viewBox={viewBox}
        className="h-36 @max-[16rem]:h-28 w-auto select-none"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
        data-testid={`session-muscle-${side}`}
      >
        {glowPolys.length > 0 && (
          <>
            <defs>
              <filter id={glowId} x="-25%" y="-25%" width="150%" height="150%">
                <feGaussianBlur stdDeviation="3.2" />
              </filter>
            </defs>
            <g filter={`url(#${glowId})`}>
              {glowPolys.map((p, i) => (
                <polygon
                  key={`g-${i}`}
                  points={p.points.map(([x, y]) => `${x},${y}`).join(" ")}
                  fill={THEME.lifting}
                  fillOpacity={selectedGroup || highlightedGroup ? 0.5 : 0.3}
                />
              ))}
            </g>
          </>
        )}
        <g>
          {polys.map((p, i) => {
            const gName = model.muscleToGroup.get(p.muscle);
            const summary = gName ? groupMap.get(gName) : undefined;
            const activeTarget = selectedGroup ?? highlightedGroup;
            const isSelected = Boolean(gName && activeTarget === gName);
            const isDimmed = Boolean(summary && activeTarget && !isSelected);

            let fill = bodyColor;
            let fillOpacity = p.muscle === "head" ? 0.55 : 0.38;

            if (summary) {
              fill = isSelected ? tiers.high : tiers[summary.tier];
              fillOpacity = isDimmed ? 0.22 : isSelected ? 1 : 0.94;
            }

            return (
              <polygon
                key={i}
                points={p.points.map(([x, y]) => `${x},${y}`).join(" ")}
                fill={fill}
                fillOpacity={fillOpacity}
                className={cn(
                  summary && "cursor-pointer",
                  !reduceMotion && "transition-[fill,fill-opacity] duration-150"
                )}
                onClick={
                  summary && gName
                    ? () => {
                        haptic("select");
                        onSelectGroup(selectedGroup === gName ? null : gName);
                      }
                    : selectedGroup
                      ? () => {
                          haptic("select");
                          onSelectGroup(null);
                        }
                      : undefined
                }
              />
            );
          })}
        </g>
      </svg>
      <span
        aria-hidden="true"
        className="text-micro font-semibold text-muted-foreground"
      >
        {label}
      </span>
    </div>
  );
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
 * Interactive dual Front + Back muscle intensity stage for saved workouts and
 * session completion. Mirrors the synced interactivity of Run's split-to-map
 * inspector using Tropos's exact vendored anatomy polygons and 3-tier lifting
 * purple scale.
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

  if (model.groups.length === 0) return null;

  const bodyColor = isDark ? BODY_DARK : BODY_LIGHT;
  const tiers = isDark ? TIERS_DARK : TIERS_LIGHT;

  const selectedSummary: SessionMuscleGroupSummary | undefined = selectedGroup
    ? model.groups.find((g) => g.group === selectedGroup)
    : undefined;
  const lead = model.groups[0];
  const topSetText = selectedSummary
    ? formatTopSet(selectedSummary.topSet, liftUnit)
    : null;

  return (
    <Card
      tone="flat"
      className="@container space-y-3"
      data-testid="session-muscle-map-card"
    >
      <h2 className="text-sm font-bold text-foreground">{title}</h2>
      <div className="-mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Tap a muscle to filter exercises
        </p>
        {!hideClearButton && (selectedGroup || highlightedGroup) && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              haptic("select");
              onSelectGroup(null);
            }}
            className="-my-2 -mr-2 text-xs font-semibold text-foreground"
          >
            Show all
          </Button>
        )}
      </div>

      {/* Dual Front + Back interactive anatomy stage */}
      {showFigure && (
        <div
          role="img"
          aria-label="Muscles trained this session"
          className="grid grid-cols-2 gap-2 rounded-2xl bg-muted/60 px-2 py-3"
        >
          <DualSilhouette
            side="front"
            polys={ANTERIOR}
            viewBox="4 0 92 204"
            label="Front"
            model={model}
            selectedGroup={selectedGroup}
            highlightedGroup={highlightedGroup}
            bodyColor={bodyColor}
            tiers={tiers}
            reduceMotion={reduceMotion}
            onSelectGroup={onSelectGroup}
          />
          <DualSilhouette
            side="back"
            polys={POSTERIOR}
            viewBox="4 0 92 222"
            label="Back"
            model={model}
            selectedGroup={selectedGroup}
            highlightedGroup={highlightedGroup}
            bodyColor={bodyColor}
            tiers={tiers}
            reduceMotion={reduceMotion}
            onSelectGroup={onSelectGroup}
          />
        </div>
      )}

      {/* Live inspector readout strip */}
      <div
        data-testid="session-muscle-readout"
        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-lifting/10 px-3 py-2.5 ring-1 ring-lifting/20"
      >
        {selectedSummary ? (
          <>
            <div className="min-w-[min(100%,10rem)] flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="size-[8px] shrink-0 rounded-full bg-lifting"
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
          <>
            <div className="min-w-[min(100%,10rem)] flex-1">
              <p className="text-xs font-bold text-foreground">
                {lead.group} led · {model.groups.length}{" "}
                {model.groups.length === 1 ? "group" : "groups"}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground font-mono tabular-nums">
                {lead.sets} of {model.totalSets}{" "}
                {model.totalSets === 1 ? "set" : "sets"} ({lead.sharePct}%)
              </p>
            </div>
            <div
              className="flex shrink-0 items-center gap-1"
              aria-hidden="true"
              title="Set share intensity"
            >
              <span
                className="size-[8px] rounded-full"
                style={{ backgroundColor: tiers.low }}
              />
              <span
                className="size-[8px] rounded-full"
                style={{ backgroundColor: tiers.mid }}
              />
              <span
                className="size-[8px] rounded-full"
                style={{ backgroundColor: tiers.high }}
              />
            </div>
          </>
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

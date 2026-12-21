import { useId, type CSSProperties } from "react";
import {
  ANATOMY_BACK,
  ANATOMY_BODY_DARK,
  ANATOMY_BODY_LIGHT,
  ANATOMY_FAINT_OPACITY,
  ANATOMY_FRONT,
  ANATOMY_TIERS_DARK,
  ANATOMY_TIERS_LIGHT,
  type AnatomyTier,
} from "@/lib/anatomyPaths";
import { THEME } from "@/lib/theme";
import { cn } from "@/lib/utils";

export interface AnatomyMuscleState {
  tier: AnatomyTier;
  selected?: boolean;
  dimmed?: boolean;
  /** Lit, but weakly: a muscle trained below its range (Hist7 call 3).
   *  The tier's colour at a lower opacity, so it reads as some work and
   *  not as the body's grey. */
  faint?: boolean;
}

export interface AnatomyFigureProps {
  side: "front" | "back";
  /** Map from taxonomy muscle id (e.g. "chest", "upper-back") to its state. */
  muscles: ReadonlyMap<string, AnatomyMuscleState>;
  isDark: boolean;
  /** Optional tap handler fired with the clicked muscle id (or `null` when
   *  tapping an untrained region / silhouette). */
  onSelectMuscle?: (muscleId: string | null) => void;
  testId?: string;
  className?: string;
  style?: CSSProperties;
  reduceMotion?: boolean;
}

/**
 * Sculpted cubic-bezier Front or Back human anatomy vector figure.
 *
 * Replaces raw polygon body maps and blurry `feGaussianBlur` bloom stacks with
 * a crisp unified silhouette, subtle anatomical guide hairlines, and clean
 * 3-tier lifting purple muscle regions that work in both OLED dark and light
 * themes.
 */
export default function AnatomyFigure({
  side,
  muscles,
  isDark,
  onSelectMuscle,
  testId,
  className,
  style,
  reduceMotion = false,
}: AnatomyFigureProps) {
  const uid = useId().replace(/:/g, "");
  const view = side === "front" ? ANATOMY_FRONT : ANATOMY_BACK;
  const bodyColor = isDark ? ANATOMY_BODY_DARK : ANATOMY_BODY_LIGHT;
  const tiers = isDark ? ANATOMY_TIERS_DARK : ANATOMY_TIERS_LIGHT;
  const tierList = [tiers.low, tiers.mid, tiers.high];

  const silhouetteStroke = isDark
    ? "rgba(255,255,255,0.14)"
    : "rgba(0,0,0,0.10)";
  const guideStroke = isDark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.09)";
  const restingMuscleFill = isDark
    ? "rgba(255,255,255,0.055)"
    : "rgba(0,0,0,0.035)";
  const restingMuscleStroke = isDark
    ? "rgba(255,255,255,0.08)"
    : "rgba(0,0,0,0.06)";
  const activeBorderStroke = isDark ? THEME.surface : THEME.neutral[50];
  const selectedRingStroke = isDark
    ? THEME.purpleRamp[200]
    : THEME.purpleRamp[700];

  const clipId = `anatomy-clip-${uid}`;
  const shadeId = `anatomy-shade-${uid}`;
  const hasInteractive = Boolean(onSelectMuscle);

  return (
    <svg
      viewBox={view.viewBox}
      className={cn("select-none", className)}
      style={style}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      data-testid={testId}
      data-body-color={bodyColor}
      data-tier-colors={tierList.join(",")}
    >
      <defs>
        <clipPath id={clipId}>
          <path d={view.silhouette} />
        </clipPath>
        <linearGradient id={shadeId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(255,255,255,0.09)" />
          <stop offset="45%" stopColor="rgba(255,255,255,0.00)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0.12)" />
        </linearGradient>
      </defs>

      {/* Unified sculpted human silhouette */}
      <path
        d={view.silhouette}
        fill={bodyColor}
        fillOpacity={isDark ? 0.92 : 1}
        stroke={silhouetteStroke}
        strokeWidth={1.35}
        strokeLinejoin="round"
        onClick={onSelectMuscle ? () => onSelectMuscle(null) : undefined}
        className={cn(hasInteractive && "cursor-pointer")}
      />

      {/* Clipped anatomical detail layer: guides + sculpted muscle groups */}
      <g clipPath={`url(#${clipId})`}>
        {/* Subtle top-to-bottom sculptural lighting across the figure */}
        <rect
          x="0"
          y="0"
          width="200"
          height="420"
          fill={`url(#${shadeId})`}
          pointerEvents="none"
        />

        {/* Subtle anatomical landmarks (clavicle, sternum / spine, knees) */}
        <g
          fill="none"
          stroke={guideStroke}
          strokeWidth={1.15}
          strokeLinecap="round"
          pointerEvents="none"
        >
          {view.guides.map((d, idx) => (
            <path key={idx} d={d} />
          ))}
        </g>

        {/* Muscle regions */}
        <g>
          {view.regions.map((region, idx) => {
            const state = muscles.get(region.muscle);
            const isTrained = Boolean(state);
            const isSelected = Boolean(state?.selected);
            const isDimmed = Boolean(state?.dimmed);

            const fill = state
              ? isSelected
                ? tiers.high
                : tiers[state.tier]
              : restingMuscleFill;
            const fillOpacity = state
              ? isDimmed
                ? 0.24
                : isSelected
                  ? 1
                  : state.faint
                    ? ANATOMY_FAINT_OPACITY
                    : 0.94
              : 1;
            const stroke = isSelected
              ? selectedRingStroke
              : state
                ? activeBorderStroke
                : restingMuscleStroke;
            const strokeWidth = isSelected ? 1.65 : state ? 1.05 : 0.75;

            return (
              <path
                key={`${region.muscle}-${region.side}-${idx}`}
                d={region.d}
                fill={fill}
                fillOpacity={fillOpacity}
                stroke={stroke}
                strokeWidth={strokeWidth}
                strokeLinejoin="round"
                data-muscle={region.muscle}
                data-trained={isTrained ? "true" : "false"}
                data-selected={isSelected ? "true" : "false"}
                data-tier={state?.tier ?? ""}
                className={cn(
                  hasInteractive && isTrained && "cursor-pointer",
                  !reduceMotion &&
                    "transition-[fill,fill-opacity,stroke] duration-150"
                )}
                onClick={
                  onSelectMuscle
                    ? (e) => {
                        e.stopPropagation();
                        onSelectMuscle(isTrained ? region.muscle : null);
                      }
                    : undefined
                }
              />
            );
          })}
        </g>
      </g>
    </svg>
  );
}

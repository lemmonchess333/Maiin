import type { CSSProperties } from "react";
import {
  ANATOMY_BACK,
  ANATOMY_BODY,
  ANATOMY_FRONT,
  ANATOMY_TIERS,
  type AnatomyTier,
} from "@/lib/anatomyPaths";
import { cn } from "@/lib/utils";

export interface AnatomyMuscleState {
  tier: AnatomyTier;
}

export interface AnatomyFigureProps {
  side: "front" | "back";
  /** Each lit region (e.g. "chest", "upper-back") and its shade; a region
   *  left out keeps the body's own colour. */
  muscles: ReadonlyMap<string, AnatomyMuscleState>;
  testId?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * The exercise drawings' man, front or back, with the worked muscles in the
 * drawings' purples. Three layers: his body, a shape per lit muscle, and
 * the drawing's ink over both, so a coloured muscle keeps its shading.
 */
export default function AnatomyFigure({
  side,
  muscles,
  testId,
  className,
  style,
}: AnatomyFigureProps) {
  const view = side === "front" ? ANATOMY_FRONT : ANATOMY_BACK;
  return (
    <svg
      viewBox={`-3 -3 ${view.width + 6} ${view.height + 6}`}
      className={cn("anatomy-figure select-none", className)}
      style={style}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      data-testid={testId}
    >
      <path
        d={view.body}
        fill={ANATOMY_BODY}
        fillRule="evenodd"
        className="anatomy-figure-body"
        strokeWidth={2}
      />
      {view.regions.map(({ muscle, d }) => {
        const state = muscles.get(muscle);
        return (
          <path
            key={muscle}
            d={d}
            fill={state ? ANATOMY_TIERS[state.tier] : "none"}
            data-muscle={muscle}
            data-tier={state?.tier ?? ""}
          />
        );
      })}
      <image href={view.ink} width={view.width} height={view.height} />
    </svg>
  );
}

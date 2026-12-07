import { EASE_OUT } from "@/lib/motion";
import { useId, useState } from "react";
import { m } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  DEFAULT_BAR_KG,
  LB_BAR,
  LIGHT_BAR_KG,
  LIGHT_BAR_LB,
  platesInKit,
  type PlateBreakdown,
} from "@/lib/plateMath";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { formatLoad, liftUnitLabel, type LiftUnit } from "@/lib/liftLoad";
import { cn } from "@/lib/utils";

interface PlateCalculatorSheetProps {
  open: boolean;
  onClose: () => void;
  weightKg: number;
  /** Whether the lifter's plan has small plates (1.25 kg / 2.5 lb barbell steps). */
  smallPlates?: boolean;
  /**
   * The exercise's warm-up sets as the session lists them, in kg: the rows
   * `warmupRamp` built from its working weight and reps (Lift4 (5)), with
   * any change the lifter made to them. The sheet plates up these rows and
   * never works out a ramp of its own, so the two can't disagree on one
   * screen. None for an exercise the session gives no warm-up.
   */
  warmups?: readonly { weight: number; reps: number }[];
}

/** Visual plate geometry (height, width, and opacity step in the lifting hue)
 *  proportional to plate weight so a 20/45 dwarfs a 2.5/5 at a glance. */
function plateStyle(plate: number, unit: LiftUnit) {
  const ratio = unit === "lbs" ? plate / 45 : plate / 25;
  if (ratio >= 0.95) return { h: 66, w: 12, opacity: 1 };
  if (ratio >= 0.72) return { h: 62, w: 11, opacity: 0.88 };
  if (ratio >= 0.5) return { h: 52, w: 10, opacity: 0.76 };
  if (ratio >= 0.34) return { h: 42, w: 9, opacity: 0.66 };
  if (ratio >= 0.16) return { h: 32, w: 8, opacity: 0.56 };
  return { h: 24, w: 7, opacity: 0.46 };
}

/** Lay out expanded per-side plates left-to-right from `startX`. */
function layoutPlates(
  perSide: PlateBreakdown["perSide"],
  unit: LiftUnit,
  startX: number,
  maxSleeveRight: number
) {
  const expanded = perSide.flatMap(({ plate, count }) =>
    Array.from({ length: count }, () => plate)
  );
  const plates: Array<{
    plate: number;
    idx: number;
    x: number;
    h: number;
    w: number;
    opacity: number;
  }> = [];
  let cursor = startX;
  for (let idx = 0; idx < expanded.length; idx++) {
    const plate = expanded[idx];
    const geom = plateStyle(plate, unit);
    plates.push({ plate, idx, x: cursor, ...geom });
    cursor += geom.w + 3;
  }
  const scaleX =
    cursor > maxSleeveRight
      ? (maxSleeveRight - startX) / (cursor - startX)
      : 1;
  return { plates, scaleX };
}

/** Half-barbell sleeve diagram showing one side's loaded plates sliding onto
 *  the sleeve in weight order (heaviest closest to the collar). */
function BarbellSleeveDiagram({
  perSide,
  unit,
  diagramKey,
}: {
  perSide: PlateBreakdown["perSide"];
  unit: LiftUnit;
  diagramKey: string;
}) {
  const reducedMotion = useReducedMotion();
  // Fit generously on the sleeve; cap visual width so extreme stacks never clip.
  const startX = 62;
  const { plates, scaleX } = layoutPlates(perSide, unit, startX, 236);

  return (
    <div
      data-testid="barbell-sleeve-diagram"
      className="flex items-center justify-center rounded-xl bg-muted/50 px-3 py-2"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 260 80"
        className="h-16 w-full max-w-[260px] overflow-visible"
      >
        {/* Inner shaft */}
        <rect
          x="8"
          y="36"
          width="38"
          height="8"
          rx="2"
          fill="hsl(var(--muted-foreground) / 0.38)"
        />
        {/* Collar */}
        <rect
          x="46"
          y="28"
          width="11"
          height="24"
          rx="3"
          fill="hsl(var(--muted-foreground) / 0.6)"
        />
        {/* Loading sleeve */}
        <rect
          x="57"
          y="34"
          width="191"
          height="12"
          rx="4"
          fill="hsl(var(--muted-foreground) / 0.28)"
        />
        {/* Plates sliding onto the sleeve from the right */}
        <g
          key={diagramKey}
          transform={
            scaleX < 1
              ? `translate(${startX}, 0) scale(${scaleX}, 1) translate(${-startX}, 0)`
              : undefined
          }
        >
          {plates.map(({ plate, idx, x, h, w, opacity }) => (
            <m.g
              key={`${idx}-${plate}`}
              initial={reducedMotion ? false : { x: 22, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { duration: 0.22, delay: idx * 0.035, ease: EASE_OUT }
              }
            >
              <rect
                x={x}
                y={(80 - h) / 2}
                width={w}
                height={h}
                rx="3"
                fill="hsl(var(--lifting))"
                fillOpacity={opacity}
                stroke="hsl(var(--card))"
                strokeWidth="1"
              />
            </m.g>
          ))}
        </g>
      </svg>
    </div>
  );
}

/**
 * Plate calculator (#985 — the last in-session logging primitive vs
 * Hevy/Strong). Shows a proportional barbell-sleeve diagram plus the
 * per-side breakdown for the current set's weight on a standard
 * (20 kg / 45 lb) or lighter (15 kg / 35 lb) bar, honouring `smallPlates`
 * when enabled; when the weight isn't exactly loadable, says so and names
 * the nearest loadable weight instead of pretending. Below it, the
 * session's own warm-up sets for the exercise, each with its plates.
 */
export default function PlateCalculatorSheet({
  open,
  onClose,
  weightKg,
  smallPlates = false,
  warmups = [],
}: PlateCalculatorSheetProps) {
  const titleId = useId();
  const warmupListId = useId();
  const unit = useLiftUnit();
  const label = liftUnitLabel(unit);
  const [useLightBar, setUseLightBar] = useState(false);
  const [showWarmup, setShowWarmup] = useState(false);
  const standardBar = unit === "lbs" ? LB_BAR : DEFAULT_BAR_KG;
  const lightBar = unit === "lbs" ? LIGHT_BAR_LB : LIGHT_BAR_KG;
  const bar = useLightBar ? lightBar : standardBar;
  const kitOptions = { smallPlates, barWeight: bar };
  const breakdown = platesInKit(weightKg, unit, kitOptions);
  const warmupSteps = warmups.map((set) => ({
    ...set,
    breakdown: platesInKit(set.weight, unit, kitOptions),
  }));

  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId} size="sm">
      <div className="p-5 space-y-4">
        <div>
          <h3 id={titleId} className="text-base font-bold text-foreground">
            Plate up{" "}
            <span className="font-mono tabular-nums">
              {formatLoad(weightKg, unit)}
            </span>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {bar} {label} bar · per side{smallPlates ? " · small plates" : ""}
          </p>
        </div>

        <div
          role="group"
          aria-label="Bar weight"
          className="grid grid-cols-2 gap-2"
        >
          <Button
            variant={!useLightBar ? "lifting-tinted" : "secondary"}
            aria-pressed={!useLightBar}
            onClick={() => setUseLightBar(false)}
          >
            <span className="font-mono tabular-nums">{standardBar}</span>{" "}
            {label} bar
          </Button>
          <Button
            variant={useLightBar ? "lifting-tinted" : "secondary"}
            aria-pressed={useLightBar}
            onClick={() => setUseLightBar(true)}
          >
            <span className="font-mono tabular-nums">{lightBar}</span> {label}{" "}
            bar
          </Button>
        </div>

        {breakdown && (
          <BarbellSleeveDiagram
            perSide={breakdown.perSide}
            unit={unit}
            diagramKey={`${bar}-${weightKg}-${smallPlates}`}
          />
        )}

        {!breakdown && (
          <p className="text-sm text-muted-foreground leading-relaxed">
            That’s below the bar ({bar} {label}). Try dumbbells or a lighter
            bar.
          </p>
        )}

        {breakdown && breakdown.perSide.length === 0 && (
          <p className="text-sm text-muted-foreground leading-relaxed">
            Just the bar.
          </p>
        )}

        {breakdown && breakdown.perSide.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {breakdown.perSide.map(({ plate, count }) => (
              <span
                key={plate}
                className="inline-block whitespace-nowrap rounded-xl bg-lifting/10 px-3 py-2 text-sm font-semibold text-lifting-strong"
              >
                {/* One run of text, so a space and not a flex gap sits
                    between the plate and its unit. */}
                <span className="font-mono tabular-nums">
                  {count} × {plate}
                </span>{" "}
                {label}
              </span>
            ))}
          </div>
        )}

        {breakdown && breakdown.remainder > 0 && (
          <p className="text-xs text-muted-foreground leading-relaxed">
            {breakdown.remainder} {label} can’t be loaded with{" "}
            {smallPlates ? "this plate set" : "standard plates"}. Nearest:{" "}
            <span className="font-mono tabular-nums text-foreground">
              {breakdown.loadable} {label}
            </span>
            .
          </p>
        )}

        {warmupSteps.length > 0 && (
          <div className="border-t border-border/50 pt-3 space-y-2">
            <Button
              variant="ghost"
              size="sm"
              fullWidth
              aria-expanded={showWarmup}
              aria-controls={warmupListId}
              className="justify-between px-1 text-foreground"
              onClick={() => setShowWarmup((openState) => !openState)}
            >
              <span>Warm-up ramp</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
                <span className="font-mono tabular-nums">
                  {warmupSteps.length}{" "}
                  {warmupSteps.length === 1 ? "set" : "sets"}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-4 transition-transform duration-200 motion-reduce:transition-none",
                    showWarmup && "rotate-180"
                  )}
                />
              </span>
            </Button>

            <Collapse open={showWarmup} id={warmupListId}>
              <ol className="space-y-2 pt-1">
                {warmupSteps.map((step, index) => (
                  <li
                    key={index}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-xl bg-muted/50 px-3 py-2 text-xs"
                  >
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {formatLoad(step.weight, unit)} × {step.reps}
                    </span>
                    {step.breakdown && (
                      <span className="font-mono tabular-nums text-lifting-strong">
                        {step.breakdown.perSide.length === 0
                          ? "Bar only"
                          : step.breakdown.perSide
                              .map(({ plate, count }) => `${count}×${plate}`)
                              .join(" + ")}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </Collapse>
          </div>
        )}

        <Button variant="outline" className="w-full" onClick={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}

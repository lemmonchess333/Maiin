import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { useId, useState } from "react";
import { m } from "framer-motion";
import { ChevronDown, Minus } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptic } from "@/lib/haptic";
import {
  DEFAULT_BAR_KG,
  LB_BAR,
  LIGHT_BAR_KG,
  LIGHT_BAR_LB,
  addPlatePerSide,
  barbellTotalFromPlates,
  nearestPlatesInKit,
  plateKitDenominations,
  platesInKit,
  removePlatePerSide,
  type PlateBreakdown,
  type PlateCount,
} from "@/lib/plateMath";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import {
  formatLoad,
  liftUnitLabel,
  loadToKg,
  type LiftUnit,
} from "@/lib/liftLoad";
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
  /** Optional callback to apply a built or nearest-loadable weight (in kg) back to the active set. */
  onApplyWeight?: (weightKg: number) => void;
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

/** Lay out expanded per-side plates left-to-right from `startX`, with a stable
 *  per-denomination occurrence key so adding one plate slides only the new
 *  plate onto the sleeve. */
function layoutPlates(
  perSide: readonly PlateCount[],
  unit: LiftUnit,
  startX: number,
  maxSleeveRight: number
) {
  const plates: Array<{
    key: string;
    plate: number;
    idx: number;
    x: number;
    h: number;
    w: number;
    opacity: number;
  }> = [];
  let cursor = startX;
  let idx = 0;
  for (const { plate, count } of perSide) {
    const geom = plateStyle(plate, unit);
    for (let occ = 0; occ < count; occ++) {
      plates.push({
        key: `${plate}-${occ}`,
        plate,
        idx,
        x: cursor,
        ...geom,
      });
      cursor += geom.w + 3;
      idx += 1;
    }
  }
  const scaleX =
    cursor > maxSleeveRight ? (maxSleeveRight - startX) / (cursor - startX) : 1;
  return { plates, scaleX };
}

/** Half-barbell sleeve diagram showing one side's loaded plates sliding onto
 *  the sleeve in weight order (heaviest closest to the collar). */
function BarbellSleeveDiagram({
  perSide,
  unit,
  barKey,
}: {
  perSide: PlateBreakdown["perSide"];
  unit: LiftUnit;
  barKey: string;
}) {
  const reducedMotion = useReducedMotion();
  // Fit generously on the sleeve; cap visual width so extreme stacks never clip.
  const startX = 62;
  const { plates, scaleX } = layoutPlates(perSide, unit, startX, 236);

  return (
    <div
      data-testid="barbell-sleeve-diagram"
      className="flex items-center justify-center rounded-xl bg-card surface-flat px-3 py-2"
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
          key={barKey}
          transform={
            scaleX < 1
              ? `translate(${startX}, 0) scale(${scaleX}, 1) translate(${-startX}, 0)`
              : undefined
          }
        >
          {plates.map(({ key, idx, x, h, w, opacity }) => (
            <m.g
              key={key}
              initial={reducedMotion ? false : { x: 22, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : {
                      duration: DURATION_BASE,
                      delay: Math.min(idx * 0.025, 0.15),
                      ease: EASE_OUT,
                    }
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
 * Interactive plate calculator & reverse barbell builder (#985). Shows a
 * proportional barbell-sleeve diagram plus the per-side breakdown for the
 * current set's weight on a standard (20 kg / 45 lb) or lighter (15 kg /
 * 35 lb) bar, honouring `smallPlates` when enabled. Lifters can tap plates in
 * the rack to slide them onto the bar or tap loaded plate pills to pull them
 * off, then apply the resulting weight (or the nearest loadable weight when
 * off-kit) straight back into the active set. Below it, the session's own
 * warm-up sets for the exercise, each with its plates.
 */
export default function PlateCalculatorSheet({
  open,
  onClose,
  weightKg,
  smallPlates = false,
  warmups = [],
  onApplyWeight,
}: PlateCalculatorSheetProps) {
  const warmupListId = useId();
  const unit = useLiftUnit();
  const label = liftUnitLabel(unit);
  const [useLightBar, setUseLightBar] = useState(false);
  const [showWarmup, setShowWarmup] = useState(false);
  const [draft, setDraft] = useState<{
    seedWeightKg: number;
    perSide: PlateCount[];
  } | null>(null);

  const standardBar = unit === "lbs" ? LB_BAR : DEFAULT_BAR_KG;
  const lightBar = unit === "lbs" ? LIGHT_BAR_LB : LIGHT_BAR_KG;
  const bar = useLightBar ? lightBar : standardBar;
  const kitOptions = { smallPlates, barWeight: bar };
  const baseBreakdown = nearestPlatesInKit(weightKg, unit, kitOptions);
  const denominations = plateKitDenominations(unit, smallPlates);

  const activeDraft =
    draft && draft.seedWeightKg === weightKg ? draft.perSide : null;
  const isCustom = activeDraft !== null;
  const activePerSide: PlateCount[] | null = isCustom
    ? activeDraft
    : baseBreakdown
      ? baseBreakdown.perSide
      : null;

  const builtTotalUnit = isCustom
    ? barbellTotalFromPlates(bar, activeDraft)
    : null;
  const activeWeightKg =
    builtTotalUnit !== null ? loadToKg(builtTotalUnit, unit) : weightKg;

  const canApplyCustom =
    Boolean(onApplyWeight) &&
    isCustom &&
    Math.abs(activeWeightKg - weightKg) > 0.01;
  const canApplyNearest =
    Boolean(onApplyWeight) &&
    !isCustom &&
    Boolean(baseBreakdown && baseBreakdown.remainder > 0);

  const handleAddPlate = (plate: number) => {
    haptic("light");
    const seed = activePerSide ?? [];
    setDraft({
      seedWeightKg: weightKg,
      perSide: addPlatePerSide(seed, plate),
    });
  };

  const handleRemovePlate = (plate: number) => {
    haptic("light");
    const seed = activePerSide ?? [];
    setDraft({
      seedWeightKg: weightKg,
      perSide: removePlatePerSide(seed, plate),
    });
  };

  const handleClear = () => {
    haptic("light");
    setDraft({ seedWeightKg: weightKg, perSide: [] });
  };

  const handleReset = () => {
    haptic("light");
    setDraft(null);
  };

  const handleApply = (nextWeightKg: number) => {
    if (!onApplyWeight) return;
    haptic("medium");
    onApplyWeight(nextWeightKg);
    onClose();
  };

  const warmupSteps = warmups.map((set) => ({
    ...set,
    breakdown: platesInKit(set.weight, unit, kitOptions),
  }));

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={`Plate up ${formatLoad(activeWeightKg, unit)}`}
      description={`${bar} ${label} bar · per side${smallPlates ? " · small plates" : ""}`}
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4 pt-4">
        <SegmentedControl
          ariaLabel="Bar weight"
          value={useLightBar ? "light" : "standard"}
          options={[
            { value: "standard", label: `${standardBar} ${label} bar` },
            { value: "light", label: `${lightBar} ${label} bar` },
          ]}
          onChange={(value) => setUseLightBar(value === "light")}
        />

        {activePerSide !== null && (
          <BarbellSleeveDiagram
            perSide={activePerSide}
            unit={unit}
            barKey={`${bar}-${unit}-${smallPlates}`}
          />
        )}

        {activePerSide === null && (
          <p className="text-sm text-muted-foreground leading-relaxed">
            That’s below the bar ({bar} {label}). Try dumbbells, a lighter bar,
            or tap plates below to build a load.
          </p>
        )}

        {activePerSide !== null && activePerSide.length === 0 && (
          <p className="text-sm text-muted-foreground leading-relaxed">
            Just the bar.
          </p>
        )}

        {activePerSide !== null && activePerSide.length > 0 && (
          <div
            role="group"
            aria-label="Loaded plates per side"
            className="flex flex-wrap items-center gap-2"
          >
            {activePerSide.map(({ plate, count }) => (
              <Button
                key={plate}
                variant="lifting-tinted"
                size="md"
                aria-label={`Remove one ${plate} ${label} plate per side`}
                onClick={() => handleRemovePlate(plate)}
                className="min-h-11 gap-1.5 whitespace-nowrap px-3 text-sm"
              >
                {/* One run of text, so a space and not a flex gap sits
                    between the plate and its unit. */}
                <span>
                  <span>
                    {count} × {plate}
                  </span>{" "}
                  {label}
                </span>
                <Minus
                  className="size-3 shrink-0 opacity-65"
                  aria-hidden="true"
                />
              </Button>
            ))}
          </div>
        )}

        {!isCustom && baseBreakdown && baseBreakdown.remainder > 0 && (
          <p className="text-xs text-muted-foreground leading-relaxed">
            <span>{formatLoad(weightKg, unit)}</span> can’t be loaded with{" "}
            {smallPlates ? "this plate set" : "standard plates"}. Nearest:{" "}
            <span className="text-foreground">
              {baseBreakdown.loadable} {label}
            </span>
            .
          </p>
        )}

        {/* Interactive reverse plate rack: tap any plate to slide it onto each side. */}
        <div className="space-y-2 border-t border-border/50 pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">Add per side</span>
            <div className="-mr-2 -my-2 flex">
              {isCustom && (
                <Button
                  variant="ghost"
                  onClick={handleReset}
                  className="px-2 text-muted-foreground hover:text-foreground"
                >
                  Reset
                </Button>
              )}
              {activePerSide !== null && activePerSide.length > 0 && (
                <Button
                  variant="ghost"
                  onClick={handleClear}
                  className="px-2 text-muted-foreground hover:text-foreground"
                >
                  Clear bar
                </Button>
              )}
            </div>
          </div>
          <div
            role="group"
            aria-label="Add plate per side"
            className="grid grid-cols-4 gap-1.5"
          >
            {denominations.map((plate) => (
              <Button
                key={plate}
                variant="secondary"
                on="page"
                size="md"
                aria-label={`Add ${plate} ${label} plate per side`}
                onClick={() => handleAddPlate(plate)}
                className="min-h-11 px-2 text-sm"
              >
                +{plate}
              </Button>
            ))}
          </div>
        </div>

        {warmupSteps.length > 0 && (
          <div className="border-t border-border/50 pt-3 space-y-2">
            <Button
              variant="ghost"
              size="md"
              fullWidth
              aria-expanded={showWarmup}
              aria-controls={warmupListId}
              className="min-h-11 justify-between px-1 text-foreground"
              onClick={() => {
                haptic("light");
                setShowWarmup((openState) => !openState);
              }}
            >
              <span>Warm-up ramp</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
                <span>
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
                    className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-xl bg-card surface-flat px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-foreground">
                      {formatLoad(step.weight, unit)} × {step.reps}
                    </span>
                    {step.breakdown && (
                      <span className="text-lifting-strong">
                        {step.breakdown.perSide.length === 0
                          ? "Bar only"
                          : step.breakdown.perSide
                              .map(({ plate, count }) => `${count} × ${plate}`)
                              .join(" + ")}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </Collapse>
          </div>
        )}

        {canApplyCustom ? (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" on="page" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => handleApply(activeWeightKg)}
            >
              <span>
                Use <span>{formatLoad(activeWeightKg, unit)}</span>
              </span>
            </Button>
          </div>
        ) : canApplyNearest && baseBreakdown ? (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" on="page" onClick={onClose}>
              Done
            </Button>
            <Button
              variant="primary"
              onClick={() =>
                handleApply(loadToKg(baseBreakdown.loadable, unit))
              }
            >
              <span>
                Use{" "}
                <span>
                  {baseBreakdown.loadable} {label}
                </span>
              </span>
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            on="page"
            className="w-full"
            onClick={onClose}
          >
            Done
          </Button>
        )}
      </div>
    </BottomSheet>
  );
}

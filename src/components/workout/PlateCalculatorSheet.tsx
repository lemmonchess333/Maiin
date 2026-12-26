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

/** A plate from the side, in px: as tall against the others as the real one
 *  is (a 25 and a 20 are one size, a 1.25 a third of it), and wide enough
 *  for its number. */
function plateSize(plate: number, unit: LiftUnit) {
  const ratio = unit === "lbs" ? plate / 45 : plate / 25;
  if (ratio >= 0.95) return { h: 124, w: 26, disc: 48 };
  if (ratio >= 0.72) return { h: 120, w: 24, disc: 47 };
  if (ratio >= 0.5) return { h: 106, w: 22, disc: 45 };
  if (ratio >= 0.34) return { h: 90, w: 20, disc: 43 };
  if (ratio >= 0.16) return { h: 66, w: 16, disc: 41 };
  if (ratio >= 0.08) return { h: 54, w: 16, disc: 39 };
  return { h: 46, w: 16, disc: 38 };
}

const BAR_W = 360;
const BAR_H = 128;
const MID = BAR_W / 2;
/** Half the shaft between the collars, and where a sleeve starts and ends,
 *  all from the middle of the bar. */
const COLLAR = 64;
const SLEEVE = 73;
const SLEEVE_END = 178;

/** The whole bar, as it stands in the rack: both sides loaded, heaviest
 *  plate against the collar, each with its number on it. */
function LoadedBar({
  perSide,
  unit,
  barKey,
}: {
  perSide: PlateBreakdown["perSide"];
  unit: LiftUnit;
  barKey: string;
}) {
  const reducedMotion = useReducedMotion();
  const loaded: Array<{
    key: string;
    plate: number;
    x: number;
    w: number;
    h: number;
  }> = [];
  const row = perSide.flatMap(({ plate, count }) =>
    Array.from({ length: count }, (_, occ) => ({ plate, occ }))
  );
  const wide = row.reduce((sum, p) => sum + plateSize(p.plate, unit).w + 2, 0);
  // A bar too full for its sleeve draws thinner plates, never past its end.
  const squeeze = Math.min(1, (SLEEVE_END - SLEEVE - 10) / Math.max(wide, 1));
  let cursor = SLEEVE + 1;
  for (const { plate, occ } of row) {
    const size = plateSize(plate, unit);
    const w = size.w * squeeze;
    loaded.push({ key: `${plate}-${occ}`, plate, x: cursor, w, h: size.h });
    cursor += w + 2 * squeeze;
  }
  const steel = (alpha: number) => `hsl(var(--muted-foreground) / ${alpha})`;
  return (
    <svg
      data-testid="barbell-sleeve-diagram"
      aria-hidden="true"
      viewBox={`0 0 ${BAR_W} ${BAR_H}`}
      className="mx-auto block w-full max-w-[360px]"
    >
      <rect
        x={MID - COLLAR}
        y={BAR_H / 2 - 4}
        width={COLLAR * 2}
        height={8}
        fill={steel(0.5)}
      />
      {([-1, 1] as const).map((side) => {
        const at = (x: number, w: number) =>
          side === 1 ? MID + x : MID - x - w;
        return (
          <g key={side}>
            <rect
              x={at(SLEEVE, SLEEVE_END - SLEEVE)}
              y={BAR_H / 2 - 8}
              width={SLEEVE_END - SLEEVE}
              height={16}
              rx={3}
              fill={steel(0.35)}
            />
            <rect
              x={at(COLLAR, SLEEVE - COLLAR)}
              y={BAR_H / 2 - 16}
              width={SLEEVE - COLLAR}
              height={32}
              rx={2.5}
              fill={steel(0.75)}
            />
            <g key={barKey}>
              {loaded.map(({ key, plate, x, w, h }, idx) => {
                const left = at(x, w);
                const upright = w < 18;
                return (
                  <m.g
                    key={key}
                    initial={
                      reducedMotion ? false : { x: 26 * side, opacity: 0 }
                    }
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
                      x={left}
                      y={(BAR_H - h) / 2}
                      width={w}
                      height={h}
                      rx={4}
                      fill="hsl(var(--lifting-fill))"
                    />
                    {w >= 13 && (
                      <text
                        x={left + w / 2}
                        y={BAR_H / 2}
                        transform={
                          upright
                            ? `rotate(-90 ${left + w / 2} ${BAR_H / 2})`
                            : undefined
                        }
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="font-figure"
                        fontSize={upright ? 12 : 14}
                        fontWeight={700}
                        fill="#fff"
                      >
                        {plate}
                      </text>
                    )}
                  </m.g>
                );
              })}
            </g>
          </g>
        );
      })}
    </svg>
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

  /* The figure is always what the picture holds: the closest load when the
     set's own can't be made with these plates. */
  const shown =
    builtTotalUnit !== null
      ? formatLoad(activeWeightKg, unit)
      : baseBreakdown
        ? `${baseBreakdown.loadable} ${label}`
        : formatLoad(weightKg, unit);
  const [figure, figureUnit] = shown.split(" ");
  const sideTotal = (activePerSide ?? []).reduce(
    (sum, { plate, count }) => sum + plate * count,
    0
  );
  const offKit =
    !isCustom &&
    Boolean(baseBreakdown) &&
    baseBreakdown!.loadable !== parseFloat(formatLoad(weightKg, unit));
  const under = isCustom
    ? `Your set is ${formatLoad(weightKg, unit)}`
    : offKit
      ? `The closest you can load to ${formatLoad(weightKg, unit)}`
      : activePerSide && activePerSide.length > 0
        ? `${Math.round(sideTotal * 1000) / 1000} ${label} on each side`
        : null;

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Load the bar"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4 pt-3">
        <div className="space-y-3">
          <div className="text-center">
            <p>
              <span className="font-figure text-display font-bold text-foreground">
                {figure}
              </span>{" "}
              <span className="text-base text-muted-foreground">
                {figureUnit}
              </span>
            </p>
            {under && (
              <p className="mt-1 text-sm text-muted-foreground">{under}</p>
            )}
          </div>

          {activePerSide !== null && (
            <LoadedBar
              perSide={activePerSide}
              unit={unit}
              barKey={`${bar}-${unit}-${smallPlates}`}
            />
          )}
        </div>

        {activePerSide === null && (
          <p className="text-sm text-muted-foreground leading-relaxed">
            That’s below the bar ({bar} {label}). Try dumbbells, a lighter bar,
            or tap plates below to build a load.
          </p>
        )}

        {/* The rack, drawn by size: a tap puts one on each side. */}
        <div className="space-y-2">
          <div className="flex min-h-11 items-center justify-between gap-2">
            <span className="text-base font-semibold text-foreground">
              Add to both sides
            </span>
            <div className="-mr-2 flex">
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
            className="flex flex-wrap items-center justify-between gap-y-2"
          >
            {denominations.map((plate) => (
              <button
                key={plate}
                type="button"
                aria-label={`Add ${plate} ${label} plate per side`}
                onClick={() => handleAddPlate(plate)}
                style={{
                  width: plateSize(plate, unit).disc,
                  height: plateSize(plate, unit).disc,
                }}
                className="relative flex shrink-0 items-center justify-center rounded-full border-[3px] border-lifting bg-card font-figure text-micro font-bold text-foreground transition-transform before:absolute before:-inset-1.5 before:content-[''] active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                {plate}
              </button>
            ))}
          </div>
        </div>

        {activePerSide !== null && activePerSide.length > 0 && (
          <div
            role="group"
            aria-label="Loaded plates per side"
            className="flex flex-wrap items-center gap-2"
          >
            <span className="mr-1 text-sm text-muted-foreground">Take off</span>
            {activePerSide.map(({ plate, count }) => (
              <Button
                key={plate}
                variant="lifting-tinted"
                size="md"
                aria-label={`Remove one ${plate} ${label} plate per side`}
                onClick={() => handleRemovePlate(plate)}
                className="min-h-11 gap-1.5 whitespace-nowrap px-3 text-sm"
              >
                <span>{count > 1 ? `${count} × ${plate}` : plate}</span>
                <Minus
                  className="size-3 shrink-0 opacity-65"
                  aria-hidden="true"
                />
              </Button>
            ))}
          </div>
        )}

        <SegmentedControl
          ariaLabel="Bar weight"
          value={useLightBar ? "light" : "standard"}
          options={[
            { value: "standard", label: `${standardBar} ${label} bar` },
            { value: "light", label: `${lightBar} ${label} bar` },
          ]}
          onChange={(value) => setUseLightBar(value === "light")}
        />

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
      </div>
      <div className="shrink-0 border-t border-border/40 px-4 pt-3 pb-4">
        {canApplyCustom ? (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={onClose}>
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
            <Button variant="outline" onClick={onClose}>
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
          <Button variant="outline" className="w-full" onClick={onClose}>
            Done
          </Button>
        )}
      </div>
    </BottomSheet>
  );
}

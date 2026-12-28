import { useEffect, useId, useRef, useState } from "react";
import { ArrowUpDown, ChevronDown, Minus } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import IconButton from "@/components/ui/IconButton";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { RollingNumber } from "@/components/ui/RollingNumber";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import Barbell from "@/components/workout/Barbell";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { haptic } from "@/lib/haptic";
import {
  formatLoad,
  liftUnitLabel,
  loadIn,
  loadToKg,
  type LiftUnit,
} from "@/lib/liftLoad";
import { plateLook } from "@/lib/plateLook";
import {
  DEFAULT_BAR_KG,
  LB_BAR,
  LIGHT_BAR_KG,
  LIGHT_BAR_LB,
  addPlatePerSide,
  barbellTotalFromPlates,
  nearestPlatesInKit,
  plateChange,
  plateChangeText,
  plateKitDenominations,
  platesInKit,
  removePlatePerSide,
  type PlateCount,
} from "@/lib/plateMath";
import { cn } from "@/lib/utils";

/** A bar the lifter said they loaded: what is on it, not what it weighs. */
export interface LoadedBar {
  weightKg: number;
  unit: LiftUnit;
  /** The bar alone, in `unit`. */
  bar: number;
  perSide: PlateCount[];
}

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
  /** The plates the last set was done with, only where they are known: this
   *  sheet loaded them. A weight alone does not say which plates made it. */
  lastBar?: LoadedBar;
  /** The bar as the lifter leaves the sheet with it, by Use or Done. */
  onLoaded?: (bar: LoadedBar) => void;
  /** Optional callback to apply a built or nearest-loadable weight (in kg) back to the active set. */
  onApplyWeight?: (weightKg: number) => void;
}

const round = (n: number) => Math.round(n * 100) / 100;

function PlateDot({ plate, unit }: { plate: number; unit: LiftUnit }) {
  return (
    <span
      aria-hidden="true"
      data-plate-paint={plateLook(plate, unit).paint}
      className="plate-dot size-3 shrink-0 rounded-full"
    />
  );
}

/**
 * Load the bar (#985; owner, 26 December 2026, DESIGN_DECISIONS §14bd): what
 * to put on it for the current set, on a standard (20 kg / 45 lb) or lighter
 * (15 kg / 35 lb) bar, with small plates where the plan has them. The total
 * leads, with how far it is from the set's weight; then the bar, drawn as it
 * looks loaded; then the plates a side holds, a tap to take one off, and the
 * rack, a tap to add one to both sides. One button uses the weight in the
 * set, or is Done where the set already has it.
 *
 * Under them, the session's own warm-up sets for the exercise, each with its
 * plates. Opening them scrolls the total away, so it stands in the heading.
 */
export default function PlateCalculatorSheet({
  open,
  onClose,
  weightKg,
  smallPlates = false,
  warmups = [],
  lastBar,
  onLoaded,
  onApplyWeight,
}: PlateCalculatorSheetProps) {
  const warmupListId = useId();
  const unit = useLiftUnit();
  const label = liftUnitLabel(unit);
  const standardBar = unit === "lbs" ? LB_BAR : DEFAULT_BAR_KG;
  const lightBar = unit === "lbs" ? LIGHT_BAR_LB : LIGHT_BAR_KG;
  const [useLightBar, setUseLightBar] = useState(
    lastBar?.unit === unit && lastBar.bar === lightBar
  );
  const [showWarmup, setShowWarmup] = useState(false);
  const [draft, setDraft] = useState<{
    seedWeightKg: number;
    perSide: PlateCount[];
  } | null>(null);

  const bar = useLightBar ? lightBar : standardBar;
  const kitOptions = { smallPlates, barWeight: bar };
  const nearest = nearestPlatesInKit(weightKg, unit, kitOptions);
  const target = loadIn(weightKg, unit);
  const built = draft && draft.seedWeightKg === weightKg ? draft.perSide : null;
  const perSide: PlateCount[] = built ?? nearest?.perSide ?? [];
  /* A set with no weight yet is a bar to build on, not one below the bar. */
  const belowBar = built === null && nearest === null && target > 0;
  const total = belowBar ? target : barbellTotalFromPlates(bar, perSide);
  const off = target > 0 ? round(total - target) : 0;
  /* What the button would put in the set, and nothing where it has it. */
  const applies = Boolean(onApplyWeight) && !belowBar && total !== target;

  const change =
    lastBar && lastBar.unit === unit && lastBar.bar === bar && !belowBar
      ? plateChange(lastBar.perSide, perSide)
      : null;

  const setPlates = (next: PlateCount[]) => {
    // The set's own weight reached is felt over the plate going on.
    const reached =
      target > 0 &&
      barbellTotalFromPlates(bar, next) === target &&
      total !== target;
    haptic(reached ? "medium" : "light");
    setDraft({ seedWeightKg: weightKg, perSide: next });
  };

  const leave = () => {
    if (!belowBar)
      onLoaded?.({
        weightKg: applies ? loadToKg(total, unit) : weightKg,
        unit,
        bar,
        perSide,
      });
    if (applies) {
      haptic("medium");
      onApplyWeight?.(loadToKg(total, unit));
    }
    onClose();
  };

  /* The total has scrolled under the heading. Held in state, not a ref: the
     sheet's contents arrive after its first effects. */
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const [totalEl, setTotalEl] = useState<HTMLElement | null>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!body || !totalEl || typeof IntersectionObserver === "undefined")
      return;
    const observer = new IntersectionObserver(
      ([entry]) => setScrolled(!entry.isIntersecting),
      { root: body, rootMargin: "-16px 0px 0px" }
    );
    observer.observe(totalEl);
    return () => observer.disconnect();
  }, [body, totalEl]);
  /* The rows open under the fold, so the sheet follows them down: to the
     last of them, and at least to the bar, so the total goes whole into the
     heading rather than half under it. */
  const barRef = useRef<HTMLDivElement>(null);
  const warmupRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showWarmup || !body) return;
    const id = window.setTimeout(() => {
      const list = warmupRef.current;
      if (!list || !barRef.current) return;
      body.scrollTo?.({
        top: Math.max(
          barRef.current.offsetTop - body.offsetTop,
          list.offsetTop -
            body.offsetTop +
            list.offsetHeight -
            body.clientHeight
        ),
      });
    }, 260);
    return () => window.clearTimeout(id);
  }, [showWarmup, body]);

  /* The narrowest phones have no room for the word, so it is only heard. */
  const wordBar = <span className="max-[374px]:sr-only">bar</span>;
  const barName = (weight: number) => (
    <span>
      {weight} {label} {wordBar}
    </span>
  );
  const heads = belowBar
    ? "Below the bar"
    : built === null && off !== 0
      ? "Closest you can load"
      : perSide.length === 0
        ? "Just the bar"
        : "On the bar";
  const note = belowBar ? (
    <InlineNumerals>
      {`The bar alone is ${bar} ${label}. Try dumbbells, a lighter bar, or add plates.`}
    </InlineNumerals>
  ) : target === 0 ? (
    "Add plates to build your weight"
  ) : off === 0 ? (
    "Exactly your target"
  ) : (
    <>
      <span className="font-semibold text-foreground">
        <InlineNumerals>
          {`${Math.abs(off)} ${label} ${off > 0 ? "more" : "less"}`}
        </InlineNumerals>
      </span>{" "}
      <InlineNumerals>{`than your ${target} ${label} target`}</InlineNumerals>
    </>
  );

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Load the bar"
      heading={
        scrolled ? (
          <div aria-hidden="true">
            <p className="text-h3 leading-6 font-bold">
              {total}{" "}
              <span className="text-sm font-medium text-muted-foreground">
                {label}
              </span>
            </p>
            <p className="truncate text-xs leading-5 text-muted-foreground">
              {note}
            </p>
          </div>
        ) : undefined
      }
      maxHeight="max-h-[92dvh]"
    >
      <div
        ref={setBody}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 motion-safe:scroll-smooth"
      >
        <div className="text-center" aria-live="polite">
          <p className="text-sm text-muted-foreground">{heads}</p>
          <div ref={setTotalEl} className="mt-0.5">
            <p className="bar-total font-bold">
              <span className="font-figure tabular-nums">
                <RollingNumber value={total} formatted={String(total)} />
              </span>
              {/* The space is the unit's, not the figure's. */}
              <span className="text-h2 font-medium text-muted-foreground">
                {` ${label}`}
              </span>
            </p>
          </div>
          {/* Said in the heading once the total is there, so not here too. */}
          <p
            className={cn(
              "mt-1.5 text-sm text-balance text-muted-foreground",
              scrolled && "opacity-0"
            )}
          >
            {note}
          </p>
        </div>

        <div ref={barRef} className="pt-4">
          <Barbell perSide={perSide} unit={unit} />
        </div>

        {change && lastBar && (
          <Card
            size="compact"
            tone="flat"
            className="mt-4 flex items-center gap-3"
          >
            <ArrowUpDown
              aria-hidden="true"
              className="size-[20px] shrink-0 text-lifting"
            />
            <div className="min-w-0">
              <p className="text-base font-semibold">
                <InlineNumerals>
                  {plateChangeText(change, label)}
                </InlineNumerals>
              </p>
              <p className="text-xs text-muted-foreground">
                <InlineNumerals>
                  {`Since your last set, ${formatLoad(lastBar.weightKg, unit)}`}
                </InlineNumerals>
              </p>
            </div>
          </Card>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3">
          <h3 className="text-h3 font-bold">On each side</h3>
          <SegmentedControl
            size="sm"
            ariaLabel="Bar weight"
            className="max-w-full min-w-[8em] min-[375px]:min-w-[min(100%,10.75em)]"
            value={useLightBar ? "light" : "standard"}
            options={[
              { value: "standard", label: barName(standardBar) },
              { value: "light", label: barName(lightBar) },
            ]}
            onChange={(value) => setUseLightBar(value === "light")}
          />
        </div>
        {perSide.length > 0 ? (
          <div
            role="group"
            aria-label="Loaded plates per side"
            className="mt-2 flex flex-wrap gap-2"
          >
            {perSide.map(({ plate, count }) => (
              <Button
                key={plate}
                variant="secondary"
                aria-label={`Remove one ${plate} ${label} plate per side`}
                onClick={() => setPlates(removePlatePerSide(perSide, plate))}
                className="min-w-fit flex-1 basis-0 gap-1.5 rounded-full px-1.5 text-base font-bold whitespace-nowrap"
              >
                <PlateDot plate={plate} unit={unit} />
                <span>{count > 1 ? `${count} × ${plate}` : plate}</span>
                <Minus
                  className="size-[16px] shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Button>
            ))}
          </div>
        ) : (
          /* As tall as the plates it waits for, so the rack stays put. */
          <p className="mt-2 flex min-h-[44px] items-center text-sm text-muted-foreground">
            No plates yet
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3">
          <h3 className="text-h3 font-bold">Add to both sides</h3>
          <div className="-mr-2 flex">
            {built !== null && (
              <Button
                variant="ghost"
                onClick={() => {
                  haptic("light");
                  setDraft(null);
                }}
                className="px-2 text-sm text-muted-foreground hover:text-foreground"
              >
                Reset
              </Button>
            )}
            {perSide.length > 0 && (
              <Button
                variant="ghost"
                onClick={() => {
                  haptic("light");
                  setDraft({ seedWeightKg: weightKg, perSide: [] });
                }}
                className="px-2 text-sm text-muted-foreground hover:text-foreground"
              >
                <span>Clear {wordBar}</span>
              </Button>
            )}
          </div>
        </div>
        {/* In px, as controls are: seven stand in one row down to 375 wide,
            and four and three under that. */}
        <div
          role="group"
          aria-label="Add plate per side"
          className="mt-1 flex justify-between gap-y-2.5 max-[374px]:grid max-[374px]:grid-cols-4 max-[374px]:justify-items-center"
        >
          {plateKitDenominations(unit, smallPlates).map((plate) => (
            <IconButton
              key={plate}
              variant="ghost"
              data-plate-paint={plateLook(plate, unit).paint}
              aria-label={`Add ${plate} ${label} plate per side`}
              onClick={() => setPlates(addPlatePerSide(perSide, plate))}
              icon={<span>{plate}</span>}
              className="plate-ring size-[46px] shrink-0 rounded-full font-bold text-foreground"
            />
          ))}
        </div>

        {warmups.length > 0 && (
          <div ref={warmupRef} className="pt-4 pb-1">
            <Card
              size="compact"
              tone="flat"
              padded={false}
              className="px-[16px]"
            >
              <button
                type="button"
                aria-expanded={showWarmup}
                aria-controls={warmupListId}
                onClick={() => {
                  haptic("light");
                  setShowWarmup((shown) => !shown);
                }}
                className="flex min-h-[52px] w-full flex-wrap items-center gap-x-3 py-2 text-left"
              >
                <span className="min-w-0 grow basis-[min-content] text-base font-semibold">
                  Warm-up sets
                </span>
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  {warmups.length} {warmups.length === 1 ? "set" : "sets"}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "size-[18px] transition-transform duration-200 motion-reduce:transition-none",
                      showWarmup && "rotate-180"
                    )}
                  />
                </span>
              </button>
              <Collapse open={showWarmup} id={warmupListId}>
                <ol>
                  {warmups.map((set, index) => {
                    const plates = platesInKit(set.weight, unit, kitOptions);
                    return (
                      <li
                        key={index}
                        className="flex min-h-[50px] flex-wrap items-center justify-between gap-x-3 border-t border-border/50 py-1.5 text-base"
                      >
                        <span className="font-semibold">
                          <InlineNumerals>
                            {`${formatLoad(set.weight, unit)} × ${set.reps}`}
                          </InlineNumerals>
                        </span>
                        {plates &&
                          (plates.perSide.length === 0 ? (
                            <span className="text-muted-foreground">
                              Bar only
                            </span>
                          ) : (
                            <span className="flex flex-wrap items-center gap-x-2">
                              {plates.perSide.map(({ plate, count }) => (
                                <span
                                  key={plate}
                                  className="flex items-center gap-2"
                                >
                                  <PlateDot plate={plate} unit={unit} />
                                  {count > 1 ? `${count} × ${plate}` : plate}
                                </span>
                              ))}{" "}
                              each side
                            </span>
                          ))}
                      </li>
                    );
                  })}
                </ol>
              </Collapse>
            </Card>
          </div>
        )}
      </div>
      <div className="px-4 pt-3 pb-3">
        <Button variant="neutral" size="lg" fullWidth onClick={leave}>
          {applies ? `Use ${total} ${label}` : "Done"}
        </Button>
      </div>
    </BottomSheet>
  );
}

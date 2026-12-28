import { WaterIcon } from "@/components/icons/TroposIcons";
import { Suspense, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { lazyRetry } from "@/lib/lazyRetry";
import { useWaterLog } from "@/hooks/useWaterLog";
import {
  WATER_PRESETS,
  formatWaterVolume,
  splitWaterVolume,
  waterProgress,
  waterTargetWords,
} from "@/lib/waterUnits";

const WaterSizeSheet = lazyRetry(
  () => import("@/components/home/WaterSizeSheet")
);

/** How long the row offers to take the last drink back, as Home's tile
 *  does. */
const UNDO_WINDOW_MS = 4000;

/**
 * Water for the day on screen, at the foot of the Food diary (Mob2, call
 * 2): the day's total and the two everyday sizes, one tap each, with Undo
 * for a few seconds after a tap. Past days take water too, so a bottle
 * forgotten yesterday can be added from yesterday's diary. Yazio, Lifesum,
 * Cal AI and MyFitnessPal put water where food is logged.
 *
 * Home keeps its glass (Home4): this is the compact form of the same
 * reading, from the same hook and the same documents: the amount and the
 * two sizes on one line, and the bar under both (owner, 26 December 2026,
 * DESIGN_DECISIONS §14bd). The sizes are a tint of the hydration teal, as
 * on Home's empty tile: water has no Button variant of its own.
 *
 * Tapping the summary opens WaterSizeSheet so custom sizes and logged
 * drinks can be inspected or removed directly from Food too.
 *
 * The total is said against the day's target, in the tile's words ("1.5 L
 * of 2 L", "3 L · 2 L reached"; `waterTargetWords`), with a thin teal bar
 * under it that fills as the tile's glass does (`waterProgress`), full
 * once the target is met: the row is the glass laid on its side.
 */
export default function FoodWaterRow({ date }: { date: string }) {
  const {
    ml,
    target,
    loading,
    logWater,
    drinks,
    removeDrink,
    syncStatus,
    retry,
  } = useWaterLog(date);
  const [sheetOpen, setSheetOpen] = useState(false);
  /* The moment of the last add, or null; the line names the newest drink
     at render, so the line and Undo cannot name different drinks. */
  const [justLogged, setJustLogged] = useState<number | null>(null);
  const [prevDate, setPrevDate] = useState(date);
  if (prevDate !== date) {
    setPrevDate(date);
    setJustLogged(null);
    setSheetOpen(false);
  }
  useEffect(() => {
    if (justLogged === null) return;
    const id = window.setTimeout(() => setJustLogged(null), UNDO_WINDOW_MS);
    return () => window.clearTimeout(id);
  }, [justLogged]);
  const newest = drinks[0];
  const showUndo = justLogged !== null && newest !== undefined;
  const { value, unit } = splitWaterVolume(ml);
  const against = waterTargetWords(ml, target);
  /* After the amount: "of 2 L", or "· 2 L reached" once it is met. */
  const targetWords = against ? (
    <>
      {against.met && <span aria-hidden="true">{"\u00A0·"}</span>}{" "}
      <InlineNumerals>{against.words}</InlineNumerals>
    </>
  ) : (
    " logged"
  );

  return (
    <Card size="compact" tone="flat" className="space-y-3">
      <h2 className="sr-only">Water</h2>
      <div className="flex flex-wrap items-center gap-2">
        {/* The amount and its Undo share one width, so the two sizes stay
            where they are as a drink is logged and as Undo goes. */}
        <div className="flex min-w-0 grow basis-[7.5em] items-center gap-1">
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              haptic("light");
              setSheetOpen(true);
            }}
            className="flex min-h-[44px] min-w-0 grow items-center gap-2 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary active:opacity-80 transition-opacity disabled:opacity-70"
          >
            <WaterIcon
              filled
              className="size-[19px] shrink-0 text-teal"
              aria-hidden="true"
            />
            <span className="sr-only">Water</span>{" "}
            {loading ? (
              <span
                className="block h-4 w-20 rounded bg-muted motion-safe:animate-pulse"
                role="status"
                aria-label="Loading water"
              />
            ) : (
              <span
                data-water-summary=""
                className="block min-w-0 text-base leading-tight text-muted-foreground"
                aria-live="polite"
              >
                {showUndo && (
                  <span className="sr-only">
                    +{formatWaterVolume(newest.ml)} ·{" "}
                  </span>
                )}
                <span className="font-bold whitespace-nowrap text-foreground">
                  <span className="font-mono tabular-nums">{value}</span> {unit}
                </span>
                {/* Undo stands where the target does while it is offered. */}
                <span className={cn(showUndo && "sr-only")}>{targetWords}</span>
              </span>
            )}
          </button>
          {showUndo && (
            <Button
              variant="ghost"
              aria-label={`Undo ${formatWaterVolume(newest.ml)}`}
              className="px-2 text-teal"
              onClick={() => {
                haptic("light");
                removeDrink(newest.id);
                setJustLogged(null);
              }}
            >
              Undo
            </Button>
          )}
        </div>
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          {WATER_PRESETS.slice(0, 2).map((preset) => (
            <Button
              key={preset.id}
              variant="ghost"
              aria-label={`Add ${formatWaterVolume(preset.ml)}`}
              disabled={loading}
              className="gap-1 rounded-full bg-teal/15 px-3 text-teal hover:bg-teal/20"
              onClick={() => {
                if (!logWater(preset.ml)) return;
                haptic();
                setJustLogged(Date.now());
              }}
            >
              <Plus aria-hidden="true" className="size-[16px]" />
              {/* One span, as Home's: the Button's gap would split the
                  figure from its unit. */}
              <span>
                <span className="font-mono tabular-nums">
                  {splitWaterVolume(preset.ml).value}
                </span>{" "}
                {splitWaterVolume(preset.ml).unit}
              </span>
            </Button>
          ))}
        </div>
      </div>
      {/* The glass on its side: a grey track from the first paint (an
          empty day is a track at zero), teal as water is logged. The line
          above says the numbers, so the bar is not read out. */}
      <span
        data-water-bar=""
        aria-hidden="true"
        className="block h-2 overflow-hidden rounded-full bg-muted-foreground/22"
      >
        <span
          className="block h-full rounded-full bg-teal motion-safe:transition-[width] motion-safe:duration-300"
          style={{
            width: `${loading ? 0 : waterProgress(ml, target) * 100}%`,
          }}
        />
      </span>
      {syncStatus && (
        <div role="status" className="flex flex-wrap items-center gap-2">
          <p className="text-micro text-muted-foreground">{syncStatus}</p>
          <Button variant="ghost" onClick={retry}>
            Retry sync
          </Button>
        </div>
      )}
      {sheetOpen && (
        <Suspense fallback={null}>
          <WaterSizeSheet
            open={sheetOpen}
            onClose={() => setSheetOpen(false)}
            date={date}
            totalMl={ml}
            targetMl={target}
            drinks={drinks}
            onRemoveDrink={removeDrink}
            onLog={(amount) => {
              const saved = logWater(amount);
              if (saved !== false) setJustLogged(Date.now());
              return saved;
            }}
          />
        </Suspense>
      )}
    </Card>
  );
}

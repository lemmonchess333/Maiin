import { WaterIcon } from "@/components/icons/TroposIcons";
import { Suspense, useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { haptic } from "@/lib/haptic";
import { lazyRetry } from "@/lib/lazyRetry";
import { localDateString } from "@/lib/dateHelpers";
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
 * reading, from the same hook and the same documents. The sizes are the
 * hydration teal's, as on Home's tile: water has no Button variant of its
 * own, and its controls are teal-edged, unfilled.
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
  const showUndo = justLogged !== null && !!newest;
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
  const isToday = date === localDateString();

  return (
    <Card size="compact" tone="flat" className="@container space-y-2">
      <h2 className="sr-only">Water</h2>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={loading}
          onClick={() => {
            haptic("light");
            setSheetOpen(true);
          }}
          className="flex min-w-0 grow basis-[8em] min-h-[44px] items-center gap-2 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary active:opacity-80 transition-opacity disabled:opacity-70"
        >
          <WaterIcon
            filled
            className="size-4 shrink-0 text-teal"
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 block">
            <span className="flex items-center gap-0.5 text-sm font-semibold text-foreground">
              <span>Water</span>
              <ChevronRight
                className="size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
            </span>
            {loading ? (
              <span
                className="block h-4 w-12 rounded bg-muted motion-safe:animate-pulse"
                role="status"
                aria-label="Loading water"
              />
            ) : showUndo && newest ? (
              <span
                data-water-summary=""
                className="block text-xs text-foreground"
                aria-live="polite"
              >
                <span className="font-mono tabular-nums">
                  +{formatWaterVolume(newest.ml)}
                </span>{" "}
                · <span className="font-mono tabular-nums">{value}</span> {unit}
                {targetWords}
              </span>
            ) : (
              <span
                data-water-summary=""
                className="block text-xs text-muted-foreground"
                aria-live="polite"
              >
                <span className="font-mono tabular-nums">{value}</span> {unit}
                {targetWords}
              </span>
            )}
            {/* The glass on its side: a grey track from the first paint (an
                empty day is a track at zero), teal as water is logged. The
                line above says the numbers, so the bar is not read out. */}
            <span
              data-water-bar=""
              aria-hidden="true"
              className="mt-1.5 block h-1 w-full overflow-hidden rounded-full"
              style={{ background: "hsl(var(--muted-foreground) / 0.2)" }}
            >
              <span
                className="block h-full rounded-full bg-teal motion-safe:transition-[width] motion-safe:duration-300"
                style={{
                  width: `${loading ? 0 : waterProgress(ml, target) * 100}%`,
                }}
              />
            </span>
          </span>
        </button>
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          {showUndo && newest ? (
            <Button
              variant="ghost"
              aria-label={`Undo ${formatWaterVolume(newest.ml)}`}
              className="text-teal"
              onClick={() => {
                haptic("light");
                removeDrink(newest.id);
                setJustLogged(null);
              }}
            >
              Undo
            </Button>
          ) : null}
          {WATER_PRESETS.slice(0, 2).map((preset) => (
            <Button
              key={preset.id}
              variant="ghost"
              aria-label={`Add ${formatWaterVolume(preset.ml)}`}
              disabled={loading}
              className="rounded-full bg-teal/10 px-3 text-teal hover:bg-teal/15"
              onClick={() => {
                if (!logWater(preset.ml)) return;
                haptic();
                setJustLogged(Date.now());
              }}
            >
              {/* One span, as Home's: the Button's gap would split the
                  figure from its unit. */}
              <span>
                +
                <span className="font-mono tabular-nums">
                  {splitWaterVolume(preset.ml).value}
                </span>{" "}
                {splitWaterVolume(preset.ml).unit}
              </span>
            </Button>
          ))}
        </div>
      </div>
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
            title={isToday ? "Water today" : "Water"}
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

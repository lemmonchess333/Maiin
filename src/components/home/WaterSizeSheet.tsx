import { useEffect, useId, useState } from "react";
import { useWaterLog } from "@/hooks/useWaterLog";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import FoodDateBar from "@/components/food/FoodDateBar";
import DrinkGlass from "./DrinkGlass";
import { ChevronDown, Trash2 } from "lucide-react";
import { WaterIcon } from "@/components/icons/TroposIcons";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { haptic } from "@/lib/haptic";
import WaterContainerIcon, {
  type WaterContainerType,
} from "./WaterContainerIcon";
import {
  WATER_PRESETS,
  MAX_SINGLE_LOG_ML,
  formatWaterVolume,
  splitWaterVolume,
  waterProgress,
  waterTargetWords,
} from "@/lib/waterUnits";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { WaterDrink } from "@/lib/waterActions";
import {
  formatShortWeekdayDayMonth,
  formatTimeOfDay,
} from "@/utils/formatters";
import { Collapse } from "@/components/ui/Collapse";
import InlineNumerals from "@/components/ui/InlineNumerals";

const DRINKS_PREVIEW_LIMIT = 4;

interface Props {
  open: boolean;
  onClose: () => void;
  onLog: (ml: number) => void | boolean;
  /** The day's total, shown under the title. Undefined on call sites
   *  that only add (the full-width card), which then render no log. */
  totalMl?: number;
  /** Daily hydration target in ml, shown beside the day's running total. */
  targetMl?: number;
  /** The day's drinks, newest first. Each row takes back THAT drink. */
  drinks?: WaterDrink[];
  onRemoveDrink?: (id: string) => void | boolean | (() => boolean);
  /** The day the water is for ("YYYY-MM-DD"), when it is not today: the
   *  Food diary opens past days too, and the sheet names the one it adds
   *  to. */
  date?: string;
}

export default function WaterSizeSheet(props: Props) {
  return props.date ? (
    <WaterHistory {...props} date={props.date} />
  ) : (
    <WaterControls {...props} />
  );
}

// The date belongs to the sheet. Browsing it leaves the Food diary and
// Home untouched, and the opening day's read shares its existing listener.
function WaterHistory(props: Props & { date: string }) {
  const [date, setDate] = useState(props.date);
  const today = useLocalDateKey();
  const minDate = localDateString(addLocalDays(parseLocalDate(today), -90));
  const water = useWaterLog(date);
  const move = (offset: number) =>
    setDate(localDateString(addLocalDays(parseLocalDate(date), offset)));
  return (
    <WaterControls
      {...props}
      date={date}
      totalMl={water.loading ? undefined : water.ml}
      targetMl={water.target}
      drinks={water.drinks}
      onRemoveDrink={water.removeDrinkWithUndo}
      onLog={date === props.date ? props.onLog : water.logWater}
      loading={water.loading}
      header={
        <>
          <FoodDateBar
            selectedDate={date}
            isToday={date === today}
            onPrev={() => move(-1)}
            onNext={() => move(1)}
            onPick={(next) => {
              if (next >= minDate && next <= today) setDate(next);
            }}
            minDate={minDate}
            maxDate={today}
            canGoBack={date > minDate}
            canGoForward={date < today}
          />
          {water.loading && !water.syncStatus && (
            <p role="status">Loading drinks…</p>
          )}
          {water.syncStatus && (
            <p role="status">
              {water.syncStatus}{" "}
              <Button variant="ghost" onClick={water.retry}>
                Retry sync
              </Button>
            </p>
          )}
        </>
      }
    />
  );
}

function WaterControls({
  open,
  onClose,
  onLog,
  totalMl,
  targetMl,
  drinks,
  onRemoveDrink,
  date,
  header,
  loading,
}: Props & { header?: React.ReactNode; loading?: boolean }) {
  const amountId = useId();
  const [selected, setSelected] = useState<{
    date?: string;
    id: string;
  } | null>(null);
  const [removed, setRemoved] = useState<{
    undo: () => boolean;
    volume: string;
    date?: string;
    expires: number;
  } | null>(null);
  useEffect(() => {
    if (!removed) return;
    const timer = window.setTimeout(
      () => setRemoved(null),
      Math.max(0, removed.expires - Date.now())
    );
    return () => window.clearTimeout(timer);
  }, [removed]);
  const selectedId = selected && selected.date === date ? selected.id : null;
  const [customOpen, setCustomOpen] = useState(false);
  const [showAllDrinks, setShowAllDrinks] = useState(false);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const value = Number(amount);
  const valid =
    /^\d+$/.test(amount.trim()) &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= MAX_SINGLE_LOG_ML;

  function log(ml: number) {
    if (loading) return;
    if (onLog(ml) === false) {
      setError("Couldn’t save this amount. Try again.");
      return;
    }
    haptic();
    setShowAllDrinks(false);
    onClose();
  }
  /* Removal keeps the sheet OPEN, unlike a log. Taking one drink back is
     often a correction inside a longer look at the day — closing on the
     first tap would make fixing two mis-taps two trips. */
  function removeDrink(drink: WaterDrink) {
    const undo = onRemoveDrink?.(drink.id);
    if (undo === false) {
      setError("Couldn’t remove that drink. Try again.");
      return;
    }
    if (typeof undo === "function") {
      setRemoved({
        undo,
        date,
        volume: formatWaterVolume(drink.ml),
        expires: Date.now() + 4000,
      });
    }
    setSelected(null);
    setError("");
    haptic("light");
  }

  const day =
    date && date !== localDateString()
      ? formatShortWeekdayDayMonth(parseLocalDate(date))
      : null;
  const targetSummary =
    totalMl !== undefined && targetMl !== undefined
      ? waterTargetWords(totalMl, targetMl)
      : null;
  const visibleDrinks =
    drinks && !showAllDrinks && drinks.length > DRINKS_PREVIEW_LIMIT
      ? drinks.slice(0, DRINKS_PREVIEW_LIMIT)
      : drinks;
  const hasMoreDrinks = !!drinks && drinks.length > DRINKS_PREVIEW_LIMIT;

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setShowAllDrinks(false);
          onClose();
        }
      }}
      title={day ? `Water · ${day}` : "Water today"}
    >
      <div className="min-h-0 space-y-3 overflow-y-auto px-4 pt-1 pb-4">
        {header}
        {removed && (
          <div
            role="status"
            className="sticky top-0 z-10 flex flex-wrap items-center justify-between rounded-2xl border border-teal/40 bg-card px-3 text-sm"
          >
            <span>
              {removed.volume} removed
              {removed.date
                ? " · " +
                  formatShortWeekdayDayMonth(parseLocalDate(removed.date))
                : ""}
            </span>
            <Button
              variant="ghost"
              onClick={() => {
                if (Date.now() >= removed.expires) {
                  setRemoved(null);
                  return;
                }
                if (!removed.undo()) {
                  setError("Couldn’t undo. Try again.");
                  return;
                }
                haptic("light");
                setError("");
                setRemoved(null);
              }}
            >
              Undo
            </Button>
          </div>
        )}
        {/* The day's running total and how far to the target, over the
            sizes that change it. The tile carries this figure too, but the
            sheet covers the tile the moment it opens — without it you are
            adding to a number you can no longer see. */}
        {totalMl !== undefined && (
          <>
            <div className="flex flex-wrap items-center gap-4">
              {drinks && targetMl !== undefined && (
                <DrinkGlass
                  drinks={drinks}
                  total={totalMl}
                  target={targetMl}
                  selected={selectedId}
                  onSelect={(id) => {
                    setSelected({ date, id });
                    setShowAllDrinks(true);
                    haptic("select");
                  }}
                />
              )}
              <p
                aria-live="polite"
                className="min-w-0 flex-1 basis-[7rem] text-3xl font-bold leading-none text-foreground"
              >
                <span className="font-figure tabular-nums">
                  {splitWaterVolume(totalMl).value}
                </span>{" "}
                <span className="text-base font-medium text-muted-foreground">
                  {splitWaterVolume(totalMl).unit}
                  {targetSummary ? (
                    <>
                      {targetSummary.met && <span aria-hidden="true"> ·</span>}{" "}
                      <InlineNumerals>{targetSummary.words}</InlineNumerals>
                    </>
                  ) : (
                    " today"
                  )}
                </span>
              </p>
            </div>
            {targetMl !== undefined && (
              <span
                data-water-bar=""
                aria-hidden="true"
                className="block h-2.5 overflow-hidden rounded-full bg-muted-foreground/22"
              >
                <span
                  className="block h-full rounded-full bg-teal motion-safe:transition-[width] motion-safe:duration-300"
                  style={{
                    width: `${waterProgress(totalMl, targetMl) * 100}%`,
                  }}
                />
              </span>
            )}
          </>
        )}
        <div className="grid grid-cols-3 gap-2.5 pt-1">
          {WATER_PRESETS.map((preset, i) => (
            <Button
              key={preset.id}
              variant="secondary"
              disabled={loading}
              onClick={() => log(preset.ml)}
              aria-label={`Add ${preset.ml} ml ${preset.label.toLowerCase()}`}
              className="h-auto min-h-[92px] flex-col justify-end gap-1.5 rounded-xl px-1 py-3 text-teal"
            >
              {/* Each container a step taller than the one before it. */}
              <WaterContainerIcon
                type={preset.id as WaterContainerType}
                size={[30, 34, 38][i] ?? 34}
              />
              <span className="text-center text-base leading-tight font-bold text-foreground">
                <span className="font-mono tabular-nums">{preset.ml}</span>{" "}
                <span className="text-xs font-medium text-muted-foreground">
                  ml
                </span>
              </span>
            </Button>
          ))}
        </div>
        <div>
          <Button
            variant="ghost"
            fullWidth
            aria-expanded={customOpen}
            aria-controls={`${amountId}-custom`}
            className="justify-between px-0 hover:bg-transparent"
            onClick={() => setCustomOpen((current) => !current)}
            rightIcon={
              <ChevronDown
                className={`size-[20px] text-muted-foreground motion-safe:transition-transform duration-200 ${customOpen ? "rotate-180" : ""}`}
              />
            }
          >
            Other amount
          </Button>
          <Collapse open={customOpen}>
            <form
              id={`${amountId}-custom`}
              className="pt-2 space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (valid) log(value);
              }}
            >
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <label htmlFor={amountId} className="sr-only">
                    Amount (ml)
                  </label>
                  <input
                    id={amountId}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_SINGLE_LOG_ML}
                    placeholder="Amount"
                    value={amount}
                    onChange={(event) => {
                      setAmount(event.target.value);
                      setError("");
                    }}
                    className="ds-input px-4 pr-12 font-mono tabular-nums"
                    aria-invalid={!!amount && !valid}
                    aria-describedby={
                      amount && !valid ? `${amountId}-error` : undefined
                    }
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
                  >
                    ml
                  </span>
                </div>
                <Button
                  type="submit"
                  disabled={!valid || loading}
                  className="min-h-12 px-5"
                >
                  Add
                </Button>
              </div>
              {amount && !valid && (
                <p
                  id={`${amountId}-error`}
                  role="alert"
                  className="text-sm text-destructive-strong"
                >
                  Enter a whole amount from 1 to {MAX_SINGLE_LOG_ML} ml.
                </p>
              )}
            </form>
          </Collapse>
        </div>
        {/* The day's log. Each drink is its own record in the water
            document (`waterReceipts`), so a row takes back exactly the
            drink it names — the machinery for that (`undoOf`) was
            written with the queue and never surfaced, and the only way
            back was a row that subtracted an abstract amount. It also
            answers "what have I drunk today?", which no surface did.

            Newest first: the thing you are most likely correcting is
            the thing you just logged. Entries written before receipts
            carried a time still list; they show no time rather than
            being dropped. */}
        {visibleDrinks && visibleDrinks.length > 0 && onRemoveDrink && (
          <div className="border-t border-border/50 pt-4">
            <h3 className="text-base font-bold">
              {day ? `Drinks on ${day}` : "Today’s drinks"}
            </h3>
            <ul>
              {visibleDrinks.map((drink) => (
                <li
                  key={drink.id}
                  className={
                    "row-divider flex min-h-[52px] items-center gap-3 [--row-end:0px] " +
                    (selectedId === drink.id ? "rounded-xl bg-teal/15" : "")
                  }
                >
                  <Button
                    variant="ghost"
                    className="h-auto min-w-0 flex-1 justify-start gap-2 px-1.5 text-left whitespace-normal"
                    aria-pressed={selectedId === drink.id}
                    onClick={() => {
                      setSelected({ date, id: drink.id });
                      haptic("select");
                    }}
                  >
                    <WaterIcon
                      filled
                      aria-hidden="true"
                      className="size-[18px] shrink-0 text-teal"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-mono text-base font-semibold tabular-nums text-foreground">
                        {formatWaterVolume(drink.ml)}
                      </span>
                      {drink.at !== undefined && (
                        <span className="ml-2 font-mono text-sm tabular-nums text-muted-foreground">
                          {formatTimeOfDay(new Date(drink.at))}
                        </span>
                      )}
                    </span>
                  </Button>
                  <IconButton
                    aria-label={`Remove ${formatWaterVolume(drink.ml)}${
                      drink.at !== undefined
                        ? ` logged at ${formatTimeOfDay(new Date(drink.at))}`
                        : ""
                    }`}
                    onClick={() => removeDrink(drink)}
                    variant="ghost"
                    className="-mr-[12px] text-muted-foreground hover:text-destructive-strong hover:bg-destructive/10"
                    icon={<Trash2 className="size-[19px]" />}
                  />
                </li>
              ))}
            </ul>
            {hasMoreDrinks && drinks && (
              <Button
                variant="ghost"
                size="md"
                fullWidth
                className="text-muted-foreground"
                onClick={() => setShowAllDrinks((v) => !v)}
              >
                {showAllDrinks
                  ? "Show fewer"
                  : `Show all ${drinks.length} drinks`}
              </Button>
            )}
          </div>
        )}
        {drinks && !drinks.length && !loading && totalMl === 0 && (
          <p className="text-sm text-muted-foreground">
            No drinks logged{day ? " on " + day : " today"}.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive-strong">
            {error}
          </p>
        )}
      </div>
    </BottomSheet>
  );
}

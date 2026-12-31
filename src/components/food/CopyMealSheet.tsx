import { useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import type { Meal } from "@/hooks/useMeals";
import { useEffectiveTargets } from "@/hooks/useEffectiveTargets";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import BottomSheet from "@/components/ui/BottomSheet";
import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select";
import { SHEET_TILE } from "@/components/ui/buttonClasses";
import { copyDestinations } from "@/lib/copyDays";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
import { foodArtKindFor, foodArtUrl } from "@/lib/foodArt";
import { haptic } from "@/lib/haptic";
import { copySelectedMeals, type MealCopySelection } from "@/lib/mealCopy";
import { notifyMealsLogged } from "@/lib/mealEntry";
import { sumMealTotals } from "@/lib/mealTotals";
import { useFoodPhotoUrls } from "@/hooks/useFoodPhotoUrls";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import { MEAL_LABELS, type MealKey } from "./mealConstants";

/** A photo or a typed meal can contain several foods in one entry. A
 * single-food row keeps the diary's exact totals, including manual edits. */
function selectableFoods(meal: Meal): Meal[] {
  if ((meal.items?.length ?? 0) <= 1) return [meal];
  return meal.items.map((item) => ({
    id: meal.id,
    date: meal.date,
    createdAt: meal.createdAt,
    confidence: meal.confidence,
    revisionCount: meal.revisionCount,
    meal: meal.meal,
    foodName: item.name,
    items: [item],
    totalCalories: item.calories,
    totalProtein: item.protein,
    totalCarbs: item.carbs,
    totalFat: item.fat,
    totalFiber: item.fiber,
    totalSugar: item.sugar,
    totalSodium: item.sodium,
    totalMicros: item.micros,
  }));
}

const dayLabel = (key: string) =>
  formatShortWeekdayDayMonth(parseLocalDate(key));

interface Props {
  uid: string;
  sourceDate: string;
  slot: MealKey;
  sources: Meal[];
  today: string;
  minDate: string;
  budgetFor: (
    date: string,
    accepted: string[]
  ) => { eaten: number; target?: number | null };
  onClose: () => void;
}

export default function CopyMealSheet({
  uid,
  sourceDate,
  slot,
  sources,
  today,
  minDate,
  budgetFor,
  onClose,
}: Props) {
  const sourceIds = useMemo(() => sources.map((meal) => meal.id), [sources]);
  const local = useFoodPhotoUrls(sourceIds);
  const photo = sourceIds.map((id) => local[id]).find(Boolean);
  const days = copyDestinations(today, minDate).filter(
    (day) => day.key !== sourceDate
  );
  const [date, setDate] = useState(days[0]?.key ?? "");
  const [rows] = useState<MealCopySelection[]>(() =>
    sources.flatMap(selectableFoods).map((source) => ({
      source,
      multiplier: 1,
      destinationId: crypto.randomUUID(),
    }))
  );
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [accepted, setAccepted] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [stagger, setStagger] = useState(false);
  const busy = useRef(false);
  const reduced = useReducedMotion();
  const chosen = rows.filter((row) => selected.has(row.destinationId));
  const remaining = chosen.filter(
    (row) => !accepted.includes(row.destinationId)
  );
  const totals = sumMealTotals(remaining.map((row) => row.source));
  const destination = useMemo(() => parseLocalDate(date), [date]);
  const liveTarget = useEffectiveTargets(destination).finalTarget;
  const budget = budgetFor(date, accepted);
  const target = date === today ? liveTarget : (budget.target ?? liveTarget);
  // Count successful writes once, even before their snapshots reach the diary.
  const eaten =
    budget.eaten +
    sumMealTotals(
      chosen
        .filter((row) => accepted.includes(row.destinationId))
        .map((row) => row.source)
    ).calories;
  const after = eaten + totals.calories;
  const scale = Math.max(1, after, target);
  const all = selected.size === rows.length;
  const locked = saving || accepted.length > 0;
  const outdated =
    !days.some((day) => day.key === date) ||
    remaining.some(
      ({ source }) =>
        !sources.some(
          (current) =>
            current.id === source.id &&
            current.date === sourceDate &&
            (current.revisionCount ?? 0) === (source.revisionCount ?? 0)
        )
    );
  const title = MEAL_LABELS[slot];
  const finish = (ids: string[]) => {
    if (ids.length)
      notifyMealsLogged(
        uid,
        ids,
        `Copied ${ids.length} ${ids.length === 1 ? "item" : "items"} to ${dayLabel(date)}`,
        { path: "copy" }
      );
    onClose();
  };

  async function save() {
    if (busy.current || !remaining.length || outdated) return;
    // Recheck at the tap. The destination is a fixed date, even if the
    // local date rolls over during an interrupted copy.
    if (localDateString() !== today) {
      setFailed(true);
      return;
    }
    busy.current = true;
    setSaving(true);
    setFailed(false);
    try {
      const result = await copySelectedMeals(uid, date, remaining);
      const ids = [...accepted, ...result.created.map((entry) => entry.id)];
      setAccepted(ids);
      if (result.error !== null) {
        setFailed(true);
        haptic("error");
      } else finish(ids);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <BottomSheet
      open
      title={"Copy " + title.toLowerCase()}
      dismissible={!saving}
      onOpenChange={(open) => {
        if (!open && !busy.current) finish(accepted);
      }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 space-y-3">
        {photo && (
          <img
            alt=""
            src={photo}
            className="w-full aspect-[3/1] rounded-2xl object-cover"
          />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <p className="grow text-sm text-muted-foreground">
            From{" "}
            <strong className="block text-foreground">
              {dayLabel(sourceDate)}
            </strong>
          </p>
          <label className="min-w-0 flex-1 basis-[10em] text-sm text-muted-foreground">
            Copy to
            <Select
              aria-label="Copy to"
              value={date}
              disabled={locked}
              onChange={(e) => {
                setDate(e.target.value);
                setFailed(false);
              }}
            >
              {days.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.key === today ? "Today · " : ""}
                  {dayLabel(d.key)}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between">
          <h3 className="font-semibold">
            {selected.size} of {rows.length} selected
          </h3>
          <Button
            variant="ghost"
            disabled={locked}
            onClick={() => {
              setStagger(!all);
              setSelected(new Set(all ? [] : rows.map((r) => r.destinationId)));
              setFailed(false);
              haptic("select");
            }}
          >
            {all ? "Clear all" : "Select all"}
          </Button>
        </div>
        <div className={SHEET_TILE + " rounded-2xl px-3"}>
          {rows.map(({ source, destinationId: id }, i) => {
            const checked = selected.has(id);
            const done = accepted.includes(id);
            return (
              <Button
                key={id}
                variant="ghost"
                fullWidth
                disabled={locked}
                aria-pressed={checked}
                className="min-h-[68px] h-auto gap-3 justify-start px-0 py-2 text-start whitespace-normal"
                onClick={() => {
                  setStagger(false);
                  const next = new Set(selected);
                  if (checked) next.delete(id);
                  else next.add(id);
                  setSelected(next);
                  setFailed(false);
                  haptic("select");
                }}
              >
                <img
                  alt=""
                  src={foodArtUrl(foodArtKindFor([source.foodName]))}
                  className="size-[40px] shrink-0 object-contain"
                />
                <span className="min-w-0 flex-1 break-words">
                  <span className="block font-semibold">{source.foodName}</span>{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    {[
                      source.items?.[0]?.portionSize,
                      formatCalories(source.totalCalories) + " " + CALORIE_UNIT,
                      done ? "Copied" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={
                    "flex size-[24px] shrink-0 items-center justify-center rounded-full border " +
                    (checked
                      ? "bg-nutrition-fill text-white border-transparent"
                      : "border-muted-foreground")
                  }
                >
                  <Check
                    className={
                      "size-[16px] motion-safe:transition-transform " +
                      (checked ? "scale-100" : "scale-0")
                    }
                    style={{
                      transitionDelay:
                        stagger && !reduced
                          ? (i * 0.46) / Math.max(1, rows.length - 1) + "s"
                          : undefined,
                    }}
                  />
                </span>
              </Button>
            );
          })}
        </div>
        <div
          className={SHEET_TILE + " space-y-2 rounded-2xl p-4"}
          aria-live="polite"
        >
          <p className="font-mono font-bold tabular-nums">
            +{formatCalories(totals.calories)} {CALORIE_UNIT} ·{" "}
            {Math.round(totals.protein * 10) / 10} g protein
          </p>
          <div
            className="flex h-2.5 rounded-full bg-muted-foreground/20 overflow-hidden"
            aria-hidden="true"
          >
            <span
              className="bg-nutrition-fill"
              style={{ width: (100 * eaten) / scale + "%" }}
            />
            <span
              className="bg-nutrition-fill/50 motion-safe:transition-[width] motion-safe:duration-[320ms]"
              style={{ width: (100 * totals.calories) / scale + "%" }}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            {dayLabel(date)} · {formatCalories(after)}
            {target > 0 && (
              <>
                {" "}
                of {formatCalories(target)} {CALORIE_UNIT} ·{" "}
                {formatCalories(Math.abs(target - after))}{" "}
                {after > target ? "over" : "left"}
              </>
            )}
          </p>
        </div>
        {outdated ? (
          <p role="alert">
            Your diary changed. Close and choose the meal again.
          </p>
        ) : (
          failed && (
            <p role="alert">
              {accepted.length
                ? `${accepted.length} copied. Try again for the remaining ${remaining.length}.`
                : "Couldn’t copy this meal. Check the date and try again."}
            </p>
          )
        )}
      </div>
      <div className="border-t border-border/50 px-4 py-3">
        <Button
          variant="nutrition"
          fullWidth
          className="min-h-[56px] rounded-full"
          loading={saving}
          disabled={!remaining.length || outdated}
          onClick={() => void save()}
        >
          {failed
            ? "Try again"
            : !remaining.length
              ? "Choose items"
              : "Log " +
                remaining.length +
                (remaining.length === 1 ? " item" : " items")}
        </Button>
      </div>
    </BottomSheet>
  );
}

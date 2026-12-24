import { useId, useRef, useState } from "react";
import type { Meal } from "@/hooks/useMeals";
import BottomSheet from "@/components/ui/BottomSheet";
import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select";
import { haptic } from "@/lib/haptic";
import { mealSlotFor } from "@/lib/mealSlots";
import {
  mealCopyPayload,
  parseCopyPortion,
  type MealCopyResult,
  type MealCopySelection,
} from "@/lib/mealCopy";
import { copyDestinations } from "@/lib/copyDays";
import PortionFigures from "@/components/nutrition/PortionFigures";
import FigureField from "./FigureField";
import { MEAL_LABELS } from "./mealConstants";

interface Props {
  /** The row's entries: one, or each repeat of a row of repeats. */
  sources: readonly Meal[];
  todayKey: string;
  minDate: string;
  onClose: () => void;
  onSave: (
    date: string,
    selections: readonly MealCopySelection[]
  ) => Promise<MealCopyResult>;
}

/**
 * Log an entry again on another day, from any day the diary shows: the
 * row's sheet opens this, and it copies what the row holds to the chosen
 * day at the chosen portion, in the entry's own meal slot. MacroFactor
 * and Yazio copy a row to a day; Tropos copied only yesterday into
 * today's empty slots. It is a copy of a logged entry, not a saved meal
 * (Food6 declined templates).
 */
export default function CopyEntrySheet({
  sources,
  todayKey,
  minDate,
  onClose,
  onSave,
}: Props) {
  const id = useId();
  const days = copyDestinations(todayKey, minDate);
  const [date, setDate] = useState(days[0]?.key ?? todayKey);
  const [amount, setAmount] = useState("1");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /* One destination id per entry for the life of the sheet, so a retry
     after a failed save cannot log the same copy twice. */
  const [destinationIds] = useState(() =>
    sources.map(() => crypto.randomUUID())
  );
  const pending = useRef(false);
  const multiplier = parseCopyPortion(amount);
  const first = sources[0];
  /* What the day will gain, whole and at the portion typed. */
  const figures =
    multiplier === null
      ? null
      : sources
          .map((source) => mealCopyPayload(source, multiplier, date))
          .reduce(
            (sum, copy) => ({
              calories: sum.calories + copy.totalCalories,
              protein: sum.protein + copy.totalProtein,
              carbs: sum.carbs + copy.totalCarbs,
              fat: sum.fat + copy.totalFat,
            }),
            { calories: 0, protein: 0, carbs: 0, fat: 0 }
          );
  const dayLabel = days.find((d) => d.key === date)?.label ?? "Today";
  /* "Today" and "Yesterday" start an option in the list and stand mid-line
     on the button; a dated day ("Mon 26 Oct") keeps its capital. */
  const dayInLine = /\d/.test(dayLabel) ? dayLabel : dayLabel.toLowerCase();

  const save = async () => {
    if (multiplier === null || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    haptic("light");
    try {
      const result = await onSave(
        date,
        sources.map((source, i) => ({
          source,
          multiplier,
          destinationId: destinationIds[i],
        }))
      );
      if (result.error === null) onClose();
      else
        setError(
          result.created.length > 0
            ? "Some of it was saved. Try again for the rest."
            : "Couldn’t save this copy. Try again."
        );
    } catch {
      setError("Couldn’t save this copy. Try again.");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  if (!first) return null;

  return (
    <BottomSheet
      open
      title="Copy to another day"
      description={first.foodName}
      dismissible={!saving}
      onOpenChange={(open) => {
        if (!open && !pending.current) onClose();
      }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 space-y-3">
        <PortionFigures figures={figures} />
        <label
          htmlFor={`${id}-day`}
          className="block text-sm text-muted-foreground"
        >
          Day
        </label>
        <Select
          id={`${id}-day`}
          value={date}
          disabled={saving}
          onChange={(event) => setDate(event.target.value)}
        >
          {days.map((day) => (
            <option key={day.key} value={day.key}>
              {day.label}
            </option>
          ))}
        </Select>
        <FigureField
          id={`${id}-portion`}
          type="text"
          large
          label="Portion"
          unit="×"
          value={amount}
          invalid={multiplier === null}
          describedBy={multiplier === null ? `${id}-error` : `${id}-about`}
          disabled={saving}
          onChange={setAmount}
        />
        {multiplier === null && (
          <p
            id={`${id}-error`}
            role="alert"
            className="text-sm text-destructive-strong"
          >
            Enter a portion greater than 0 and no more than 20.
          </p>
        )}
        <p id={`${id}-about`} className="text-xs text-muted-foreground">
          1 copies the amount logged. It goes into{" "}
          {MEAL_LABELS[mealSlotFor(first)].toLowerCase()} on that day.
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive-strong">
            {error}
          </p>
        )}
      </div>
      <div className="shrink-0 border-t border-border/50 px-4 py-3">
        {/* Logging food is the food orange wherever it happens
            (DESIGN_GUIDE §14i). */}
        <Button
          variant="nutrition"
          fullWidth
          loading={saving}
          disabled={multiplier === null}
          onClick={() => void save()}
        >
          {`Log to ${dayInLine}`}
        </Button>
      </div>
    </BottomSheet>
  );
}

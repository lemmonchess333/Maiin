/**
 * When a reminder comes, opened from its row in Notifications (owner, 26
 * December 2026, DESIGN_DECISIONS §14ba). The times stood in the page
 * itself, four rows of them under Meals, and the reminder under them moved
 * down as each was turned on; the row now says its times and this changes
 * them. They can be changed while the phone is holding reminders back: the
 * time is the person's, whatever the phone allows today.
 *
 * A meal has a switch of its own beside its time, off for the meal nobody
 * wants a nudge about. The workout and the streak have only the time, since
 * their one switch is on the row.
 */
import type { ReactNode } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import Select from "@/components/ui/Select";
import { Toggle } from "@/components/ui/Toggle";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import type { MealReminders } from "@/hooks/useMealReminders";
import { haptic } from "@/lib/haptic";
import { STREAK_REMINDER_HOURS } from "@/lib/reminderChoices";

/** A time beside what it is for: as wide as the time, and round, as every
 *  control on these pages is. */
const TIME_FIELD =
  "ds-input w-auto min-w-0 max-w-full rounded-full! px-[16px] font-semibold tabular-nums";

const MEALS = ["breakfast", "lunch", "dinner"] as const;
type Meal = (typeof MEALS)[number];

interface SheetProps {
  open: boolean;
  /** The settings are still being read or saved. */
  disabled: boolean;
  onClose: () => void;
}

function Sheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={title}
    >
      <div className="overflow-y-auto px-[16px] pt-2 pb-6">
        <SettingsGroup>{children}</SettingsGroup>
      </div>
    </BottomSheet>
  );
}

export function MealTimesSheet({
  meals,
  onChange,
  disabled,
  ...sheet
}: SheetProps & {
  meals: MealReminders;
  onChange: (meal: Meal, next: { enabled: boolean; time: string }) => void;
}) {
  return (
    <Sheet title="Meals" {...sheet}>
      {MEALS.map((meal) => (
        <SettingsRow
          key={meal}
          label={meal[0].toUpperCase() + meal.slice(1)}
          trailing={
            <span className="flex max-w-full min-w-0 flex-wrap items-center justify-end gap-3">
              <input
                type="time"
                aria-label={`${meal} reminder time`}
                value={meals[meal].time}
                onChange={(e) =>
                  onChange(meal, { ...meals[meal], time: e.target.value })
                }
                className={TIME_FIELD}
                disabled={disabled || !meals[meal].enabled}
              />
              <Toggle
                checked={meals[meal].enabled}
                label={`${meal} reminder`}
                disabled={disabled}
                onChange={() => {
                  haptic("light");
                  onChange(meal, {
                    ...meals[meal],
                    enabled: !meals[meal].enabled,
                  });
                }}
              />
            </span>
          }
        />
      ))}
    </Sheet>
  );
}

export function WorkoutTimeSheet({
  time,
  onChange,
  disabled,
  ...sheet
}: SheetProps & {
  time: string;
  onChange: (time: string) => void;
}) {
  return (
    <Sheet title="Workouts" {...sheet}>
      <SettingsRow
        label="On training days"
        trailing={
          <input
            type="time"
            aria-label="Workout reminder time"
            disabled={disabled}
            value={time}
            onChange={(e) => onChange(e.target.value)}
            className={TIME_FIELD}
          />
        }
      />
    </Sheet>
  );
}

/** Whole hours, 08:00 to 21:00: the same time by either channel
 *  (`STREAK_REMINDER_HOURS`). */
export function StreakTimeSheet({
  time,
  onChange,
  disabled,
  ...sheet
}: SheetProps & {
  time: string;
  onChange: (time: string) => void;
}) {
  return (
    <Sheet title="Streak" {...sheet}>
      <SettingsRow
        label="If you haven’t logged by"
        trailing={
          <Select
            aria-label="Streak reminder time"
            value={time}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            className="w-auto min-w-0 max-w-full"
            fieldClassName="rounded-full! pl-[16px] pr-[40px] font-figure text-base font-semibold tabular-nums"
          >
            {STREAK_REMINDER_HOURS.map((hour) => {
              const at = `${String(hour).padStart(2, "0")}:00`;
              return (
                <option key={at} value={at}>
                  {at}
                </option>
              );
            })}
          </Select>
        }
      />
    </Sheet>
  );
}

/**
 * Setup's question about the days that usually suit someone (Eng1 call 2,
 * 28 November 2026): one screen, "Lay it out for me" the default answer.
 * Picking days lays the week on them (`weekScheduleOnDays`); the week
 * preview under it shows the result. Runna, Garmin and Kiprun ask the days
 * (`docs/training-deep-dive-2026-11/market-running.md`).
 */
import Button from "@/components/ui/Button";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { DAY_LABELS } from "@/lib/scheduleUtils";
import { weekPosition } from "@/lib/dateHelpers";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { USUAL_DAYS_COPY } from "@/lib/usualDaysCopy";

/** The usual-days answer: null is "Lay it out for me". */
export type UsualDays = number[] | null;

const WEEK = [0, 1, 2, 3, 4, 5, 6].sort(
  (a, b) => weekPosition(a) - weekPosition(b)
);

export default function UsualDaysQuestion({
  days,
  onChange,
  fewest,
}: {
  days: UsualDays;
  onChange: (days: UsualDays) => void;
  /** The fewest days the week fits on (`fewestDaysFor`). */
  fewest: number;
}) {
  const picking = days !== null;
  const toggle = (day: number) => {
    haptic("select");
    const now = days ?? [];
    onChange(
      now.includes(day)
        ? now.filter((d) => d !== day)
        : [...now, day].sort((a, b) => a - b)
    );
  };
  return (
    <section className="space-y-3" aria-label={USUAL_DAYS_COPY.title}>
      <div>
        <p className="text-sm font-semibold text-foreground">
          {USUAL_DAYS_COPY.title}
        </p>
        {picking && (
          <p className="text-xs text-muted-foreground">
            {USUAL_DAYS_COPY.hint}
          </p>
        )}
      </div>
      <SegmentedControl<"auto" | "pick">
        ariaLabel={USUAL_DAYS_COPY.title}
        value={picking ? "pick" : "auto"}
        options={[
          { value: "auto", label: USUAL_DAYS_COPY.layItOut },
          { value: "pick", label: USUAL_DAYS_COPY.pick },
        ]}
        onChange={(choice) => onChange(choice === "pick" ? (days ?? []) : null)}
        layout="fill-wrap"
      />
      {picking && (
        <div className="grid grid-cols-7 gap-1">
          {WEEK.map((day) => {
            const on = days.includes(day);
            return (
              <Button
                key={day}
                variant="secondary"
                aria-pressed={on}
                aria-label={DAY_LABELS[day]}
                onClick={() => toggle(day)}
                className={cn(
                  "@container w-full min-w-0 min-h-[44px] px-0 text-micro",
                  on &&
                    "bg-segment-selected text-segment-selected-foreground hover:bg-segment-selected/90 border-transparent"
                )}
              >
                <span className="@max-[2.75em]:hidden">{DAY_LABELS[day]}</span>
                <span
                  className="hidden @max-[2.75em]:inline"
                  aria-hidden="true"
                >
                  {DAY_LABELS[day].charAt(0)}
                </span>
              </Button>
            );
          })}
        </div>
      )}
      {picking && days.length < fewest && (
        <p className="text-sm text-muted-foreground" role="status">
          {USUAL_DAYS_COPY.fewest(fewest)}
        </p>
      )}
    </section>
  );
}

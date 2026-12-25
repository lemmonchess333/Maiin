import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { buttonClasses } from "@/components/ui/buttonClasses";
import { workoutTitle, type Workout } from "@/hooks/useWorkouts";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatDayMonthYear } from "@/utils/formatters";
import { Collapse } from "@/components/ui/Collapse";
import { haptic } from "@/lib/haptic";

/** Reuses History's complete subscription; opening records adds no list query. */
export default function WorkoutHistoryList({
  workouts,
}: {
  workouts: Workout[];
}) {
  const [open, setOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(10);
  const listId = useId();
  if (workouts.length === 0) return null;

  return (
    <div className="mt-3 overflow-hidden rounded-xl bg-card py-1.5 surface-flat">
      <Button
        variant="ghost"
        fullWidth
        className="justify-between"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          haptic("light");
          setOpen(!open);
        }}
        rightIcon={
          <ChevronRight
            className={`size-4 motion-safe:transition-transform duration-200 ${open ? "rotate-90" : ""}`}
          />
        }
      >
        Saved workouts
      </Button>
      <Collapse open={open} id={listId}>
        <p className="px-[16px] py-2 text-sm text-muted-foreground">
          All dates · {workouts.length}{" "}
          {workouts.length === 1 ? "session" : "sessions"}
        </p>
        <ul>
          {workouts.slice(0, visibleCount).map((workout) => (
            <li
              key={workout.id}
              className="ds-cv-history-row row-divider [--row-start:16px]"
            >
              <Link
                to={`/workout/${encodeURIComponent(workout.id)}`}
                className={buttonClasses({
                  variant: "ghost",
                  className:
                    "w-full h-auto min-h-[44px] justify-between gap-3 py-3",
                })}
              >
                <span className="min-w-0 text-left">
                  <span className="block text-base font-semibold">
                    {workoutTitle(workout)}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {formatDayMonthYear(parseLocalDate(workout.date))}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
              </Link>
            </li>
          ))}
        </ul>
        {visibleCount < workouts.length && (
          <Button
            variant="ghost"
            fullWidth
            onClick={() => {
              haptic("light");
              setVisibleCount((count) => count + 10);
            }}
          >
            Show more workouts
          </Button>
        )}
      </Collapse>
    </div>
  );
}

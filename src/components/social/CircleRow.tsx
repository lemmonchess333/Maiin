import { useId, type ReactNode } from "react";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { CircleSummary } from "@/features/goalSpace/useGoalSpaces";
import { PRESS_BUTTON } from "@/components/ui/buttonClasses";
import { cn } from "@/lib/utils";

/** A Circle row's next step, or one already taken: it says so and does
 *  nothing more. */
interface CircleStep {
  label: string;
  icon: ReactNode;
  done?: boolean;
}

/**
 * One of the person's Circles on Together, as a compact row: the faces of
 * the people in it, the Circle's name with one line under it, and the one
 * next step beside it ("Invite someone" while the owner is its only member,
 * a cheer once there is someone to cheer). The name opens the Circle's
 * sheet. The step is a quiet text button, so a list of Circles does not
 * read as a stack of calls to action, and it takes its Circle's name as its
 * description, since every row's step can read the same.
 *
 * `week` is the Circle's week on one line under the row. `children` sits
 * under that, for a decision the Circle is waiting on (its target date has
 * passed).
 */
export default function CircleRow({
  circle,
  title,
  meta,
  faces,
  week,
  onOpen,
  action,
  onAction,
  children,
}: {
  circle: CircleSummary;
  title: ReactNode;
  /** The line under the title, cut short rather than wrapped; none for a
   *  Circle of one with no date. */
  meta?: ReactNode;
  /** The people in it; a plain mark when it is the person alone. */
  faces?: ReactNode;
  week?: ReactNode;
  /** Opens the Circle's sheet. */
  onOpen: (circle: CircleSummary) => unknown;
  action?: CircleStep;
  onAction?: (circle: CircleSummary) => void;
  children?: ReactNode;
}) {
  const titleId = useId();
  return (
    /* 16px in at the left, where the card's other rows start. The step has
       12px of its own at the right. */
    <li className="py-3 pr-3 pl-4 space-y-3">
      {/* The step drops under the name, at the right, once the name would
          be narrower than 10em beside it (larger text on a narrow phone). */}
      <div className="flex flex-wrap items-center justify-end gap-x-[8px] gap-y-1">
        <button
          type="button"
          onClick={() => void onOpen(circle)}
          className={cn(
            "min-w-[min(10em,100%)] flex-1 min-h-[44px] flex items-center gap-[12px] text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
            PRESS_BUTTON
          )}
        >
          {faces ?? (
            <Users
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground"
            />
          )}
          <span className="min-w-0 flex-1">
            <span
              id={titleId}
              className="block text-sm font-semibold text-foreground leading-snug truncate"
            >
              {title}
            </span>
            {meta && (
              <span className="block text-xs text-muted-foreground leading-snug truncate">
                {meta}
              </span>
            )}
          </span>
        </button>
        {action && (
          <Button
            variant="ghost"
            className={cn(
              "shrink-0 px-[12px]",
              action.done ? "text-muted-foreground" : "text-primary-strong"
            )}
            leftIcon={action.icon}
            aria-describedby={titleId}
            aria-disabled={action.done || undefined}
            onClick={() => {
              if (!action.done) onAction?.(circle);
            }}
          >
            {action.label}
          </Button>
        )}
      </div>
      {week && <div className="flex items-center gap-3">{week}</div>}
      {children}
    </li>
  );
}

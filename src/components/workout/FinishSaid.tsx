import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One line on a finish page saying what just happened to the session:
 * "Intervals ticked off", "Shared with your followers" (owner, 26 December
 * 2026, DESIGN_DECISIONS §14bc). It comes up where the answer was given,
 * with its way back at its end where there is one. The caller holds the
 * live region: one that arrives with its words already in it is often not
 * read out.
 */
export default function FinishSaid({
  icon: Icon,
  done = false,
  action,
  children,
}: {
  icon: LucideIcon;
  /** It is in: its mark is green. */
  done?: boolean;
  /** Its way back, "Undo". */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      data-finish-said
      className="mx-auto flex min-h-[44px] w-fit max-w-full items-center rounded-3xl bg-card chip-edge"
    >
      <p className="flex min-w-0 items-center gap-2 px-4 py-2 text-base font-semibold leading-snug">
        <Icon
          aria-hidden="true"
          strokeWidth={2.6}
          className={cn(
            "size-[18px] shrink-0",
            done ? "text-success-strong" : "text-muted-foreground"
          )}
        />
        <span className="min-w-0">{children}</span>
      </p>
      {action}
    </div>
  );
}

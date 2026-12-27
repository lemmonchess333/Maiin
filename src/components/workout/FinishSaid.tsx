import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One line on a finish page saying what just happened to the session:
 * "Intervals ticked off", "Shared with your followers" (owner, 26 December
 * 2026, DESIGN_DECISIONS §14bc). It comes up where the answer was given,
 * with its way back at its end where there is one.
 *
 * It is read out as it changes. A live region that arrives with its words
 * already in it often is not, so a caller either holds one round it or
 * (`status`) keeps this mounted, `look="hidden"` while it has nothing to
 * say and `"note"` for a line that needs no pill.
 */
export default function FinishSaid({
  icon: Icon,
  done = false,
  action,
  status = false,
  look = "pill",
  children,
}: {
  icon: LucideIcon;
  /** It is in: its mark is green. */
  done?: boolean;
  /** Its way back, "Undo". */
  action?: ReactNode;
  status?: boolean;
  look?: "pill" | "note" | "hidden";
  children: ReactNode;
}) {
  const pill = look === "pill";
  return (
    <div
      data-finish-said={pill || undefined}
      className={cn(
        pill &&
          "mx-auto flex min-h-[44px] w-fit max-w-full flex-wrap items-center justify-center rounded-3xl bg-card chip-edge",
        look === "hidden" && "sr-only"
      )}
    >
      <p
        role={status ? "status" : undefined}
        className={
          pill
            ? "flex min-w-0 items-center gap-2 px-4 py-2 text-base font-semibold leading-snug"
            : "text-center text-sm text-muted-foreground"
        }
      >
        {pill && (
          <Icon
            aria-hidden="true"
            strokeWidth={2.6}
            className={cn(
              "size-[18px] shrink-0",
              done ? "text-success-strong" : "text-muted-foreground"
            )}
          />
        )}
        <span className="min-w-0">{children}</span>
      </p>
      {pill && action && (
        <div className="flex items-center self-stretch border-l border-border">
          {action}
        </div>
      )}
    </div>
  );
}

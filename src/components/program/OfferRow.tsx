import type { ReactNode } from "react";
import { ChevronRight, Feather } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

/**
 * An offer about the week on Train: one white row with the feather, what is
 * offered and a chevron. The row opens a sheet that gives the reason and
 * the choices.
 *
 * It was a tinted card with the reason, a button and a cross, 130 px tall
 * between the day's session and its exercises, and in the light theme the
 * tint made the most colourful thing under the photograph an offer most
 * people pass. The words and both answers are the sheet's now.
 */
export default function OfferRow({
  title,
  sport,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  sport: "lift" | "run";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The sheet: the reason, then the choices. */
  children: ReactNode;
}) {
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          haptic("light");
          onOpenChange(true);
        }}
        className="flex min-h-[52px] w-full items-center gap-3 rounded-xl bg-card px-[12px] py-[8px] text-left surface-flat transition-[transform,background-color] active:scale-[0.98] active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Feather
          aria-hidden="true"
          className={cn(
            "size-5 shrink-0",
            sport === "run" ? "text-running-strong" : "text-lifting-strong"
          )}
        />
        <span className="min-w-0 flex-1 text-sm font-semibold text-foreground">
          {title}
        </span>
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
      </button>
      <BottomSheet open={open} onOpenChange={onOpenChange} title={title}>
        <div className="space-y-4 overflow-y-auto px-4 pb-4 pt-4">
          {children}
        </div>
      </BottomSheet>
    </>
  );
}

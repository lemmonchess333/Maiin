import { useId, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import Collapse from "@/components/ui/Collapse";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

/**
 * Fitness and form behind a row, as "Score details" is under the same
 * card: the chart is for the reader who wants it, and open on the page it
 * was the third chart in a row of the same training.
 */
export default function TrainingLoadFold({
  open,
  onToggle,
  children,
}: {
  open: boolean;
  onToggle: (open: boolean) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          haptic("light");
          onToggle(!open);
        }}
        aria-expanded={open}
        aria-controls={id}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-sm font-semibold text-foreground transition-colors hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        Fitness and form
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-4 text-muted-foreground transition-transform duration-200",
            open && "rotate-180"
          )}
        />
      </button>
      <Collapse open={open} id={id} className="pt-1">
        {children}
      </Collapse>
    </div>
  );
}

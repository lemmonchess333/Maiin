import { Check } from "lucide-react";
import Button from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

export default function OptionCard({
  selected,
  onSelect,
  icon,
  label,
  desc,
  disabled,
  tone = "lifting",
}: {
  selected: boolean;
  onSelect: () => void;
  /** Omitted where no picture helps (the limitations step). */
  icon?: React.ReactNode;
  label: string;
  desc?: string;
  disabled?: boolean;
  tone?: "lifting" | "running";
}) {
  // The card is a container so its picture can give way at larger text:
  // under 15em the 3rem drawing left a word like "Experienced" no room,
  // and a single word cannot wrap. Wide-first, so a browser without
  // container queries keeps the designed card. Its padding and the tick's
  // slot are px, as an iOS cell's insets are, so they leave the words the
  // room that larger text needs.
  return (
    <div className="@container">
      <Button
        variant="outline"
        fullWidth
        onClick={() => {
          haptic("select");
          onSelect();
        }}
        disabled={disabled}
        aria-pressed={selected}
        className={cn(
          "h-auto justify-start gap-3 p-[16px] rounded-2xl text-left whitespace-normal",
          selected
            ? tone === "running"
              ? "bg-card border-running ring-1 ring-running"
              : "bg-card border-primary ring-1 ring-primary"
            : "bg-card surface-flat dark:border-transparent"
        )}
      >
        {icon && (
          <span
            className={cn(
              "shrink-0 @max-[15em]:hidden",
              tone === "running" ? "text-running-strong" : "text-lifting-strong"
            )}
            aria-hidden="true"
          >
            {icon}
          </span>
        )}
        {/* A word wider than the card (larger text on a narrow phone)
          hyphenates rather than running out of it. */}
        <span className="flex-1 min-w-0 break-words hyphens-auto">
          <span className="block text-base font-semibold">{label}</span>
          {desc && (
            <span className="block mt-1 text-sm font-normal text-muted-foreground">
              {desc}
            </span>
          )}
        </span>
        <span className="w-[16px] shrink-0" aria-hidden="true">
          {selected && (
            <Check
              className={cn(
                "size-[16px]",
                tone === "running"
                  ? "text-running-strong"
                  : "text-lifting-strong"
              )}
            />
          )}
        </span>
      </Button>
    </div>
  );
}

import Button from "@/components/ui/Button";
import OptionMark from "@/components/ui/OptionMark";
import { optionTile } from "@/components/ui/buttonClasses";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

export default function OptionCard({
  selected,
  onSelect,
  icon,
  label,
  desc,
  disabled,
}: {
  selected: boolean;
  onSelect: () => void;
  /** Omitted where no picture helps (the limitations step). */
  icon?: React.ReactNode;
  label: string;
  desc?: string;
  disabled?: boolean;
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
        variant="ghost"
        fullWidth
        onClick={() => {
          haptic("select");
          onSelect();
        }}
        disabled={disabled}
        aria-pressed={selected}
        className={cn(
          "h-auto justify-start gap-3 p-[16px] rounded-2xl text-left whitespace-normal hover:bg-card",
          optionTile(selected, "page")
        )}
      >
        {icon && (
          <span className="shrink-0 @max-[15em]:hidden" aria-hidden="true">
            {icon}
          </span>
        )}
        {/* A word wider than the card (larger text on a narrow phone)
          hyphenates rather than running out of it. */}
        <span className="flex-1 min-w-0 break-words @max-[15em]:hyphens-auto">
          <span className="block text-base font-semibold">{label}</span>
          {desc && (
            <span className="block mt-1 text-sm font-normal text-muted-foreground">
              {desc}
            </span>
          )}
        </span>
        <OptionMark picked={selected} />
      </Button>
    </div>
  );
}

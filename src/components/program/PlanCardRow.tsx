import { ChevronRight, type LucideIcon } from "lucide-react";
import { haptic } from "@/lib/haptic";

/** One quiet row inside a run plan's card: a muted fill, an icon, the words
 *  and a chevron, 44px tall. For the card's ways out to somewhere else,
 *  which must not compete with the session card's one filled button.
 *  Its icons and spaces are px, so at large text the room goes to the words. */
export default function PlanCardRow({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        haptic("light");
        onClick();
      }}
      className="w-full min-h-[44px] flex items-center justify-between gap-[8px] rounded-xl bg-muted/60 px-[14px] py-[10px] text-left text-sm font-medium text-foreground active:scale-[0.97] transition-transform"
    >
      <span className="flex items-center gap-[8px] min-w-0">
        <Icon
          className="size-[16px] shrink-0 text-muted-foreground"
          aria-hidden
        />
        <span className="min-w-0 break-words">{label}</span>
      </span>
      <ChevronRight
        className="size-[16px] shrink-0 text-muted-foreground"
        aria-hidden
      />
    </button>
  );
}

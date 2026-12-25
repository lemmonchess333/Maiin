import { ChevronRight, type LucideIcon } from "lucide-react";
import { haptic } from "@/lib/haptic";

/** One quiet row across a run plan's card: an icon, the words and a chevron,
 *  52px tall, with a hairline between two. For the card's ways out to
 *  somewhere else, which must not compete with the session card's one filled
 *  button. It takes the card's own padding, so the card puts its rows in a
 *  `-mx-4` box. */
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
      className="row-divider [--row-start:48px] flex w-full min-h-[52px] items-center justify-between gap-2 px-4 py-2 text-left text-base font-medium text-foreground active:bg-muted transition-colors"
    >
      <span className="flex items-center gap-3 min-w-0">
        <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 break-words">{label}</span>
      </span>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden
      />
    </button>
  );
}

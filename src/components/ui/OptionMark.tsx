/**
 * The mark beside one option in a list of choices: an empty ring, or a
 * filled disc with a tick once it is picked. One part, so "picked" looks
 * the same in setup, in a sheet and in Settings; the tile it sits in is
 * `optionTile` in `buttonClasses.ts`.
 *
 * It is drawn, not announced: the option itself is the `radio` or
 * `checkbox`, and says whether it is picked.
 */
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface OptionMarkProps {
  picked: boolean;
  className?: string;
}

function OptionMark({ picked, className }: OptionMarkProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-[22px] shrink-0 items-center justify-center rounded-full",
        picked
          ? "bg-primary text-primary-foreground"
          : "border-[1.5px] border-control-edge dark:border-muted-foreground/70",
        className
      )}
    >
      {picked && <Check className="size-[12px]" strokeWidth={3} />}
    </span>
  );
}

export { OptionMark };
export default OptionMark;

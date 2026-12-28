import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./Button";

/**
 * The word at the foot of a cut list that opens the rest of it in place:
 * "Show all 13 muscles", then "Show fewer". It stands on the card's left
 * edge, under the rows it adds to, with a chevron that turns, and says what
 * it counts. Four lists wrote it four ways, centred, bare or underlined.
 *
 * A link to another page is not one of these: it takes `SectionHeading`'s
 * action.
 */
export default function ShowAll({
  open,
  onToggle,
  count,
  noun,
  controls,
}: {
  open: boolean;
  onToggle: () => void;
  count: number;
  /** What the count is of, plural: "muscles". */
  noun: string;
  /** The id of what it opens, where that has one. */
  controls?: string;
}) {
  return (
    <Button
      variant="ghost"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      rightIcon={
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-4 transition-transform duration-200 motion-reduce:transition-none",
            open && "rotate-180"
          )}
        />
      }
      className="-ml-[16px] mt-1 self-start font-semibold"
    >
      {open ? "Show fewer" : `Show all ${count} ${noun}`}
    </Button>
  );
}

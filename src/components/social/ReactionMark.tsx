import { Check, Megaphone } from "lucide-react";
import { PropsIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import "./reactions.css";

/** Rays are a short acknowledgement of a tap. Success still depends on
 * the caller's write, including when it takes longer than the animation. */
function Rays({ cheer = false }: { cheer?: boolean }) {
  return (
    <span aria-hidden className="reaction-rays">
      {(cheer ? [1, 34, 67] : [-92, -58, -24, 10, 44, 78]).map((angle) => (
        <span key={angle} style={{ transform: `rotate(${angle}deg)` }} />
      ))}
    </span>
  );
}

export function CheerMark({
  done,
  active,
}: {
  done: boolean;
  active: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex size-[19px] shrink-0",
        active && "reaction-cheer",
        done && "reaction-sent"
      )}
    >
      {(!done || active) && (
        <Megaphone className="absolute inset-0 size-full reaction-megaphone" />
      )}
      {active && <Rays cheer />}
      {done && <Check className="size-full reaction-tick" />}
    </span>
  );
}

export default function ReactionMark({
  filled,
  active,
  confirmed,
  className = "size-[22px]",
}: {
  filled: boolean;
  active: boolean;
  confirmed?: boolean;
  /** The hand's size: a feed card's, unless its row draws smaller icons. */
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className="relative inline-flex items-center justify-center"
    >
      {active && (
        <>
          <span
            data-props-halo=""
            className="pointer-events-none absolute inset-0 rounded-full border-2 border-foreground ds-props-halo"
          />
          <Rays />
        </>
      )}
      <PropsIcon
        filled={filled}
        className={cn(
          className,
          filled ? "text-foreground" : "text-muted-foreground",
          active && "ds-props-pop reaction-hand"
        )}
      />
      {confirmed && (
        <Check
          strokeWidth={3}
          className="absolute -bottom-1 -right-1 size-3.5 rounded-full bg-card text-[var(--ds-dial-done)]"
        />
      )}
    </span>
  );
}

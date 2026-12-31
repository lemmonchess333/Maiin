/**
 * An icon on a small tinted disc: the mark that opens a settings row and
 * heads an attention card (owner, 26 December 2026, DESIGN_DECISIONS
 * §14ba: "small tinted circles, restrained colours").
 *
 * The tint says what the row is about and nothing else: coral a run, purple
 * a lift or the streak, orange food, teal the body and water, amber
 * something waiting, green something done. A row with no domain (a bell, a
 * ruler, an account) is `plain`. Never a tint for decoration: a page of
 * six colours says as little as a page of none.
 *
 * The wash is the identity at 10 to 15% and the mark is its AA text step, so it
 * reads at 3:1 or more on the disc in both themes (`tokenContrast.test.ts`).
 * Sized in px, as a control is: the words beside it grow, it does not.
 */
import type { ComponentType, SVGProps } from "react";
import { cn } from "@/lib/utils";

export type IconTone =
  "plain" | "running" | "lifting" | "nutrition" | "body" | "waiting" | "done";

const TONES: Record<IconTone, string> = {
  plain: "bg-muted text-foreground chip-edge",
  running: "bg-running/15 text-running-strong",
  lifting: "bg-lifting/15 text-lifting-strong",
  nutrition: "bg-nutrition/15 text-nutrition-strong",
  body: "bg-teal/15 text-teal",
  waiting: "bg-warning/10 text-warning-strong",
  done: "bg-success/12 text-success-strong",
};

const SIZES = {
  small: { disc: "size-[28px]", icon: "size-[15px]" },
  row: { disc: "size-[40px]", icon: "size-[20px]" },
  lead: { disc: "size-[48px]", icon: "size-[23px]" },
} as const;

export interface TintedIconProps {
  /** A lucide icon, or one of ours (`TroposIcons`). */
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  tone?: IconTone;
  /** `row` 40px, beside a row's words; `lead` 48px, heading a card;
   *  `small` 28px, beside a word or two in a line of them. */
  size?: keyof typeof SIZES;
  className?: string;
}

export default function TintedIcon({
  icon: Icon,
  tone = "plain",
  size = "row",
  className,
}: TintedIconProps) {
  return (
    <span
      aria-hidden="true"
      data-tone={tone}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full",
        SIZES[size].disc,
        TONES[tone],
        className
      )}
    >
      <Icon className={SIZES[size].icon} />
    </span>
  );
}

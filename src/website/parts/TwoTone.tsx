import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const SIZES = {
  body: "",
  lede: "site-lede",
  big: "site-two-tone--big",
} as const;

/**
 * A sentence whose first clause is ink and whose rest is grey: the site's
 * way of saying several things in a row, in place of a list of ticks.
 */
export default function TwoTone({
  lead,
  children,
  size = "lede",
  className,
}: {
  lead: ReactNode;
  children?: ReactNode;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <p className={cn("site-two-tone", SIZES[size], className)}>
      <b>{lead}</b>
      {children && <> {children}</>}
    </p>
  );
}

import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** A plain row of a Circle sheet's upkeep plate. The whole row is the
 *  control, which no Button is. */
export default function CircleSheetRow({
  className,
  ...props
}: ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "flex min-h-[48px] w-full items-center text-left text-sm font-medium text-foreground transition-colors hover:text-foreground/80",
        className
      )}
      {...props}
    />
  );
}

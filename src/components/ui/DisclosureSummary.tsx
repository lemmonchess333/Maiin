/**
 * The row that opens a `<details>`: its words at the left and the app's own
 * chevron at the right edge, turning over as it opens. The browser's marker
 * is a black triangle in its own face, the one shape on a screen Tropos did
 * not draw. The `<details>` around it needs the `group` class.
 */
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export default function DisclosureSummary({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <summary
      className={cn(
        "flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden",
        className
      )}
    >
      <span className="min-w-0 break-words">{children}</span>
      <ChevronDown
        className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-out group-open:rotate-180 motion-reduce:transition-none"
        aria-hidden="true"
      />
    </summary>
  );
}

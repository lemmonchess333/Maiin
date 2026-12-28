import type { ReactNode } from "react";
import { clsx } from "clsx";
import { useInBrowser } from "@/website/parts/useInBrowser";

/**
 * The card a calculator works on. Its HTML is a worked example, so it says
 * something before a script arrives; until one does, its boxes and buttons
 * rest, and a browser without one is told why.
 */
export default function ToolCard({
  label,
  children,
  className,
}: {
  /** What the group of boxes is, read out: "Pace calculator". */
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const works = useInBrowser();
  return (
    <div className={clsx("tool-card", className)}>
      <noscript>
        <p className="tool-note mb-4">
          <b>This is a worked example.</b> The calculator needs JavaScript to
          work out yours.
        </p>
      </noscript>
      <fieldset disabled={!works}>
        <legend className="sr-only">{label}</legend>
        {children}
      </fieldset>
    </div>
  );
}

import type { ReactNode } from "react";
import { useFocusTrap } from "@/hooks/useFocusTrap";

/**
 * A recap opened over the page that offered it (`RecapStory`): a modal
 * screen, so focus goes to its heading and comes back to its row. The
 * weekly review is the same story on a page of its own.
 */
export default function RecapOverlay({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  const trap = useFocusTrap<HTMLDivElement>(true, "heading");
  return (
    <div
      ref={trap}
      role="dialog"
      aria-modal="true"
      aria-label={name}
      tabIndex={-1}
      className="fixed inset-0 z-50"
    >
      {children}
    </div>
  );
}

import type { ReactNode } from "react";

/**
 * A recap slide's way on, docked to its foot: a slide taller than the
 * screen scrolls under it, as the finish screens keep Share and Done in
 * reach, and on one that fits it simply ends the column. It sticks past
 * the slide's 20px foot padding (`-bottom-5`), which sticky positioning
 * keeps clear, so nothing shows beneath it.
 */
export default function SlideFoot({ children }: { children: ReactNode }) {
  return (
    <div
      data-slide-foot
      className="sticky -bottom-5 z-10 -mx-4 -mb-5 mt-auto space-y-3 border-t border-border/35 bg-background px-4 pt-4 pb-5"
    >
      {children}
    </div>
  );
}

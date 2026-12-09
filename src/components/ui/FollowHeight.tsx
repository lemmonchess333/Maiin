import { EASE_OUT } from "@/lib/motion";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { m } from "framer-motion";
import { cn } from "@/lib/utils";

/* Moving on the screen, so the strong ease-out at a section's 200ms
   (`Collapse`), a little longer for the larger steps a day's card makes. */
const FOLLOW = { duration: 0.24, ease: EASE_OUT } as const;

/**
 * A box whose content changes in place, a day's card for another day's,
 * and whose height follows it: what is below moves the difference over
 * 240 ms instead of in one frame. A day's card on Train's Run tab is 100
 * px taller on a run day than on a lift day, and the race plan's card
 * under it leapt by that much at every tap of the week; Home's day peek
 * the same (the owner's recording, 1 December 2026).
 *
 * The first height is drawn as it is; only a change moves. Clipped only
 * while it moves, so a still box draws its children's shadows and focus
 * rings past its edge, as `Collapse` is. Without ResizeObserver (tests),
 * and under Reduce Motion (`MotionConfig` settles the height), the box is
 * simply its content's height.
 */
export default function FollowHeight({
  className,
  children,
}: {
  /** On the content: its spacing and layout. */
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");
  useLayoutEffect(() => {
    const el = content.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let last: number | null = null;
    const observer = new ResizeObserver(() => {
      const next = el.offsetHeight;
      if (next === last) return;
      // The first reading is the height already drawn; nothing moves.
      if (last !== null && box.current) box.current.style.overflow = "hidden";
      last = next;
      setHeight(next);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <m.div
      ref={box}
      initial={false}
      animate={{ height }}
      transition={FOLLOW}
      onAnimationComplete={() => {
        if (box.current) box.current.style.overflow = "";
      }}
    >
      <div ref={content} className={cn("flow-root", className)}>
        {children}
      </div>
    </m.div>
  );
}

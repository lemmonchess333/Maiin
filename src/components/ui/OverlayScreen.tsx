/**
 * A whole screen opened over the one that asked for it: Forgot password
 * over the sign-in form, Your streak over Home. For something with its own
 * page of content and no address of its own; a group of controls is a
 * `BottomSheet`, a question a `Dialog`.
 *
 * It is a modal dialog: focus goes in and comes back, Escape and Android's
 * back close it, and the page behind does not scroll.
 *
 * To leave the way it came, a host inside `AnimatePresence` passes what
 * `usePresence` tells it (`leaving`, `onLeft`). It is not asked for here:
 * sign-in opens on this screen's frame, and the animation library would
 * come with it (`eagerGraph.test.ts`).
 */
import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useBackDismiss } from "@/lib/backDismiss";
import { isCovered } from "@/lib/focusPlace";
import { cn } from "@/lib/utils";

/** The exit's length, `.overlay-screen-out`'s in animations.css. */
const OUT_MS = 180;

export default function OverlayScreen({
  labelledBy,
  onClose,
  lit = false,
  leaving = false,
  onLeft,
  className,
  children,
}: {
  /** The id of the heading that names it. */
  labelledBy: string;
  onClose: () => void;
  /** The app's lilac behind its top (`page-light`, DESIGN_GUIDE §4). */
  lit?: boolean;
  /** On its way out: it slides away, then calls `onLeft`. */
  leaving?: boolean;
  onLeft?: (() => void) | null;
  className?: string;
  children: ReactNode;
}) {
  const present = !leaving;
  const reduced = useReducedMotion();
  const trap = useFocusTrap<HTMLDivElement>(present, "overlay");
  useBackDismiss(present, onClose);
  const escape = useEffectEvent(onClose);
  useEffect(() => {
    if (!present) return;
    const onKey = (e: KeyboardEvent) => {
      // The key is for whatever is open over this screen, if anything is.
      if (e.key === "Escape" && !isCovered(trap.current)) escape();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [present, trap]);
  const left = useRef(onLeft);
  useEffect(() => {
    left.current = onLeft;
  });
  useEffect(() => {
    if (present) return;
    const timer = setTimeout(() => left.current?.(), reduced ? 0 : OUT_MS);
    return () => clearTimeout(timer);
  }, [present, reduced]);

  return createPortal(
    <div
      ref={trap}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      tabIndex={-1}
      className={cn(
        "fixed inset-0 z-50 overflow-y-auto bg-background text-foreground outline-none",
        present ? "overlay-screen" : "overlay-screen-out pointer-events-none",
        className
      )}
    >
      {lit && <span aria-hidden="true" className="page-light" />}
      {children}
    </div>,
    document.body
  );
}

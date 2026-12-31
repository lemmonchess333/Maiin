/**
 * Tropos design-system Dialog primitive.
 *
 * Sprint 3 — single source of truth for centred modal dialogs.
 * Replaces ~7 hand-rolled centred-modal shapes across the app
 * (ReportModal, ProModal, the RunBottomSheet stop-confirm,
 * account-delete confirms, etc.) that each implemented
 * slightly different focus traps, escape handlers, scroll locks,
 * backdrop dismissals, and aria wiring. Many missed one or more —
 * notably the RunBottomSheet stop-confirm had no focus trap and no
 * escape handler at all.
 *
 * The primitive bundles the full a11y contract for a modal:
 *   - role="dialog" + aria-modal="true" (override role="alertdialog"
 *     for confirmation dialogs)
 *   - aria-labelledby wired to the title (when title is provided)
 *   - aria-describedby wired to the description (when description
 *     is provided)
 *   - Focus trap via useFocusTrap (Tab + Shift+Tab wrap, focus
 *     restored to the previously-focused element on close). Words
 *     taller than the screen open at their first line, not at the
 *     buttons under them
 *   - Escape key dismisses (closeOnEscape, default true)
 *   - Backdrop click dismisses (closeOnBackdrop, default true)
 *   - Body scroll locked while open (set body overflow=hidden,
 *     restored on close)
 *   - Optional X close button top-right (aria-label "Close")
 *   - Enter/exit fade+scale animation via Framer Motion, respecting
 *     the app's MotionConfig reducedMotion="user" setting
 *
 * Sizes (max width):
 *   - sm   320px — the ConfirmDialog footprint. Default.
 *   - md   440px — for forms / longer copy.
 *   - lg   560px — for richer content (the route planner).
 *
 * The children render in the body area; callers compose their own
 * footer (typically two Button primitives in a flex row). This is
 * deliberately NOT prescriptive about button layout because the
 * existing call sites vary (one button, two buttons, three
 * buttons with one demoted to a text link, etc.).
 */
import { useEffect, useEffectEvent, useId } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { AnimatePresence, m } from "framer-motion";
import { X } from "lucide-react";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useBackDismiss } from "@/lib/backDismiss";
import { isCovered } from "@/lib/focusPlace";
import {
  DURATION_FAST,
  EASE_OUT,
  EASE_DRAWER,
  SPRING_SNAP,
} from "@/lib/motion";
import { cn } from "@/lib/utils";

export type DialogSize = "sm" | "md" | "lg";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** Rendered as the styled heading at the top of the dialog AND
   *  wired up to aria-labelledby. Omit only when the children
   *  already render a heading and you pass aria-labelledby manually
   *  via the labelledBy prop. */
  title?: string;
  /** Rendered as a muted paragraph below the title AND wired up to
   *  aria-describedby. */
  description?: string;
  /** Override aria-labelledby (use when title is rendered inside
   *  children for custom styling). */
  labelledBy?: string;
  size?: DialogSize;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  /** Render a top-right X close button. Default false — most
   *  dialogs have an explicit Cancel action in their footer. */
  closeButton?: boolean;
  /** Set role="alertdialog" instead of role="dialog". Use for
   *  confirmations that REQUIRE user response before continuing. */
  role?: "dialog" | "alertdialog";
  /** Optional className applied to the content panel (e.g. for
   *  bespoke max-height / dark-surface overrides). */
  className?: string;
  /** Optional className applied to the backdrop overlay — typically a
   *  z-index override (e.g. `z-[60]`) so the dialog can nest ABOVE a
   *  sheet/drawer that already occupies the default z-50 layer. Pair
   *  with a matching z override on `className` for the panel. */
  overlayClassName?: string;
  /** A full-screen panel can reveal from the measured bounds of its trigger. */
  revealFrom?: string;
  /** Surface tone. "dark" forces a dark panel + light title/description text
   *  regardless of app theme — for always-dark surfaces like the run flow.
   *  Default "light" (bg-card, themed text). */
  tone?: "light" | "dark";
  /** Panel position. "bottom" anchors the panel near the bottom on mobile
   *  (thumb-reachable) and centres it on desktop; "center" is always centred.
   *  Default "center". */
  position?: "center" | "bottom";
  children: ReactNode;
}

const SIZE_CLASSES: Record<DialogSize, string> = {
  sm: "w-[min(345px,calc(100vw-48px))]",
  md: "w-[min(440px,calc(100vw-32px))]",
  lg: "w-[min(560px,calc(100vw-32px))]",
};

const POSITION_CLASSES: Record<"center" | "bottom", string> = {
  center: "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
  bottom:
    "left-1/2 -translate-x-1/2 bottom-[calc(1rem+var(--safe-bottom))] sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2",
};

/* "dark" is a raised panel on the media stage — fixed in both themes, like
   the stage itself — for dialogs that sit over the always-dark run HUD. */
const TONE_PANEL: Record<"light" | "dark", string> = {
  light: "bg-card dark:border dark:border-border",
  dark: "bg-stage-raised border border-white/10",
};

export function Dialog({
  open,
  onClose,
  title,
  description,
  labelledBy,
  size = "sm",
  closeOnBackdrop = true,
  closeOnEscape = true,
  closeButton = false,
  role = "dialog",
  className,
  overlayClassName,
  revealFrom,
  tone = "light",
  position = "center",
  children,
}: DialogProps) {
  const generatedTitleId = useId();
  const generatedDescId = useId();
  const titleId = title ? generatedTitleId : labelledBy;
  const descId = description ? generatedDescId : undefined;
  const reducedMotion = useReducedMotion();
  const keyboardInset = useKeyboardInset(open);

  // Device/browser BACK closes the dialog when Escape would (back ≈ escape);
  // a forced-choice dialog (closeOnEscape=false) traps back instead of letting
  // it navigate the page away. See lib/backDismiss.ts.
  useBackDismiss(open, () => {
    if (closeOnEscape) onClose();
  });

  const ref = useFocusTrap<HTMLDivElement>(open, "read");

  // Escape handler. `onClose` wrapped in useEffectEvent so the
  // effect doesn't resubscribe on every parent render that gives us
  // a fresh callback identity (React 19 pattern — keeps the listener
  // stable while still calling the latest onClose).
  const escapeOnClose = useEffectEvent(onClose);
  useEffect(() => {
    if (!open || !closeOnEscape) return;
    const handler = (e: KeyboardEvent) => {
      // The key is for whatever is open over this one, if anything is.
      if (e.key === "Escape" && !isCovered(ref.current)) escapeOnClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, closeOnEscape, ref]);

  // Body scroll lock. Preserve and restore the previous overflow
  // value so we don't fight with other components that also lock
  // scroll (e.g. vaul drawers — though dialogs and drawers don't
  // typically stack).
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const content = (
    <AnimatePresence>
      {open ? (
        <>
          <m.div
            className={cn(
              "fixed inset-0 z-50 pointer-events-auto",
              tone === "dark" ? "bg-black/45" : "bg-black/30 dark:bg-black/45",
              overlayClassName
            )}
            role="presentation"
            data-dialog-dim=""
            onClick={closeOnBackdrop ? onClose : undefined}
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={
              reducedMotion
                ? { duration: 0 }
                : { duration: DURATION_FAST, ease: EASE_OUT }
            }
          />
          <m.div
            ref={ref}
            role={role}
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descId}
            tabIndex={-1}
            className={cn(
              // Focused only to be read from the top, which needs no ring.
              "fixed z-50 pointer-events-auto outline-none!",
              POSITION_CLASSES[position],
              "max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl p-5 dialog-surface",
              TONE_PANEL[tone],
              SIZE_CLASSES[size],
              className
            )}
            style={
              keyboardInset > 0
                ? {
                    maxHeight: `calc(100dvh - ${keyboardInset}px - 2rem)`,
                    ...(position === "bottom"
                      ? { bottom: `${keyboardInset + 16}px` }
                      : { top: `calc((100dvh - ${keyboardInset}px) / 2)` }),
                  }
                : undefined
            }
            initial={
              reducedMotion
                ? false
                : revealFrom
                  ? { clipPath: revealFrom }
                  : { opacity: 0, scale: 0.94 }
            }
            animate={
              revealFrom && !reducedMotion
                ? { clipPath: "inset(0px 0px 0px 0px round 0px)" }
                : { opacity: 1, scale: 1 }
            }
            exit={
              reducedMotion
                ? undefined
                : revealFrom
                  ? {
                      clipPath: revealFrom,
                      transition: { duration: 0.38, ease: EASE_OUT },
                    }
                  : { opacity: 0, scale: 0.96 }
            }
            transition={
              reducedMotion
                ? { duration: 0 }
                : revealFrom
                  ? { duration: 0.46, ease: EASE_DRAWER }
                  : {
                      ...SPRING_SNAP,
                      opacity: { duration: DURATION_FAST, ease: EASE_OUT },
                    }
            }
          >
            {closeButton ? (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className={cn(
                  "absolute top-3 right-3 size-11 rounded-full flex items-center justify-center active:scale-[0.97] transition-[color,background-color,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
                  tone === "dark"
                    ? "text-stage-muted hover:text-stage-foreground hover:bg-white/10 focus-visible:ring-stage-foreground focus-visible:ring-offset-stage"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:ring-primary focus-visible:ring-offset-background"
                )}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            ) : null}
            {title ? (
              <p
                id={titleId}
                className={cn(
                  "text-base font-semibold",
                  closeButton && "pr-11",
                  tone === "dark" ? "text-stage-foreground" : "text-foreground"
                )}
              >
                {title}
              </p>
            ) : null}
            {description ? (
              <p
                id={descId}
                className={cn(
                  "text-sm mt-2",
                  tone === "dark" ? "text-stage-muted" : "text-muted-foreground"
                )}
              >
                {description}
              </p>
            ) : null}
            <div className={cn(title || description ? "mt-3" : null)}>
              {children}
            </div>
          </m.div>
        </>
      ) : null}
    </AnimatePresence>
  );

  return typeof document !== "undefined"
    ? createPortal(content, document.body)
    : content;
}

export default Dialog;

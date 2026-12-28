/**
 * ChoiceSheet — bottom-sheet primitive for "pick one of N actions"
 * prompts where each action runs an async writer.
 *
 * Owns the double-tap guard, the per-button pending state, the
 * "Verb…" label idiom, and the opacity-40 dim on non-active
 * siblings. Consumers supply the body content (eyebrow / icon /
 * summary) as `children` and the choice list as `choices`.
 *
 * Extracted from `FellBehindSheet` so that future adaptive-coaching
 * prompts (missed-lift streak, hydration shortfall, recovery
 * extension) don't reinvent the same state machine. Today
 * `FellBehindSheet` is the only consumer — keep the surface small
 * and grow it only when a second consumer surfaces a missing knob.
 */

import { useState, type ReactNode } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import {
  QUIET_PLATE,
  SECONDARY_ON_CARD_EDGE,
} from "@/components/ui/buttonClasses";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { logger } from "@/lib/logger";

export type ChoiceVariant = "primary" | "secondary" | "ghost" | "sport";

export interface Choice {
  id: string;
  label: string;
  /** Optional second line under the label — smaller, softer. Used for
   *  a factual qualifier (e.g. "Recommended — hard run yesterday").
   *  The knob the extraction comment anticipated: added for the
   *  session chooser (PROGRAM-ADAPT-01). */
  sublabel?: string;
  /** Label rendered while this choice's writer is in flight (e.g.
   *  "Shifting…"). Falls back to `label` if omitted. */
  pendingLabel?: string;
  variant: ChoiceVariant;
  /** Async writer. On success the sheet closes via `onClose`; on
   *  throw the pending state clears so the user can retry. */
  onSelect: () => Promise<void>;
  /** An answer that leads to the sheet's next question: the sheet stays
   *  open, and the consumer draws what follows. */
  staysOpen?: boolean;
}

interface ChoiceSheetProps {
  open: boolean;
  /** Soft-close path (outside-tap / Escape / swipe / writer success).
   *  Does NOT run a writer — that's the choices' responsibility. */
  onClose: () => void;
  title: string;
  description?: string;
  hideHeader?: boolean;
  /** Body content rendered above the choices — eyebrow / icon /
   *  summary copy. Bespoke per consumer. */
  children?: ReactNode;
  choices: Choice[];
  /** The quiet choices take the outline a workout's own buttons have, for
   *  a sheet over a workout (DESIGN_DECISIONS §14au). */
  outlined?: boolean;
  /** Tag used in the "writer failed" log line — defaults to the
   *  generic label. Override for sheet-specific log namespacing. */
  logTag?: string;
}

const VARIANT_CLASSES: Record<ChoiceVariant, string> = {
  primary:
    "bg-primary-strong text-primary-foreground hover:bg-primary-strong/90 text-sm font-semibold",
  // On the sheet's own grey, where a grey plate had no edge in light.
  secondary: `${QUIET_PLATE} text-foreground hover:bg-[var(--quiet-hover)] text-sm font-semibold`,
  ghost: "text-muted-foreground hover:text-foreground text-sm font-medium",
  /* The running CTA, added when a second consumer surfaced it exactly as
     this file's header anticipated: FellBehindSheet is a run surface,
     coral icon and all, and had no coral to give its main action.
     `bg-running-fill`, not the bare identity, for the reason
     `buttonClasses` gives for the same variant: white on #D4637A is
     3.58:1. These two maps are separate by design (this sheet sizes its
     own rows), so `choiceSheetSportParity` holds the fill token to the
     one the Button primitive uses. */
  sport:
    "bg-running-fill text-white hover:bg-running-fill/90 text-sm font-semibold",
};

export function ChoiceSheet({
  open,
  onClose,
  title,
  description,
  hideHeader,
  children,
  choices,
  outlined,
  logTag = "choiceSheet",
}: ChoiceSheetProps) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setPendingId(null);
  }

  async function handleSelect(choice: Choice): Promise<void> {
    if (pendingId) return;
    haptic("light");
    setPendingId(choice.id);
    try {
      await choice.onSelect();
      if (choice.staysOpen) return;
      haptic("success");
      onClose();
    } catch (err) {
      haptic("error");
      logger.warn(`[${logTag}] ${choice.id} writer failed`, err);
    } finally {
      setPendingId(null);
    }
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={(o) => !o && !pendingId && onClose()}
      dismissible={!pendingId}
      title={title}
      description={description}
      hideHeader={hideHeader}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-[16px] pb-6 pt-4 space-y-4">
        {/* The drag handle, ONLY when the sheet's own header (which draws
            one) is hidden. With a title the two stacked — a pill under the
            description on the session chooser and the goal-reached ask,
            reading as a second sheet nested in the first. */}
        {hideHeader && (
          <div className="w-10 h-1 rounded-full sheet-handle mx-auto" />
        )}

        {children}

        <div className="space-y-2">
          {choices.map((choice) => {
            const isPending = pendingId === choice.id;
            const otherPending = pendingId && !isPending;
            return (
              <button
                key={choice.id}
                type="button"
                onClick={() => handleSelect(choice)}
                disabled={!!pendingId}
                className={cn(
                  /* `px-[16px]` is the `md` size's own horizontal padding, and
                     this row already borrows that size's `min-h-[44px]`.
                     Without it the label and the sublabel start at the
                     button's edge: "Recommended — hard run yesterday, and
                     this session loads the same legs" is wider than the
                     row, so it wrapped flush against both rounded
                     corners. */
                  "w-full min-h-[44px] px-[16px] py-2.5 rounded-xl",
                  "active:scale-[0.97] transition-[transform,background-color] duration-150",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  VARIANT_CLASSES[choice.variant],
                  outlined &&
                    choice.variant === "secondary" &&
                    SECONDARY_ON_CARD_EDGE,
                  otherPending && "opacity-40"
                )}
              >
                {isPending && choice.pendingLabel
                  ? choice.pendingLabel
                  : choice.label}
                {choice.sublabel && !isPending && (
                  <span
                    className={cn(
                      "block text-xs font-normal mt-0.5",
                      choice.variant === "primary"
                        ? "text-primary-foreground/80"
                        : choice.variant === "sport"
                          ? "text-white/90"
                          : "text-muted-foreground"
                    )}
                  >
                    {choice.sublabel}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}

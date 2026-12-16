import { useNavigate } from "react-router-dom";
import { Sparkles, X } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";

/**
 * Home's one Pro offer, at the foot of the page (owner, 28 November 2026:
 * one Pro prompt a screen, below the main content).
 *
 * It was two strips above today's session: the old free week's countdown
 * and the strip for a free account a few days old (`homeProStrip.ts`).
 * Both asked for Pro before the page had said what today is, so a free
 * account met an offer before its own session. They now wait under the
 * week, the food and the water and weight tiles, after everything the
 * person came to Home for.
 *
 * At most one of the two can be due: the strip is never shown during a
 * trial (`shouldShowHomeProStrip`). The countdown wins if both were ever
 * asked for. The store trial's last-two-days strip (`TrialEndingStrip`)
 * is not here: it sells nothing, it says when the charge comes and opens
 * the store's page to manage it (Sub1 pin 12, DESIGN_GUIDE §14n (54)),
 * so it stays at the top, where it is seen before the charge.
 */
/* The pill drops under the words when they need the room, and under 16em
   the icon gives way, as the store trial's strip does (`TrialEndingStrip`):
   at double text on a 320 px phone the strip's pill ran 84 px off the
   screen and the page scrolled sideways. Wide-first, so iOS 15 keeps the
   designed row. */
const WRAP = "@container flex flex-wrap items-center gap-x-2.5 gap-y-1.5";
const ICON = "size-4 text-primary shrink-0 @max-[16em]:hidden";
const WORDS =
  "text-xs font-medium text-foreground flex-1 basis-[9em] min-w-0 text-pretty";
const PILL =
  "ml-auto text-micro font-semibold text-primary-foreground bg-primary-strong rounded-full px-2.5 py-1 shrink-0";

export default function HomeProOffer({
  trialDaysLeft,
  showStrip,
  stripOffersTrial,
  stripTrialEligible,
  onSnoozeStrip,
  onOpenProModal,
}: {
  /** The old onboarding free week's days left; null outside it. */
  trialDaysLeft: number | null;
  /** `shouldShowHomeProStrip`'s answer for this visit. */
  showStrip: boolean;
  /** The personal target is ready and the trial is on the table. */
  stripOffersTrial: boolean;
  /** The trial is on the table (the account's record and the store). */
  stripTrialEligible: boolean;
  onSnoozeStrip: () => void;
  onOpenProModal: () => void;
}) {
  const navigate = useNavigate();
  if (trialDaysLeft !== null) {
    return (
      <button
        type="button"
        onClick={function () {
          if (trialDaysLeft <= 2) {
            onOpenProModal();
          } else {
            navigate("/upgrade?from=trial_strip");
          }
        }}
        className={`${WRAP} px-3 py-2 min-h-[44px] rounded-xl w-full text-left bg-primary/8 hover:bg-primary/12 transition-colors`}
      >
        <Sparkles aria-hidden="true" className={ICON} />
        <span className={WORDS}>
          {trialDaysLeft <= 0 ? (
            "Trial ends today"
          ) : trialDaysLeft === 1 ? (
            "Trial ends tomorrow"
          ) : trialDaysLeft === 2 ? (
            <>
              Last <span className="font-mono tabular-nums">2</span> days of
              trial
            </>
          ) : (
            <>
              Pro trial &middot;{" "}
              <span className="font-mono tabular-nums">{trialDaysLeft}</span>{" "}
              days left
            </>
          )}
        </span>
        <span className={PILL}>Subscribe</span>
      </button>
    );
  }
  if (!showStrip) return null;
  /* Snoozeable for a month, per account on this device (home-declutter
     6b), so the offer comes back monthly rather than living on Home. */
  return (
    <div className="flex items-center gap-1 rounded-xl bg-primary/8 hover:bg-primary/12 transition-colors">
      <button
        type="button"
        onClick={function () {
          navigate("/upgrade?from=home_strip");
        }}
        className={`${WRAP} pl-3 py-2 flex-1 min-w-0 min-h-[44px] text-left`}
      >
        <Sparkles aria-hidden="true" className={ICON} />
        <span className={WORDS}>
          {stripOffersTrial
            ? "Your personal target is ready: try Pro free for 7 days"
            : stripTrialEligible
              ? "Log meals from a photo with Pro"
              : "Upgrade to Pro"}
        </span>
        <span className={PILL}>
          {stripOffersTrial ? "Start trial" : "See plans"}
        </span>
      </button>
      <IconButton
        aria-label="Hide upgrade banner for a month"
        onClick={onSnoozeStrip}
        icon={<X aria-hidden="true" />}
      />
    </div>
  );
}

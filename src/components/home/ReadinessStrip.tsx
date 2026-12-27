import { haptic } from "@/lib/haptic";
import type { Feel, Readiness } from "@/lib/readiness";

/**
 * Signal-only readiness note on Home's hero, above Start.
 *
 * Renders nothing on normal days when no objective fatigue signal fired
 * (unless Pro on the phone can still connect Apple Health). When cross-sport
 * load (e.g. hard run or leg day yesterday) or Apple Health sleep/heart data
 * triggers a readiness signal, it states one calm word and the fact behind
 * it, and on a Steady or Go easy day ends with the easier session as a quiet
 * link. What that session changes is in the link's spoken name, and for a
 * lift on Train's card too: on the photograph it was a third line. Start
 * stays the hero's one filled button (DESIGN_GUIDE §14m rule 21).
 */
export default function ReadinessStrip({
  readiness,
  feel,
  onFeel,
  onEasier = null,
  easierSummary = "",
  onConnectBody = null,
}: {
  readiness: Readiness;
  feel: Feel | null;
  onFeel: (feel: Feel | null) => void;
  onEasier?: (() => void) | null;
  /** What the easier session changes ("one set less per lift, lighter
   *  loads"), for the link's spoken name. */
  easierSummary?: string;
  /** Pro on the phone, before Health has been asked: one quiet link to add
   *  sleep and heart. Null hides it. */
  onConnectBody?: (() => Promise<void>) | null;
}) {
  const connectLink = onConnectBody ? (
    <button
      type="button"
      className="pointer-events-auto mt-1 inline-flex min-h-11 items-center rounded-md text-sm font-medium text-foreground underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      onClick={function () {
        haptic("light");
        void onConnectBody();
      }}
    >
      Add sleep and heart from Apple Health
    </button>
  ) : null;
  if (readiness.word === null) {
    if (!connectLink) return null;
    return <div className="pointer-events-auto">{connectLink}</div>;
  }

  return (
    <div className="pointer-events-auto" aria-live="polite">
      <p className="text-sm text-muted-foreground">
        <span className="font-semibold text-foreground">{readiness.word}</span>
        {readiness.line && <> · {readiness.line}</>}
        {readiness.offerEasier && onEasier && (
          /* A quiet link at the end of the reason for it, not a button
             shape: Start stays the hero's one filled control (§14m rule
             21). It takes a tap over 44px. */
          <>
            {readiness.line ? ". " : " "}
            <button
              type="button"
              aria-label={
                easierSummary
                  ? `Go easier today · ${easierSummary}`
                  : "Go easier today"
              }
              className="relative inline whitespace-nowrap rounded-md font-semibold text-foreground underline underline-offset-2 before:absolute before:-inset-x-2 before:-inset-y-[12px] before:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              onClick={function () {
                haptic("light");
                onEasier();
              }}
            >
              Go easier today
            </button>
          </>
        )}
        {feel !== null && (
          <>
            {readiness.offerEasier && onEasier ? " · " : " "}
            <button
              type="button"
              className="inline-flex min-h-11 items-center rounded-md px-1 font-medium text-foreground underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              onClick={function () {
                onFeel(null);
              }}
            >
              Change
            </button>
          </>
        )}
      </p>
      {connectLink}
    </div>
  );
}

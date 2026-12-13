import { haptic } from "@/lib/haptic";
import type { Feel, Readiness } from "@/lib/readiness";

/**
 * Signal-only readiness note on Home's hero, above Start.
 *
 * Renders nothing on normal days when no objective fatigue signal fired
 * (unless Pro on the phone can still connect Apple Health). When cross-sport
 * load (e.g. hard run or leg day yesterday) or Apple Health sleep/heart data
 * triggers a readiness signal, it states one calm word and the fact behind
 * it, and on a Steady or Go easy day offers the easier session as a quiet
 * link. Start stays the hero's one filled button (DESIGN_GUIDE §14m rule 21).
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
  /** What the easier session changes ("one set less per lift, lighter loads"). */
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
        {feel !== null && (
          <>
            {" "}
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
      {readiness.offerEasier && onEasier && (
        /* A quiet text link, not a button shape: Start stays the hero's
           one filled control (§14m rule 21), and the link reads as the
           sentence it is. */
        <button
          type="button"
          className="mt-1 flex min-h-11 w-full items-center rounded-md text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          onClick={function () {
            haptic("light");
            onEasier();
          }}
        >
          <span>
            <span className="font-semibold text-foreground underline underline-offset-2">
              Go easier today
            </span>
            {easierSummary && (
              <>
                {" "}
                <span className="text-muted-foreground">· {easierSummary}</span>
              </>
            )}
          </span>
        </button>
      )}
      {connectLink}
    </div>
  );
}

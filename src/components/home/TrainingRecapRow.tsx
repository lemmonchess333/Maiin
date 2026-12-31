import { Suspense, useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight } from "lucide-react";
import { useAuth } from "@/lib/auth";
import RevealBoundary from "@/components/RevealBoundary";
import { cardClasses } from "@/components/ui/cardClasses";
import { PRESS_CARD } from "@/components/ui/buttonClasses";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { parseLocalDate } from "@/lib/dateHelpers";
import { haptic } from "@/lib/haptic";
import { lazyRetry } from "@/lib/lazyRetry";
import { startDayKey } from "@/lib/startDay";
import { recapSeen, rememberRecapSeen } from "@/lib/recapSeen";
import { recapsOffered, type RecapPeriod } from "@/lib/trainingRecap";
import { cn } from "@/lib/utils";

/* The story and its reads load only when it is opened. */
const TrainingRecapStory = lazyRetry(
  () => import("@/components/review/TrainingRecapStory"),
  { reloadOnChunkError: false }
);

/**
 * "Your December", on Home for the first week of a month, and "Your 2026"
 * with it in January: a row each that opens the recap full screen. It
 * never opens by itself (ADR-0004). Drawing the row reads nothing; once
 * the story has drawn, this phone remembers it and the row goes.
 */
export default function TrainingRecapRow() {
  const { user, profile } = useAuth();
  const uid = user?.uid ?? null;
  // The day it is, not the one Home was opened on: Home stays mounted.
  const todayKey = useLocalDateKey();
  const [open, setOpen] = useState<RecapPeriod | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const shown = useCallback(() => {
    if (uid && open) rememberRecapSeen(uid, open.key);
  }, [uid, open]);
  if (!uid) return null;
  const offered = recapsOffered(
    parseLocalDate(todayKey),
    startDayKey(profile?.createdAt)
  ).filter((period) => open?.key !== period.key && !recapSeen(uid, period.key));

  return (
    <>
      {offered.map((period) => (
        <button
          key={period.key}
          type="button"
          onClick={() => {
            haptic("light");
            setOpen(period);
          }}
          className={cn(
            cardClasses({ size: "compact", tone: "flat" }),
            "flex min-h-[44px] w-full items-center gap-3 text-left",
            PRESS_CARD
          )}
        >
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold text-foreground">
              Your {period.name}
            </span>
            <span className="block text-sm text-muted-foreground">
              Your sessions and new bests
            </span>
          </span>
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </button>
      ))}
      {open &&
        createPortal(
          <RevealBoundary key={open.key} onError={close}>
            <Suspense fallback={null}>
              <TrainingRecapStory
                period={open}
                onShown={shown}
                onClose={close}
              />
            </Suspense>
          </RevealBoundary>,
          document.body
        )}
    </>
  );
}

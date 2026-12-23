import { Suspense, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useAdaptiveEvidence } from "@/hooks/useAdaptiveEvidence";
import { useBodyweightTrend } from "@/hooks/useBodyweightTrend";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useAuth } from "@/lib/auth";
import { haptic } from "@/lib/haptic";
import { lazyRetry } from "@/lib/lazyRetry";
import { resolveBodyWeightUnit } from "@/lib/weightUnits";

const WeightLogSheet = lazyRetry(
  () => import("@/components/home/WeightLogSheet")
);

/**
 * "Weigh in" beside the metabolism bar, for someone it is short of
 * weigh-ins for: Home's own sheet, opened where the bar says what it needs.
 * Not drawn once today has a weigh-in, when another would only change it.
 *
 * The bar reads three weeks of weigh-ins, so the sheet's "vs 24 Aug" comes
 * from all of them (`useBodyweightTrend`), read when it is asked for.
 */
export default function WarmupWeighIn() {
  const { user, profile } = useAuth();
  const today = useLocalDateKey();
  const [open, setOpen] = useState(false);
  const evidence = useAdaptiveEvidence(user?.uid ?? null, today);
  const { points, loading } = useBodyweightTrend(open);
  const weighedToday = evidence.weighIns.some((w) => w.dateKey === today);
  const latest = points.at(-1);
  const previous = points.filter((p) => p.date < today).at(-1);

  return (
    <>
      {!weighedToday && (
        <Button
          variant="secondary"
          className="shrink-0"
          loading={open && loading}
          onClick={() => {
            haptic("light");
            setOpen(true);
          }}
        >
          Weigh in
        </Button>
      )}
      {open && user && !loading && (
        <Suspense fallback={null}>
          <WeightLogSheet
            uid={user.uid}
            unit={resolveBodyWeightUnit(profile?.preferredWeightUnit)}
            initialKg={latest?.actual ?? profile?.weightKg}
            lastLoggedDate={latest?.date}
            previousKg={previous?.actual}
            previousLoggedDate={previous?.date}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}

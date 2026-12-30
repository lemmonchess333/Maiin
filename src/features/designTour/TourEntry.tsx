import Button from "@/components/ui/Button";
import { lazyRetry } from "@/lib/lazyRetry";
import { Suspense, useEffect, useState } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { ChevronRight, GalleryHorizontalEnd } from "lucide-react";
import { haptic } from "@/lib/haptic";

interface Channel {
  beta: boolean;
  build: string;
  version: string;
}
interface DistributionBridge {
  channel(): Promise<Channel>;
}
const distribution = registerPlugin<DistributionBridge>("TroposDistribution");
const DesignTour = lazyRetry(() => import("./DesignTour"));

/** Only mounted by native Settings. Fail closed on older shells and offline
 * installs without a verifiable transaction. No profile or persistent switch. */
export default function TourEntry({ revision }: { revision: string }) {
  const [label, setLabel] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (Capacitor.getPlatform() !== "ios") return;
    let active = true;
    void distribution
      .channel()
      .then(({ beta, version, build }) => {
        if (active && beta === true && version && build)
          setLabel(`TestFlight · ${version} (${build}) · ${revision}`);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [revision]);
  if (!label) return null;
  return (
    <>
      <Button
        variant="ghost"
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          haptic("light");
          setOpen(true);
        }}
        className="flex min-h-11 w-full items-center gap-3 rounded-2xl bg-card p-4 text-left font-normal surface-flat"
      >
        <GalleryHorizontalEnd className="size-5 shrink-0" aria-hidden />
        <span className="flex-1 min-w-0">
          <span className="block text-base font-semibold">Design tour</span>
          <span className="block text-sm text-muted-foreground">{label}</span>
        </span>
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden
        />
      </Button>
      {open && (
        <Suspense fallback={<p role="status">Opening tour…</p>}>
          <DesignTour label={label} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}

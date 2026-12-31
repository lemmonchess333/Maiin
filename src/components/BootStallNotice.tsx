import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";

/** How long the startup spinner shows before this appears under it. */
export const BOOT_STALL_MS = 10_000;

/**
 * Under the startup spinner, once starting has taken longer than it ever
 * should: a way to try again. The steps it took are for us, not for the
 * person waiting (owner, 30 December 2026): bootTrace.ts keeps them.
 */
export default function BootStallNotice() {
  const [stalled, setStalled] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setStalled(true), BOOT_STALL_MS);
    return () => window.clearTimeout(timer);
  }, []);

  if (!stalled) return null;

  return (
    <div className="mt-6 w-full max-w-sm space-y-3 px-4 text-center">
      <p className="text-sm font-semibold">Tropos is taking a while to start</p>
      <Button variant="secondary" onClick={() => window.location.reload()}>
        Try again
      </Button>
    </div>
  );
}

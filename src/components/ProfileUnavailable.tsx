import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";

/** The first reads after one that failed, behind the loading spinner: a
 *  dropped connection is usually back within seconds, and an account that
 *  is about to open has nothing to say about it. */
const QUIET_WAITS_MS = [500, 1500, 3000];
/** However slowly those reads fail, the message and its way out show by now. */
const QUIET_AT_MOST_MS = 9000;
/** With the message up, it goes on trying by itself this often. */
const KEEP_TRYING_MS = 10_000;

/**
 * What a signed-in account sees when its profile could not be read and
 * this device holds no copy of it (`profileLoad === "failed"`, auth.tsx).
 *
 * It stands where setup would otherwise appear. Setup is for an account
 * with no profile; shown to someone whose profile only failed to load, it
 * reads as a lost account, and finishing it replaces their programme. So
 * this reads it again by itself, a few times as if still loading and then
 * under a message that says so, when the connection returns and when the
 * app is opened again; offers the read by hand; and leaves a way out to
 * another account.
 */
export default function ProfileUnavailable({
  onRetry,
  onSignOut,
}: {
  /** Read the profile again. Rejects while it still cannot be read. */
  onRetry: () => Promise<void>;
  onSignOut: () => Promise<void>;
}) {
  const [trying, setTrying] = useState(false);
  const [triedAgain, setTriedAgain] = useState(false);
  /** Reads done by themselves so far. Without a connection there is nothing
   *  to be quiet about, and the message shows at once. */
  const [quietReads, setQuietReads] = useState(() =>
    navigator.onLine === false ? QUIET_WAITS_MS.length : 0
  );
  const quiet = quietReads < QUIET_WAITS_MS.length;
  /** The read under way, so two never run at once and a press on Try again
   *  waits for the one that is. */
  const reading = useRef<Promise<boolean> | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const read = useCallback(() => {
    reading.current ??= onRetry()
      .then(
        () => true,
        () => false
      )
      .finally(() => {
        reading.current = null;
      });
    return reading.current;
  }, [onRetry]);

  /* By hand, the button shows the read and the message says it tried. */
  const retry = async () => {
    setTrying(true);
    const answered = await read();
    if (!live.current) return;
    setTrying(false);
    if (!answered) setTriedAgain(true);
  };

  useEffect(() => {
    const timer = window.setTimeout(
      () => setQuietReads(QUIET_WAITS_MS.length),
      QUIET_AT_MOST_MS
    );
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (quiet) {
      const timer = window.setTimeout(() => {
        void read().finally(() => {
          if (live.current) setQuietReads((n) => n + 1);
        });
      }, QUIET_WAITS_MS[quietReads]);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setInterval(() => void read(), KEEP_TRYING_MS);
    return () => window.clearInterval(timer);
  }, [quiet, quietReads, read]);

  useEffect(() => {
    const again = () => {
      if (document.visibilityState !== "hidden") void read();
    };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [read]);

  if (quiet)
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background text-foreground">
        <Spinner size="lg" label="Loading your account" />
      </main>
    );

  return (
    <main
      id="main-content"
      className="min-h-dvh bg-background text-foreground flex items-center justify-center px-4"
      style={{
        paddingTop: "max(1.5rem, env(safe-area-inset-top))",
        paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))",
      }}
    >
      <div role="alert" className="max-w-sm space-y-3 text-center">
        <p className="text-sm font-semibold">Couldn’t load your account</p>
        <p className="text-xs text-muted-foreground">
          {triedAgain
            ? "Still no answer. Your account hasn’t changed. Check your connection, then try again."
            : "Your account hasn’t changed. Check your connection, then try again."}
        </p>
        <div className="flex flex-col items-center gap-2">
          <Button variant="secondary" loading={trying} onClick={retry}>
            Try again
          </Button>
          <Button variant="ghost" onClick={() => void onSignOut()}>
            Sign out
          </Button>
        </div>
      </div>
    </main>
  );
}

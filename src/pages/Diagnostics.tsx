import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { getAppCheckToken, isAppCheckActive } from "@/lib/appCheck";
import {
  getAnalyticsStatus,
  type AnalyticsStatus,
} from "@/lib/analyticsProvider";
import {
  getNotificationPermissionState,
  getPendingNotifications,
  type NotificationPermissionState,
  type PendingNotification,
} from "@/lib/notifications";
import { getQueueLength } from "@/lib/offlineQueue";
import { crashReportingStatus, sendTestCrash } from "@/lib/crashReporting";
import { formatPerfReport, getPerfSnapshot } from "@/lib/perfReport";
import { subscribePerfSnapshot } from "@/lib/perfTelemetry";
import { toast } from "@/lib/toast";
import BootSteps from "@/components/BootSteps";
import Button from "@/components/ui/Button";
import { useUid } from "@/lib/auth";
import { collection, query, orderBy, limit, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebase";

declare const __APP_VERSION__: string;

/**
 * Operator diagnostics — hidden route at /diagnostics. Not linked
 * from any nav surface. Surfaces app version, build mode, service-
 * worker registration state, App Check status (+ truncated token
 * snippet), analytics provider status, notification permission, count
 * of pending OS-scheduled notifications, offline write queue depth, and
 * the signed-in UID.
 *
 * Purpose: when a user reports a stuck push notification, missing
 * SW update, or App Check enforcement failure in the field, the
 * support flow is "open /diagnostics and read me the values". No
 * dev tools, no terminal — every signal the operator needs to
 * diagnose a problem renders here.
 *
 * Token snippet is intentionally truncated (head/tail) so a
 * screenshot doesn't leak a usable App Check token. The full token
 * never appears in the DOM.
 */

interface SwState {
  registered: boolean;
  scope: string | null;
  active: boolean;
  waiting: boolean;
  installing: boolean;
}

/** A persisted crash from `users/{uid}/errors`. The RouteErrorBoundary
 *  and SectionErrorBoundary both route caught render errors through
 *  captureError(type:"component"), which errorReporting persists here.
 *  Surfacing the last few lets the support flow be "open /diagnostics
 *  and read me the latest crash" — message + the first component-stack
 *  frame is usually enough to pinpoint the failing section. */
interface CrashRow {
  id: string;
  message: string;
  stack?: string;
  componentStack?: string;
  section?: string;
  type?: string;
  timestamp?: number;
  /** The last things the app did before it (bootTrace.ts). */
  steps?: string[];
}

async function readRecentCrashes(uid: string): Promise<CrashRow[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, "users", uid, "errors"),
        orderBy("createdAt", "desc"),
        limit(10)
      )
    );
    return snap.docs.map((d) => {
      const data = d.data() as {
        message?: string;
        stack?: string;
        type?: string;
        timestamp?: number;
        steps?: string[];
        context?: { componentStack?: string; section?: string };
      };
      return {
        id: d.id,
        message: data.message ?? "<no message>",
        stack: data.stack,
        componentStack: data.context?.componentStack,
        section: data.context?.section,
        type: data.type,
        timestamp: data.timestamp,
        steps: data.steps,
      };
    });
  } catch {
    // No read access / offline / missing collection — render nothing.
    return [];
  }
}

async function readSwState(): Promise<SwState> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return {
      registered: false,
      scope: null,
      active: false,
      waiting: false,
      installing: false,
    };
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg)
      return {
        registered: false,
        scope: null,
        active: false,
        waiting: false,
        installing: false,
      };
    return {
      registered: true,
      scope: reg.scope ?? null,
      active: !!reg.active,
      waiting: !!reg.waiting,
      installing: !!reg.installing,
    };
  } catch {
    return {
      registered: false,
      scope: null,
      active: false,
      waiting: false,
      installing: false,
    };
  }
}

function truncateToken(token: string): string {
  if (token.length <= 16) return "<short>";
  return `${token.slice(0, 8)}…${token.slice(-8)}`;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 border-b border-border/40 last:border-0">
      <p className="text-xs text-muted-foreground shrink-0">{label}</p>
      <p className="text-xs font-mono tabular-nums text-foreground text-right break-all">
        {value}
      </p>
    </div>
  );
}

export default function Diagnostics() {
  const uid = useUid();
  const perf = useSyncExternalStore(subscribePerfSnapshot, getPerfSnapshot);
  const [swState, setSwState] = useState<SwState | null>(null);
  const [appCheckToken, setAppCheckToken] = useState<string | null | "loading">(
    () => (isAppCheckActive() ? "loading" : null)
  );
  const [permission, setPermission] =
    useState<NotificationPermissionState | null>(null);
  const [pending, setPending] = useState<PendingNotification[] | null>(null);
  const [queueLength] = useState<number>(() => getQueueLength());
  const [crashes, setCrashes] = useState<CrashRow[] | null>(null);
  const [analyticsStatus, setAnalyticsStatus] = useState<AnalyticsStatus>(() =>
    getAnalyticsStatus()
  );

  useEffect(() => {
    let cancelled = false;
    void readSwState()
      .then((state) => {
        if (!cancelled) setSwState(state);
      })
      .catch(() => {});
    void getNotificationPermissionState()
      .then((perm) => {
        if (!cancelled) setPermission(perm);
      })
      .catch(() => {});
    void getPendingNotifications()
      .then((list) => {
        if (!cancelled) setPending(list);
      })
      .catch(() => {});
    if (uid) {
      void readRecentCrashes(uid)
        .then((rows) => {
          if (!cancelled) setCrashes(rows);
        })
        .catch(() => {
          if (!cancelled) setCrashes([]);
        });
    } else {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear prior account's crash list on sign-out
      setCrashes(null);
    }
    if (isAppCheckActive()) {
      void getAppCheckToken()
        .then((result) => {
          if (cancelled) return;
          if (!result) {
            setAppCheckToken(null);
            return;
          }
          setAppCheckToken(result.token);
        })
        .catch(() => {
          if (!cancelled) setAppCheckToken(null);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [uid]);

  // Analytics init resolves asynchronously (dynamic import + isSupported());
  // poll briefly so the readout settles from "pending" to its final state
  // without the operator needing to refresh.
  useEffect(() => {
    if (getAnalyticsStatus() !== "pending") return;
    let tries = 0;
    const id = setInterval(() => {
      const next = getAnalyticsStatus();
      tries += 1;
      if (next !== "pending" || tries >= 10) {
        setAnalyticsStatus(next);
        clearInterval(id);
      }
    }, 300);
    return () => clearInterval(id);
  }, []);

  const buildMode = import.meta.env.MODE;
  const swSummary = swState
    ? swState.registered
      ? `${swState.active ? "active" : "idle"}${swState.waiting ? " · waiting" : ""}${swState.installing ? " · installing" : ""}`
      : "not registered"
    : "checking…";

  const appCheckSummary = (() => {
    if (appCheckToken === "loading") return "checking…";
    if (appCheckToken === null) {
      return isAppCheckActive() ? "no token" : "inactive";
    }
    return truncateToken(appCheckToken);
  })();

  const permissionSummary = permission ?? "checking…";
  const pendingSummary =
    pending === null ? "checking…" : `${pending.length} scheduled`;

  const coldStartSummary =
    perf.coldStart.homeReadyMs !== null
      ? `${perf.coldStart.homeReadyMs} ms`
      : perf.coldStart.eligible
        ? "waiting for Home…"
        : "not a Home launch";
  const bootBreakdown = [
    perf.coldStart.authMs !== null ? `auth ${perf.coldStart.authMs} ms` : null,
    perf.coldStart.profileMs !== null
      ? `profile ${perf.coldStart.profileMs} ms (${perf.coldStart.profileSource ?? "?"})`
      : null,
    perf.coldStart.profileReconcileMs !== null
      ? `reconcile ${perf.coldStart.profileReconcileMs} ms`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const tabSwitchSummary =
    perf.tabSwitches.count === 0
      ? "none yet"
      : `${perf.tabSwitches.count} · p50 ${perf.tabSwitches.medianMs ?? 0} ms · p95 ${perf.tabSwitches.p95Ms ?? 0} ms`;
  const jankPct =
    perf.frames.totalFrames > 0
      ? ((perf.frames.jankFrames / perf.frames.totalFrames) * 100).toFixed(1)
      : "0.0";
  const framesSummary =
    perf.frames.totalFrames === 0
      ? "interact to sample"
      : `${perf.frames.jankFrames}/${perf.frames.totalFrames} >50 ms (${jankPct}%) · ${perf.frames.severeFrames} >100 ms`;
  const worstFrameSummary =
    perf.frames.maxFrameMs > 0
      ? `${perf.frames.maxFrameMs} ms${perf.frames.worstRoute ? ` (${perf.frames.worstRoute})` : ""}`
      : "none";
  const firestoreSummary = `${perf.firestore.serverDocs} server · ${perf.firestore.cacheDocs} cache · ${perf.firestore.readOps} reads`;
  const listenerSummary = `${perf.firestore.activeListeners} active · peak ${perf.firestore.listenerPeak} · ${perf.firestore.listenerMounts} mounts`;
  const callablesSummary =
    perf.callables.totalCalls === 0
      ? "none yet"
      : `${perf.callables.totalCalls} calls${perf.callables.totalErrors > 0 ? ` · ${perf.callables.totalErrors} err` : ""}`;

  const copySpeedReport = async () => {
    const text = formatPerfReport(__APP_VERSION__);
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Speed report copied");
    } catch {
      toast.error("Couldn’t copy speed report");
    }
  };

  return (
    <div
      id="main-content"
      className="min-h-screen bg-background pl-[calc(var(--safe-left)+1rem)] pr-[calc(var(--safe-right)+1rem)] pt-[calc(var(--safe-top)+3rem)] pb-24"
    >
      <div className="max-w-md md:max-w-lg lg:max-w-2xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-h1 font-extrabold text-foreground break-words">
            Diagnostics
          </h1>
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center px-2 text-xs text-muted-foreground hover:text-foreground rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            ← Home
          </Link>
        </div>

        <section className="bg-card rounded-2xl p-4 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground mb-1">
            App
          </p>
          <Row label="Version" value={`v${__APP_VERSION__}`} />
          <Row label="Build" value={buildMode} />
          <Row label="Platform" value={perf.platform} />
          <Row label="UID" value={uid ?? "<not signed in>"} />
        </section>

        <section className="bg-card rounded-2xl p-4 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground mb-1">
            Speed (this session)
          </p>
          <Row label="Launch → Home" value={coldStartSummary} />
          {bootBreakdown && <Row label="Boot steps" value={bootBreakdown} />}
          <Row label="Tab switches" value={tabSwitchSummary} />
          <Row label="Long frames" value={framesSummary} />
          <Row label="Worst frame" value={worstFrameSummary} />
          <Row label="Firestore docs" value={firestoreSummary} />
          <Row label="Live listeners" value={listenerSummary} />
          <Row label="Callables" value={callablesSummary} />
          {perf.callables.byEndpoint.length > 0 && (
            <div className="pt-2 space-y-1">
              {perf.callables.byEndpoint.slice(0, 6).map((ep) => (
                <div
                  key={ep.endpoint}
                  className="flex items-center justify-between gap-2 rounded-lg bg-muted px-3 py-1.5 text-xs font-mono tabular-nums"
                >
                  <span className="text-foreground truncate">
                    {ep.endpoint}
                  </span>
                  <span className="text-muted-foreground shrink-0">
                    {ep.calls}× · p50 {ep.medianMs} ms · p95 {ep.p95Ms} ms
                  </span>
                </div>
              ))}
            </div>
          )}
          <Button
            variant="secondary"
            size="sm"
            className="mt-2"
            onClick={() => void copySpeedReport()}
          >
            Copy speed report
          </Button>
        </section>

        <section className="bg-card rounded-2xl p-4 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground mb-1">
            Steps since start
          </p>
          <BootSteps />
        </section>

        <section className="bg-card rounded-2xl p-4 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground mb-1">
            Service worker
          </p>
          <Row label="State" value={swSummary} />
          {swState?.scope && <Row label="Scope" value={swState.scope} />}
        </section>

        <section className="bg-card rounded-2xl p-4 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground mb-1">
            App Check
          </p>
          <Row label="Token" value={appCheckSummary} />
        </section>

        <section className="bg-card rounded-2xl p-4 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground mb-1">
            Analytics
          </p>
          <Row label="Provider" value={analyticsStatus} />
        </section>

        <section className="bg-card rounded-2xl p-4 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground mb-1">
            Crash reporting
          </p>
          <Row
            label="Crashlytics"
            value={
              crashReportingStatus() === "web"
                ? "not on the web (Firestore reports)"
                : crashReportingStatus()
            }
          />
          {crashReportingStatus() !== "web" && (
            /* Crashlytics sends a crash on the next launch, so the proof
               that reports arrive is to cause one: the app closes. */
            <Button
              variant="secondary"
              size="sm"
              className="mt-2"
              onClick={sendTestCrash}
            >
              Send a test crash
            </Button>
          )}
        </section>

        <section className="bg-card rounded-2xl p-4 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground mb-1">
            Notifications
          </p>
          <Row label="Permission" value={permissionSummary} />
          <Row label="Pending" value={pendingSummary} />
          {pending && pending.length > 0 && (
            <div className="pt-2 space-y-2">
              {pending.map((n) => (
                <div
                  key={n.id}
                  className="rounded-lg bg-muted px-3 py-2 text-xs font-mono space-y-1"
                >
                  <p className="text-foreground">
                    #{n.id} {n.title ?? "<no title>"}
                  </p>
                  <p className="text-muted-foreground">
                    {n.scheduleAt ?? "<no schedule>"}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-card rounded-2xl p-4 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground mb-1">
            Offline queue
          </p>
          <Row label="Depth" value={`${queueLength} pending`} />
          <Row
            label="Online"
            value={
              typeof navigator !== "undefined" && navigator.onLine
                ? "yes"
                : "no"
            }
          />
        </section>

        <section className="bg-card rounded-2xl p-4 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground mb-1">
            Recent crashes
          </p>
          {crashes === null ? (
            <Row label="Status" value="checking…" />
          ) : crashes.length === 0 ? (
            <Row label="Status" value="none logged" />
          ) : (
            <div className="space-y-2 pt-1">
              {crashes.map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg bg-muted px-3 py-2 text-xs font-mono space-y-1"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-foreground break-all flex-1">
                      {c.message}
                    </p>
                    {c.timestamp && (
                      <p className="text-muted-foreground shrink-0">
                        {new Date(c.timestamp).toLocaleString("en-GB")}
                      </p>
                    )}
                  </div>
                  {c.section && (
                    <p className="text-muted-foreground">
                      section: {c.section}
                    </p>
                  )}
                  {c.componentStack && (
                    <p className="text-muted-foreground break-all whitespace-pre-wrap">
                      {c.componentStack
                        .trim()
                        .split("\n")
                        .slice(0, 4)
                        .join("\n")}
                    </p>
                  )}
                  {c.steps && (
                    <p className="text-muted-foreground break-all whitespace-pre-wrap">
                      {c.steps.join("\n")}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <p className="text-center text-xs text-muted-foreground pt-2">
          Unlinked route. Share by URL to support.
        </p>
      </div>
    </div>
  );
}

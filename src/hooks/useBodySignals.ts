import { useCallback, useEffect, useState } from "react";
import { useUid } from "@/lib/auth";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { isNativePlatform } from "@/lib/platform";
import { readString, scopedKey, writeString } from "@/lib/localStore";
import {
  readDailyAverages,
  readSleepSamples,
  requestBodySignalsReadPermission,
} from "@/lib/healthKit";
import {
  BASELINE_DAYS,
  nightAsleepMinutes,
  todayAgainstUsual,
  usualSleepMinutes,
} from "@/lib/bodySignals";
import type { BodySignals } from "@/lib/readiness";

/** This phone has asked Health for sleep and heart, for this account.
 *  Health's permission belongs to the install, so the flag lives here. */
export const BODY_SIGNALS_ASKED_KEY = "tropos-body-signals-asked";

export interface UseBodySignals {
  /** Today's sleep and heart, or null: off the phone, not Pro, not yet
   *  asked, or still reading. */
  signals: BodySignals | null;
  /** On the phone, for a Pro account, before Health has been asked. */
  canConnect: boolean;
  /** Ask Health to read sleep and heart, then read them. */
  connect: () => Promise<void>;
}

/**
 * Whether this phone has asked Health for sleep and heart, and the asking:
 * what Settings needs, without reading a month of nights to show a row.
 */
export function useBodySignalsAccess(enabled: boolean): {
  asked: boolean;
  canConnect: boolean;
  connect: () => Promise<void>;
} {
  const uid = useUid();
  const native = isNativePlatform();
  const key = uid ? scopedKey(BODY_SIGNALS_ASKED_KEY, uid) : null;
  // Kept by account: Apple's sheet can be answered after another account
  // has signed in, and that answer is not theirs.
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!key) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- an answer given on another page
    setAnswers((now) => ({ ...now, [key]: readString(key) === "1" }));
  }, [key]);
  const asked = !!key && (answers[key] ?? readString(key) === "1");
  const connect = useCallback(async () => {
    if (!native || !enabled || !key) return;
    const status = await requestBodySignalsReadPermission();
    if (status !== "granted") return;
    writeString(key, "1");
    setAnswers((now) => ({ ...now, [key]: true }));
  }, [native, enabled, key, setAnswers]);
  return { asked, canConnect: native && enabled && !asked, connect };
}

/**
 * Sleep and heart from Apple Health for readiness (whole-app grill Q39-Q44,
 * Q76 as recommended: these are Pro). Read on the phone from Health's own
 * record each time Home opens on a new day; nothing is stored or sent.
 *
 * `enabled` is the caller's Pro check. Off the phone, or when not enabled,
 * this reads nothing and asks nothing.
 */
export function useBodySignals(enabled: boolean): UseBodySignals {
  const today = useLocalDateKey();
  const native = isNativePlatform();
  const { asked, canConnect, connect } = useBodySignalsAccess(enabled);
  const [signals, setSignals] = useState<BodySignals | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!native || !enabled || !asked) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        setRefreshTick((n) => n + 1);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [native, enabled, asked]);

  useEffect(() => {
    if (!native || !enabled || !asked) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing to read
      setSignals(null);
      return;
    }
    let cancelled = false;
    const [y, m, d] = today.split("-").map(Number);
    // The first night read ends the morning BASELINE_DAYS ago, so its
    // window opens the evening before.
    const start = new Date(y, m - 1, d - BASELINE_DAYS - 1, 18, 0, 0, 0);
    const end = new Date();
    void Promise.all([
      readSleepSamples(start, end),
      readDailyAverages("restingHeartRate", start, end),
      readDailyAverages("heartRateVariability", start, end),
    ]).then(([sleep, rhr, hrv]) => {
      if (cancelled) return;
      const heart = todayAgainstUsual(rhr ?? [], today);
      const variability = todayAgainstUsual(hrv ?? [], today);
      setSignals({
        sleepMinutes: sleep ? nightAsleepMinutes(sleep, today) : null,
        usualSleepMinutes: sleep ? usualSleepMinutes(sleep, today) : null,
        restingHr: heart.today,
        usualRestingHr: heart.usual,
        hrv: variability.today,
        usualHrv: variability.usual,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [native, enabled, asked, today, refreshTick]);

  return {
    signals: native && enabled && asked ? signals : null,
    canConnect,
    connect,
  };
}

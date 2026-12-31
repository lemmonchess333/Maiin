import { useCallback, useEffect, useRef, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { logger } from "@/lib/logger";
import { toast } from "@/lib/toast";
import { settleWrite } from "@/lib/settleWrite";
import {
  isHealthAvailable,
  requestStepsReadPermission,
  getTodayStepTotal,
} from "@/lib/healthKit";

/**
 * Steps state machine for the Home Steps tile + Settings → Health section
 * (iOS half of POST_LAUNCH.md "Steps tile → HealthKit / Health Connect
 * wiring").
 *
 *  - `unavailable` — web, or a device without Health. On a device the tile
 *                    hides; the web shows it in its Connect state as a
 *                    picture (it can never connect there).
 *  - `unprompted`  — native + Health available + not yet connected. The tile
 *                    shows the "Connect Health" affordance; the priming modal
 *                    may fire (once ever, per `primingShown`).
 *  - `connected`   — connected + a real (>0) step total for today.
 *  - `ambiguous`   — connected but zero/no data. Because iOS never reveals a
 *                    denied READ scope, a denied read and a genuine 0 look
 *                    identical; we render 0 and surface the recovery hint in
 *                    Settings rather than inventing an error the OS won't
 *                    confirm.
 *
 * The persisted flag doc `users/{uid}/settings/healthKit` = `{ primingShown,
 * connected }` (mirrors `usePushSettings`' settings-doc pattern) so priming
 * never re-fires across devices. Foreground refresh reuses the codebase's
 * existing seam — `document`'s `visibilitychange` (the same event
 * `useRunVisibility` / `useWakeLock` listen on) — rather than adding a new
 * `@capacitor/app` listener.
 */
export type StepsStatus =
  "unavailable" | "unprompted" | "connected" | "ambiguous";

interface HealthKitFlags {
  primingShown: boolean;
  connected: boolean;
}

const DEFAULT_FLAGS: HealthKitFlags = { primingShown: false, connected: false };

export interface UseStepsResult {
  status: StepsStatus;
  steps: number | null;
  connect: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Persisted flag — surface B (priming modal) reads this to fire at most
   *  once ever. Not part of the tile's needs, but the modal's. */
  primingShown: boolean;
  /** "Not now" on the priming modal — persist `primingShown` without
   *  connecting, so the modal never nags twice. */
  dismissPriming: () => Promise<void>;
  /** The account's saved answer has loaded. Until then `primingShown` and
   *  `connected` are defaults, not the account's, so the priming prompt
   *  must not decide anything from them (FV2: it could open and close
   *  again for someone who had already answered). A failed read leaves it
   *  false: the answer is still unknown, and the prompt never asks twice.
   *  Where Health isn't available (the web) nothing loads, and it stays
   *  false. */
  ready: boolean;
  /** The first load (availability, the saved answer, and today's steps
   *  when connected) has not finished. A step count of 0 or "No steps
   *  yet" means nothing until it has. */
  pending: boolean;
}

export function useSteps(enabled = true): UseStepsResult {
  const { user } = useAuth();
  // Key effects on the uid string, NOT the `user` object — the object
  // reference can change across renders without the identity changing, and a
  // uid-keyed effect can't loop on that churn.
  const uid = enabled ? (user?.uid ?? null) : null;
  const [available, setAvailable] = useState(false);
  const [flags, setFlags] = useState<HealthKitFlags>(DEFAULT_FLAGS);
  /** Whose saved flags are loaded: compared with the uid, so another
   *  account's answer never counts as this one's. */
  const [flagsLoadedFor, setFlagsLoadedFor] = useState<string | null>(null);
  const [steps, setSteps] = useState<number | null>(null);
  /** Whose first load has finished ("" when signed out). */
  const [settledFor, setSettledFor] = useState<string | null>(null);
  /** Whose hook this is now. Apple's sheet and a read of Health both wait,
   *  and an answer that comes back after a sign-out or a switch is not the
   *  next account's: it would connect Health for someone who never did. */
  const holderRef = useRef<string | null>(null);
  useEffect(() => {
    holderRef.current = uid;
    return () => {
      holderRef.current = null;
    };
  }, [uid]);
  const stillMine = useCallback(() => holderRef.current === uid, [uid]);
  // Latest flags for the visibilitychange handler (registered once) without
  // re-subscribing on every flag change.
  const flagsRef = useRef(flags);
  useEffect(() => {
    flagsRef.current = flags;
  }, [flags]);
  const availableRef = useRef(available);
  useEffect(() => {
    availableRef.current = available;
  }, [available]);
  // Set once a user action (connect / dismiss) has written flags, so the
  // async hydration load never clobbers a tap that landed mid-load.
  const flagsDirtyRef = useRef(false);

  const settingsRef = useCallback(() => {
    if (!uid) return null;
    return doc(db, "users", uid, "settings", "healthKit");
  }, [uid]);

  const persist = useCallback(
    async (next: Partial<HealthKitFlags>) => {
      const ref = settingsRef();
      flagsDirtyRef.current = true;
      const merged = { ...flagsRef.current, ...next };
      setFlags(merged);
      if (!ref) return;
      // Settled for the screen (settleWrite.ts): connecting reads today's
      // steps from the phone after this, which needs no connection, so
      // offline it does not wait for one. A failed save says so, or the
      // next launch would ask again with no reason given.
      try {
        await settleWrite(setDocGuarded(ref, merged, { merge: true }), {
          label: "steps.settings",
        });
      } catch (err) {
        logger.error("[steps] settings save failed", err);
        if (!stillMine()) return;
        toast.error("Couldn’t save your Apple Health setting. Try again.");
      }
    },
    [settingsRef, stillMine]
  );

  const fetchSteps = useCallback(async () => {
    const total = await getTodayStepTotal();
    if (total !== null && stillMine()) setSteps(total);
  }, [stillMine]);

  // Load: availability + persisted flags, then today's steps if connected.
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    flagsDirtyRef.current = false;
    flagsRef.current = DEFAULT_FLAGS;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset per-account state on uid change
    setFlags(DEFAULT_FLAGS);
    setSteps(null);
    (async () => {
      const avail = await isHealthAvailable();
      if (!alive) return;
      setAvailable(avail);
      if (!avail || !uid) {
        setSettledFor(uid ?? "");
        return;
      }
      const ref = doc(db, "users", uid, "settings", "healthKit");
      let loaded = DEFAULT_FLAGS;
      let answered = false;
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          loaded = {
            ...DEFAULT_FLAGS,
            ...(snap.data() as Partial<HealthKitFlags>),
          };
        }
        answered = true;
      } catch (err) {
        logger.error("[steps] settings load failed", err);
      }
      if (!alive) return;
      // If the user already tapped connect/dismiss during the load, don't
      // clobber their write with the hydrated (older) flags.
      if (!flagsDirtyRef.current) setFlags(loaded);
      if (answered) setFlagsLoadedFor(uid);
      if ((flagsDirtyRef.current ? flagsRef.current : loaded).connected) {
        // Apple Health's permission belongs to this install of the app,
        // but `connected` is saved on the account. On a new phone, or
        // after a reinstall, the account says connected while iOS has
        // never asked, and every read comes back empty. Asking again
        // shows Apple's sheet only when this install hasn't answered;
        // otherwise it returns at once.
        try {
          await requestStepsReadPermission();
          if (!alive) return;
          await fetchSteps();
        } catch (err) {
          logger.error("[steps] first read failed", err);
        }
      }
      if (alive) setSettledFor(uid);
    })();
    return () => {
      alive = false;
    };
  }, [enabled, uid, fetchSteps]);

  const refresh = useCallback(async () => {
    if (!availableRef.current || !flagsRef.current.connected) return;
    await fetchSteps();
  }, [fetchSteps]);

  // Foreground refresh via the existing visibilitychange seam.
  useEffect(() => {
    if (!enabled) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [enabled, refresh]);

  const connect = useCallback(async () => {
    // iOS never reports a denied READ scope, so this resolves "granted" on a
    // completed request; the connected-but-zero case becomes `ambiguous`.
    const result = await requestStepsReadPermission();
    if (!stillMine()) return;
    if (result !== "granted") {
      // The request itself failed (no Health permission in the build, or
      // not the phone), so nothing is connected. Saving connected here
      // would leave the tile at 0 with no way back to Connect. Close the
      // prompt, keep Connect on the tile.
      await persist({ primingShown: true });
      toast.error("Couldn’t connect Apple Health");
      return;
    }
    await persist({ connected: true, primingShown: true });
    await fetchSteps();
  }, [persist, fetchSteps, stillMine]);

  const dismissPriming = useCallback(async () => {
    await persist({ primingShown: true });
  }, [persist]);

  const status: StepsStatus = !available
    ? "unavailable"
    : !flags.connected
      ? "unprompted"
      : steps && steps > 0
        ? "connected"
        : "ambiguous";

  return {
    status,
    steps,
    connect,
    refresh,
    primingShown: flags.primingShown,
    dismissPriming,
    ready: uid !== null && flagsLoadedFor === uid,
    pending: settledFor !== (uid ?? ""),
  };
}

import { useState, useEffect, useCallback, useRef } from "react";
import {
  collection,
  doc,
  onSnapshot,
  Timestamp,
  writeBatch,
} from "firebase/firestore";
import { addDocGuarded, updateDocGuarded } from "@/lib/firestoreWrite";
import { settleWrite } from "@/lib/settleWrite";
import { db } from "@/lib/firebase";
import { useUid } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import { fetchSavedRuns } from "@/lib/savedRuns";
import { localDateString } from "@/lib/dateHelpers";
import { isShoeRole, type ShoeRole } from "@/lib/shoeRotation";
import { dropWaitingShoeRole, waitingShoeRole } from "@/lib/shoeRolesCopyUp";

export interface Shoe {
  id: string;
  name: string;
  brand: string;
  totalKm: number;
  maxKm: number;
  isDefault: boolean;
  retired: boolean;
  addedAt: Date;
  alert85Shown: boolean;
  alert100Shown: boolean;
  /** What the pair is for, or null: never said, or taken off it. */
  role: ShoeRole | null;
}

/** What a recalculation counted: the runs behind the active pairs' new
 *  totals, and the runs with no shoe saved that are older than the default
 *  pair, which no pair is given. */
export interface MileageRecount {
  totalRuns: number;
  counted: number;
  olderWithoutShoe: number;
}

const NOTHING_RECOUNTED: MileageRecount = {
  totalRuns: 0,
  counted: 0,
  olderWithoutShoe: 0,
};

export function useShoes() {
  const uid = useUid();
  const [snapshot, setSnapshot] = useState<{
    uid: string;
    shoes: Shoe[];
    error: Error | null;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const currentUid = useRef<string | null>(null);
  const ownsSnapshot = !!uid && snapshot?.uid === uid;
  const shoes = ownsSnapshot ? snapshot.shoes : [];
  const loading = !!uid && !ownsSnapshot;
  const error = ownsSnapshot ? snapshot.error : null;

  useEffect(() => {
    currentUid.current = uid;
    let active = true;
    if (!uid) {
      return () => {
        currentUid.current = null;
      };
    }

    const ref = collection(db, "users", uid, "shoes");
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (!active) return;
        const list: Shoe[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: data.name ?? "",
            brand: data.brand ?? "",
            totalKm: data.totalKm ?? 0,
            maxKm: data.maxKm ?? 600,
            isDefault: data.isDefault ?? false,
            retired: data.retired ?? false,
            addedAt: data.addedAt?.toDate?.() ?? new Date(),
            alert85Shown: data.alert85Shown ?? false,
            alert100Shown: data.alert100Shown ?? false,
            role:
              "role" in data
                ? isShoeRole(data.role)
                  ? data.role
                  : null
                : waitingShoeRole(uid, d.id),
          };
        });
        setSnapshot({
          uid,
          shoes: list.sort((a, b) => (a.retired ? 1 : 0) - (b.retired ? 1 : 0)),
          error: null,
        });
      },
      (err) => {
        if (!active) return;
        logger.error("useShoes snapshot error:", err);
        setSnapshot((previous) => ({
          uid,
          shoes: previous?.uid === uid ? previous.shoes : [],
          error: err,
        }));
      }
    );

    return () => {
      active = false;
      currentUid.current = null;
      unsub();
    };
  }, [uid, attempt]);

  const retry = useCallback(() => {
    setSnapshot(null);
    setAttempt((n) => n + 1);
  }, []);

  const addShoe = async (name: string, brand: string, maxKm: number = 600) => {
    if (!uid || currentUid.current !== uid) return;
    const ref = collection(db, "users", uid, "shoes");
    await settleWrite(
      addDocGuarded(ref, {
        name,
        brand,
        totalKm: 0,
        maxKm,
        isDefault: shoes.filter((s) => !s.retired).length === 0,
        retired: false,
        addedAt: Timestamp.now(),
        alert85Shown: false,
        alert100Shown: false,
      }),
      { label: "useShoes.add" }
    );
  };

  const retireShoe = async (shoeId: string) => {
    if (!uid || currentUid.current !== uid) return;
    const ref = doc(db, "users", uid, "shoes", shoeId);
    await settleWrite(
      updateDocGuarded(ref, { retired: true, isDefault: false }),
      { label: "useShoes.retire" }
    );
  };

  /** Back into use, with the mileage it was put away with. The default when
   *  no other pair is in use, as the first pair added is. */
  const unretireShoe = async (shoeId: string) => {
    if (!uid || currentUid.current !== uid) return;
    await settleWrite(
      updateDocGuarded(doc(db, "users", uid, "shoes", shoeId), {
        retired: false,
        isDefault: shoes.every((s) => s.retired),
      }),
      { label: "useShoes.unretire" }
    );
  };

  const setDefault = async (shoeId: string) => {
    if (!uid || currentUid.current !== uid) return;
    // Move the flag together: a rejected target write must not clear the
    // previous default and silently switch future runs to the fallback shoe.
    const batch = writeBatch(db);
    for (const s of shoes) {
      if (s.isDefault && s.id !== shoeId) {
        batch.update(doc(db, "users", uid, "shoes", s.id), {
          isDefault: false,
        });
      }
    }
    batch.update(doc(db, "users", uid, "shoes", shoeId), {
      isDefault: true,
    });
    await settleWrite(batch.commit(), { label: "useShoes.setDefault" });
  };

  /** Null takes the role off. The field stays, saying so, or a phone that
   *  still held the old role would put it back. */
  const setRole = async (shoeId: string, role: ShoeRole | null) => {
    if (!uid || currentUid.current !== uid) return;
    dropWaitingShoeRole(uid, shoeId);
    try {
      await settleWrite(
        updateDocGuarded(doc(db, "users", uid, "shoes", shoeId), { role }),
        { label: "useShoes.setRole" }
      );
    } catch (err) {
      // The pair has gone from the account, and its role with it.
      if ((err as { code?: string }).code !== "not-found") throw err;
    }
  };

  const updateMileage = async (shoeId: string, addKm: number) => {
    if (!uid || currentUid.current !== uid) return;
    const shoe = shoes.find((s) => s.id === shoeId);
    if (!shoe) return;
    const newTotal = shoe.totalKm + addKm;
    const updates: Record<string, number | boolean> = {
      totalKm: Math.round(newTotal * 10) / 10,
    };

    // Alert flags
    const pct = newTotal / shoe.maxKm;
    if (pct >= 0.85 && !shoe.alert85Shown) updates.alert85Shown = true;
    if (pct >= 1.0 && !shoe.alert100Shown) updates.alert100Shown = true;

    await settleWrite(
      updateDocGuarded(doc(db, "users", uid, "shoes", shoeId), updates),
      { label: "useShoes.updateMileage" }
    );

    // Return alert status
    if (pct >= 1.0 && !shoe.alert100Shown) return "replace";
    if (pct >= 0.85 && !shoe.alert85Shown) return "warning";
    return null;
  };

  const activeShoes = shoes.filter((s) => !s.retired);
  const defaultShoe =
    activeShoes.find((s) => s.isDefault) ?? activeShoes[0] ?? null;

  /**
   * Recompute every shoe's totalKm from the user's actual run history.
   *
   * Pre-launch beta exposed a class of drift: the mileage accumulator only
   * fired when `runConfig.shoeId` was explicitly set in RunSetupModal, so
   * any run started from the default shoe silently kept mileage at zero.
   * RunSummary now persists a top-level `shoeId` on every run doc, which
   * gives us a clean reference to rebuild totals from scratch.
   *
   * This reconciler:
   *   1. Reads every saved run, including any this phone has not synced.
   *   2. Sums `distance / 1000` keyed by the run's `shoeId` (the saved run's
   *      own, else the shoe its launch config named, else the CURRENT
   *      default when the run was on or after the day that pair was added:
   *      a first pair added after two years of running did not do them).
   *   3. Writes all active shoe totals in one atomic batch, also resetting
   *      `alert85Shown` / `alert100Shown` so the next run with the shoe
   *      can re-trigger the replacement toast if it re-crosses a threshold.
   *
   * Retired shoes are left untouched — historical totals preserved.
   */
  const reconcileMileageFromRuns = useCallback(async () => {
    if (!uid || currentUid.current !== uid) return NOTHING_RECOUNTED;

    const runs = await fetchSavedRuns(uid, { all: true });
    // An account change during the history read must not start new writes.
    if (currentUid.current !== uid) return NOTHING_RECOUNTED;
    const defaultSince = defaultShoe && localDateString(defaultShoe.addedAt);
    const activeIds = new Set(activeShoes.map((s) => s.id));

    let counted = 0;
    let olderWithoutShoe = 0;
    const kmByShoe = new Map<string, number>();
    for (const run of runs) {
      // P0.5: skip saved-anyway / isInvalid runs so shoe mileage
      // doesn't include the misclick volume. Pre-fix this only
      // gated on `distance > 0`, which let a fat-fingered
      // 20km/0:08 "too-fast" save inflate the shoe by 20km and
      // trigger the replacement-prompt at 85%/100% prematurely.
      if (!isVolumeEligible(run)) continue;
      if (run.distance <= 0) continue;

      const tooOld =
        !run.shoeId && defaultSince !== null && run.day < defaultSince;
      if (tooOld) olderWithoutShoe += 1;
      const resolvedId = run.shoeId ?? (tooOld ? null : defaultShoe?.id);
      if (!resolvedId) continue;
      if (activeIds.has(resolvedId)) counted += 1;

      kmByShoe.set(
        resolvedId,
        (kmByShoe.get(resolvedId) ?? 0) + run.distance / 1000
      );
    }

    const batch = writeBatch(db);
    for (const shoe of activeShoes) {
      const total = Math.round((kmByShoe.get(shoe.id) ?? 0) * 10) / 10;
      const pct = shoe.maxKm > 0 ? total / shoe.maxKm : 0;
      batch.update(doc(db, "users", uid, "shoes", shoe.id), {
        totalKm: total,
        alert85Shown: pct >= 0.85,
        alert100Shown: pct >= 1.0,
      });
    }
    await settleWrite(batch.commit(), { label: "useShoes.reconcile" });

    return { totalRuns: runs.length, counted, olderWithoutShoe };
  }, [uid, activeShoes, defaultShoe]);

  return {
    shoes,
    activeShoes,
    defaultShoe,
    loading,
    error,
    retry,
    addShoe,
    retireShoe,
    unretireShoe,
    setDefault,
    setRole,
    updateMileage,
    reconcileMileageFromRuns,
  };
}

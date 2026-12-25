import { useCallback, useSyncExternalStore } from "react";
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  localDateString,
  parseLocalDate,
  addLocalDays,
} from "@/lib/dateHelpers";
import { ADAPTIVE_TDEE_DEFAULTS } from "@/lib/adaptiveTdee";
import {
  BODYWEIGHT_READ_LIMIT,
  collapseBodyweightLogs,
} from "@/lib/bodyweightLogs";
import { isActiveMealDoc } from "@/lib/mealTotals";
import {
  getIncompleteFoodDaysSnapshot,
  subscribeIncompleteFoodDays,
} from "@/lib/incompleteFoodDays";

interface Evidence {
  intakeByDay: { dateKey: string; kcal: number }[];
  weighIns: { dateKey: string; weightKg: number }[];
  loaded: boolean;
  /** A read was refused or failed, so `loaded` will not come. */
  failed: boolean;
}
const EMPTY: Evidence = {
  intakeByDay: [],
  weighIns: [],
  loaded: false,
  failed: false,
};
interface Entry {
  value: Evidence;
  listeners: Set<() => void>;
  stop: () => void;
}
// Home, Food and the daily snapshot share one pair of bounded subscriptions.
// No evidence outlives its last consumer or crosses an account/date boundary.
const entries = new Map<string, Entry>();

function buildIntakeRows(
  byDay: ReadonlyMap<string, number>,
  excluded: ReadonlySet<string>
): { dateKey: string; kcal: number }[] {
  const rows: { dateKey: string; kcal: number }[] = [];
  for (const [dateKey, kcal] of byDay) {
    if (!excluded.has(dateKey)) rows.push({ dateKey, kcal });
  }
  return rows;
}

function subscribe(uid: string, today: string, notify: () => void): () => void {
  const key = `${uid}/${today}`;
  let entry = entries.get(key);
  if (!entry) {
    entry = { value: EMPTY, listeners: new Set(), stop: () => {} };
    entries.set(key, entry);
    const owner = entry;
    let live = true;
    let mealsReady = false;
    let weightsReady = false;
    let rawIntakeByDay = new Map<string, number>();
    const publish = (patch: Partial<Evidence>) => {
      if (!live) return;
      owner.value = {
        ...owner.value,
        ...patch,
        loaded: mealsReady && weightsReady,
      };
      owner.listeners.forEach((listener) => listener());
    };
    const start = localDateString(
      addLocalDays(parseLocalDate(today), -ADAPTIVE_TDEE_DEFAULTS.windowDays)
    );
    const stopIncomplete = subscribeIncompleteFoodDays(uid, () => {
      if (!mealsReady) return;
      publish({
        intakeByDay: buildIntakeRows(
          rawIntakeByDay,
          getIncompleteFoodDaysSnapshot(uid)
        ),
      });
    });
    // Intake ends yesterday: today is not over. Read through today, its
    // 900 kcal by lunchtime counted as a whole day once it passed the
    // plausibility floor, pulled the learned TDEE down every afternoon
    // (2,400 read as 2,313) and back up at midnight, and the weekly step
    // took whichever the hour gave it. Weigh-ins still run through today.
    const stopMeals = onSnapshot(
      query(
        collection(db, "users", uid, "meals"),
        where("date", ">=", start),
        where("date", "<", today)
      ),
      (snapshot) => {
        const byDay = new Map<string, number>();
        for (const document of snapshot.docs) {
          const row = document.data();
          if (typeof row.date !== "string" || !isActiveMealDoc(row)) continue;
          const kcal =
            typeof row.totalCalories === "number" &&
            Number.isFinite(row.totalCalories)
              ? row.totalCalories
              : 0;
          byDay.set(row.date, (byDay.get(row.date) ?? 0) + kcal);
        }
        rawIntakeByDay = byDay;
        mealsReady = true;
        publish({
          intakeByDay: buildIntakeRows(
            rawIntakeByDay,
            getIncompleteFoodDaysSnapshot(uid)
          ),
        });
      },
      () => {
        rawIntakeByDay = new Map();
        mealsReady = false;
        publish({ intakeByDay: [], failed: true });
      }
    );
    const stopWeights = onSnapshot(
      query(
        collection(db, "users", uid, "bodyweightLogs"),
        where("date", ">=", start),
        where("date", "<=", today),
        orderBy("date", "desc"),
        limit(BODYWEIGHT_READ_LIMIT)
      ),
      (snapshot) => {
        const rows = collapseBodyweightLogs(
          snapshot.docs.map((document) => {
            const row = document.data();
            return {
              id: document.id,
              date: row.date,
              weight: row.weight,
              source: row.source,
              createdAt: row.createdAt,
              updatedAt: row.updatedAt,
            };
          })
        );
        weightsReady = true;
        publish({
          weighIns: rows.map((row) => ({
            dateKey: row.date,
            weightKg: row.weight,
          })),
        });
      },
      () => {
        weightsReady = false;
        publish({ weighIns: [], failed: true });
      }
    );
    owner.stop = () => {
      live = false;
      stopIncomplete();
      stopMeals();
      stopWeights();
    };
  }
  entry.listeners.add(notify);
  const owner = entry;
  return () => {
    owner.listeners.delete(notify);
    if (!owner.listeners.size) {
      owner.stop();
      entries.delete(key);
    }
  };
}

export function useAdaptiveEvidence(
  uid: string | null,
  today: string
): Evidence {
  const listen = useCallback(
    (notify: () => void) => (uid ? subscribe(uid, today, notify) : () => {}),
    [uid, today]
  );
  const snapshot = useCallback(
    () => (uid ? (entries.get(`${uid}/${today}`)?.value ?? EMPTY) : EMPTY),
    [uid, today]
  );
  return useSyncExternalStore(listen, snapshot, () => EMPTY);
}

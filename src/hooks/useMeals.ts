import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import {
  collection,
  query,
  orderBy,
  where,
  onSnapshot,
  doc,
  limit,
  startAfter,
  getDocs,
  serverTimestamp,
  runTransaction,
  Timestamp,
  QueryDocumentSnapshot,
} from "firebase/firestore";
import { noteActivitySnapshot } from "@/lib/activationTracker";
import { useLandingWrites } from "@/hooks/useLandingWrites";
import { useSharedRead } from "@/hooks/useSharedRead";
import { db } from "@/lib/firebase";
import { useUid } from "@/lib/auth";
import { activeMealDocs, sumMealTotals } from "@/lib/mealTotals";
import { validateFoodEntry } from "@/lib/foodValidation";
import {
  flushQueue,
  pendingDocumentWrites,
  queueDurableWrite,
  queuedWritesVersion,
  subscribeQueuedWrites,
} from "@/lib/offlineQueue";
import { logger } from "@/lib/logger";
import {
  clampFoodName,
  undoMealEntries,
  restoreMealEntries,
  hardDeleteMealWithPhoto,
} from "@/lib/mealEntry";
import { ATHLETE_MICRO_KEYS, type AthleteMicroKey } from "@/lib/microTargets";
import {
  keepStream,
  lingerStream,
  onceEach,
  registerSharedStreamReset,
} from "@/lib/sharedStreamRegistry";

export type MealMicros = Partial<Record<AthleteMicroKey, number>>;

export interface MealItem {
  name: string;
  portionSize: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
  sodium?: number;
  /** Optional athlete micronutrients & electrolytes (mg/mcg/g) from barcode
   *  labels, custom foods, or enriched entries. */
  micros?: MealMicros;
  /** F1d per-item locks: the fields of this item a person has set by
   *  hand, which a later automatic refinement must leave alone. */
  userEditedFields?: string[];
}

export interface Meal {
  id: string;
  date: string;
  foodName: string;
  items: MealItem[];
  totalCalories: number;
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  totalFiber?: number;
  totalSugar?: number;
  totalSodium?: number;
  totalMicros?: MealMicros;
  /** User-selected meal slot. When set, getMealCategory in Food.tsx uses this
   *  instead of the time-of-day heuristic. Persisted from the "+ Snacks" /
   *  "+ Breakfast" / ... targeting flow so a snack logged at 9am goes to
   *  Snacks, not Breakfast. */
  meal?: "breakfast" | "lunch" | "snacks" | "dinner";
  /* No photo field. A meal's photo is kept on the device, keyed by the
     meal's id (`src/lib/foodPhotoStore.ts`), and nothing about it is
     stored on the meal. Builds before Food9 uploaded the photo to Storage
     and wrote `photoUrl` and `photoPath` here; the owner had every one of
     those photos deleted (2026-11-21), and `parseMealDoc` reads neither
     field, so a document that still held one would show no photo rather
     than a deleted one. */
  confidence: string;
  createdAt: unknown;
  /** F5c — soft-delete sentinel. Set to a Firestore Timestamp when
   *  the user deletes the meal; null (or missing) for active meals.
   *  A soft-deleted meal is hard-deleted by the user's own "Delete
   *  permanently" in Settings → Recently Deleted, or by the server's
   *  `purgeSoftDeletedMeals` 30 days after this stamp; see the note on
   *  `deleteMeal`. Active-meals views filter by
   *  `!deletedAt` client-side (server-side `WHERE deletedAt == null`
   *  would miss docs that predate the field; lazy migration via
   *  `parseMealDoc` reads missing → null). */
  deletedAt?: unknown;
  /** F5b — bumped on every write to the meal doc (any source). Lazy-
   *  migration default is the doc's createdAt for docs predating
   *  this field. */
  updatedAt?: unknown;
  /** F5b — total write count for the meal (any source, internal /
   *  debug). Lazy-migration default is 0 at READ time (via
   *  parseMealDoc); the field is typed as optional so legacy test
   *  fixtures + alternative construction paths don't need to know
   *  the F5b contract. Treat as 0 when missing. */
  revisionCount?: number;
  /** F5b — count of MANUAL user edits via `editMeal()`. Drives the
   *  "Edited" pill UI in Food6 ci7. AI-refinement writes bump
   *  `revisionCount` but NOT `userEditCount` so the pill reads as
   *  "the user edited this" rather than "anything has touched this
   *  doc". Lazy-migration default is 0 at read time; optional in
   *  the type for the same reason as revisionCount above. */
  userEditCount?: number;
  /** F1d — per-field edit lock. Each time the user manually edits a
   *  field via editMeal(), that field's key is added to this array
   *  (deduped). Future AI-refinement code paths SHOULD skip any key
   *  in this set — the user has explicitly set the value and an
   *  automated refinement overwriting it would feel like a bug.
   *  Lazy-migration default is an empty array at read time. No
   *  consumer enforces this yet (no AI-refinement path exists);
   *  the field is populated now so when the consumer lands it can
   *  immediately gate on this array without a backfill. */
  userEditedFields?: string[];
}

/** F5a: payload accepted by `editMeal`. All fields optional — partial
 *  updates are valid (e.g. user only renames the foodName). Macro
 *  totals are validated against `foodValidation.ts` when present;
 *  values that trip the BLOCKED tier throw and the doc is not
 *  written. The WARN tier doesn't throw — UI surfaces the warning
 *  via its own confirmation flow, same as the create path. */
export interface EditMealUpdates {
  foodName?: string;
  items?: MealItem[];
  totalCalories?: number;
  totalProtein?: number;
  totalCarbs?: number;
  totalFat?: number;
  /** Scaled with the rest when a portion is corrected
   *  (`rescaleMealPortion`), so a fixed amount moves every figure. */
  totalFiber?: number;
  totalSugar?: number;
  totalSodium?: number;
  meal?: "breakfast" | "lunch" | "snacks" | "dinner";
}

/** Coerce a value to a finite number, defaulting to 0 */
function safeNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function parseMicroBag(raw: unknown): MealMicros | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const out: MealMicros = {};
  let any = false;
  for (const key of ATHLETE_MICRO_KEYS) {
    const n = Number(record[key]);
    if (Number.isFinite(n) && n > 0) {
      out[key] = n;
      any = true;
    }
  }
  return any ? out : undefined;
}

/* Exported so the range-scoped and archive queries parse meal docs with
   THIS function rather than a second copy of it — the shape of a meal doc
   is one decision, and a parser that drifts is the mirror-parity failure
   this repo pays for most often. */
export function parseMealDoc(id: string, raw: Record<string, unknown>): Meal {
  const totalMicros = parseMicroBag(raw.totalMicros);
  return {
    id,
    date: typeof raw.date === "string" ? raw.date : "",
    foodName: typeof raw.foodName === "string" ? raw.foodName : "",
    items: Array.isArray(raw.items) ? (raw.items as MealItem[]) : [],
    totalCalories: safeNum(raw.totalCalories),
    totalProtein: safeNum(raw.totalProtein),
    totalCarbs: safeNum(raw.totalCarbs),
    totalFat: safeNum(raw.totalFat),
    totalFiber: raw.totalFiber != null ? safeNum(raw.totalFiber) : undefined,
    totalSugar: raw.totalSugar != null ? safeNum(raw.totalSugar) : undefined,
    totalSodium: raw.totalSodium != null ? safeNum(raw.totalSodium) : undefined,
    ...(totalMicros ? { totalMicros } : {}),
    // Preserve the user-selected meal slot — without this the field was
    // being written to Firestore but stripped on read, so `+ Snacks`
    // flow always fell through to the breakfast/lunch/dinner time
    // heuristic in Food.tsx:getMealCategory and landed in the wrong
    // section. Narrow to the four valid values to keep downstream
    // switches exhaustive.
    meal:
      raw.meal === "breakfast" ||
      raw.meal === "lunch" ||
      raw.meal === "snacks" ||
      raw.meal === "dinner"
        ? raw.meal
        : undefined,
    confidence: typeof raw.confidence === "string" ? raw.confidence : "",
    createdAt: raw.createdAt,
    // F5c: missing field is interpreted as active (null). Restored
    // meals also carry deletedAt: null after the restore write.
    deletedAt: raw.deletedAt ?? null,
    // F5b: lazy migration. Docs predating the field get sensible
    // defaults at read time so the UI doesn't need to branch on
    // "field missing" anywhere downstream — only on the counter
    // value itself. updatedAt defaults to createdAt so "last
    // modified" comparisons work for unmigrated docs without a
    // separate flag check.
    updatedAt: raw.updatedAt ?? raw.createdAt,
    revisionCount:
      typeof raw.revisionCount === "number" ? raw.revisionCount : 0,
    userEditCount:
      typeof raw.userEditCount === "number" ? raw.userEditCount : 0,
    // F1d: defensive read — field is an array of strings (field keys
    // the user has manually edited). Anything else (missing, wrong
    // type, non-string entries) defaults to an empty array so
    // downstream consumers can iterate without guards.
    userEditedFields: Array.isArray(raw.userEditedFields)
      ? (raw.userEditedFields as unknown[]).filter(
          (k): k is string => typeof k === "string"
        )
      : [],
  };
}

const MEALS_PAGE_SIZE = 400;

interface MealsStreamSnapshot {
  answered: boolean;
  meals: Meal[];
  lastDoc: QueryDocumentSnapshot | null;
  hasMore: boolean;
  error: string | null;
  serverConfirmed: boolean;
}

const EMPTY_MEALS_SNAPSHOT: MealsStreamSnapshot = {
  answered: false,
  meals: [],
  lastDoc: null,
  hasMore: false,
  error: null,
  serverConfirmed: false,
};

const askingAgain = onceEach<MealsStreamSnapshot>(
  (snapshot) => snapshot.error !== null,
  (snapshot) => ({ ...snapshot, answered: false, error: null })
);

interface SharedMealsStream {
  scope: string;
  uid: string;
  from: string | undefined;
  to: string | undefined;
  gen: number;
  snapshot: MealsStreamSnapshot;
  /** Readers whose refresh has not been answered, and what they see until it
   *  is. Everyone else keeps `snapshot`. */
  refreshing: { by: Set<object>; snapshot: MealsStreamSnapshot } | null;
  listeners: Set<() => void>;
  waiters: Array<() => void>;
  unsubscribe: (() => void) | null;
}

const sharedMealsStreams = new Map<string, SharedMealsStream>();

registerSharedStreamReset(() => {
  for (const stream of sharedMealsStreams.values()) {
    stream.gen += 1;
    stream.unsubscribe?.();
    stream.unsubscribe = null;
    resolveMealsWaiters(stream);
    stream.listeners.clear();
  }
  sharedMealsStreams.clear();
});

/** Diagnostic/test helper: count of live shared meals streams currently open. */
export function activeSharedMealsStreamCount(): number {
  return sharedMealsStreams.size;
}

function emitMealsStream(stream: SharedMealsStream) {
  for (const listener of stream.listeners) listener();
}

function resolveMealsWaiters(stream: SharedMealsStream) {
  const waiters = stream.waiters.splice(0);
  for (const resolve of waiters) resolve();
}

/** `refreshedBy` is the reader that asked for a read already answered. */
function attachMealsStream(stream: SharedMealsStream, refreshedBy?: object) {
  stream.unsubscribe?.();
  stream.unsubscribe = null;
  const myGen = ++stream.gen;
  if (refreshedBy) {
    stream.refreshing = {
      by: new Set(stream.refreshing?.by).add(refreshedBy),
      snapshot: { ...stream.snapshot, answered: false },
    };
    emitMealsStream(stream);
  }
  let firstSnapshot = true;
  let confirmed = false;
  let wasAnswered = false;
  const mealsRef = collection(db, "users", stream.uid, "meals");
  const q =
    stream.from && stream.to
      ? query(
          mealsRef,
          where("date", ">=", stream.from),
          where("date", "<=", stream.to),
          orderBy("date", "desc")
        )
      : query(mealsRef, orderBy("createdAt", "desc"), limit(MEALS_PAGE_SIZE));
  stream.unsubscribe = onSnapshot(
    q,
    { includeMetadataChanges: true },
    (result) => {
      if (stream.gen !== myGen) return;
      // The server agreeing with the cache changes no meal: keep the list as
      // it is, so nothing drawn from it is worked out again.
      stream.refreshing = null;
      const unchanged = wasAnswered && result.docChanges?.().length === 0;
      wasAnswered = true;
      stream.snapshot = {
        answered: true,
        meals: unchanged
          ? stream.snapshot.meals
          : result.docs.map((d) =>
              parseMealDoc(d.id, d.data() as Record<string, unknown>)
            ),
        lastDoc: result.docs.at(-1) ?? null,
        hasMore: !stream.from && result.docs.length >= MEALS_PAGE_SIZE,
        error: null,
        serverConfirmed:
          !result.metadata.fromCache && !result.metadata.hasPendingWrites,
      };
      // Until the server has answered, what arrives is the diary being read,
      // meals logged on another device among it, and not meals being logged;
      // only one saved here since and still on its way is new.
      if (stream.from && !confirmed)
        noteActivitySnapshot(
          "food",
          stream.uid,
          result.docs
            .filter((d) => firstSnapshot || !d.metadata?.hasPendingWrites)
            .map((d) => d.id),
          { baseline: true }
        );
      firstSnapshot = false;
      confirmed ||= !result.metadata.fromCache;
      noteActivitySnapshot(
        "food",
        stream.uid,
        result.docs.map((d) => d.id)
      );
      emitMealsStream(stream);
      resolveMealsWaiters(stream);
    },
    (err) => {
      if (stream.gen !== myGen) return;
      logger.error("[useMeals] snapshot subscription failed", err);
      stream.refreshing = null;
      stream.snapshot = {
        answered: true,
        meals: stream.snapshot.meals,
        lastDoc: null,
        hasMore: false,
        error: "Couldn’t load your food diary.",
        serverConfirmed: false,
      };
      emitMealsStream(stream);
      resolveMealsWaiters(stream);
    }
  );
}

/**
 * The stream that answers a window: its own, or an open one whose days
 * include it. Home's week and today's reminders lie inside the four weeks
 * the energy target learns from, so the three are one listener. A borrower
 * holds the stream as its own readers do, so it stays while either is on it.
 */
function mealsStreamFor(
  uid: string,
  from: string | undefined,
  to: string | undefined
): SharedMealsStream | undefined {
  const exact = sharedMealsStreams.get(mealsScope(uid, from, to));
  if (exact || !from || !to) return exact;
  for (const stream of sharedMealsStreams.values())
    if (
      stream.uid === uid &&
      stream.from &&
      stream.to &&
      stream.from <= from &&
      stream.to >= to
    )
      return stream;
  return undefined;
}

const mealsScope = (
  uid: string,
  from: string | undefined,
  to: string | undefined
) => `${uid}:${from ?? ""}:${to ?? ""}`;

/**
 * A window's meals, live, for a reader that is not a component, deleted ones
 * included and not this phone's unsynced ones. `onChange` is called at once
 * when they are already held, then as they change; `onError` when the read
 * fails.
 */
export function subscribeMealsWindow(
  uid: string,
  from: string,
  to: string,
  onChange: (meals: Meal[]) => void,
  onError: () => void = () => {}
): () => void {
  let held: Meal[] | null = null;
  let failed = false;
  const deliver = () => {
    const snapshot = getMealsStreamSnapshot(uid, from, to);
    if (!snapshot.answered) return;
    if (snapshot.error) {
      if (!failed) onError();
      failed = true;
      held = null;
      return;
    }
    failed = false;
    if (snapshot.meals === held) return;
    held = snapshot.meals;
    onChange(held.filter((meal) => meal.date >= from && meal.date <= to));
  };
  const stop = subscribeMealsStream(uid, from, to, deliver);
  if (held === null && !failed) deliver();
  return stop;
}

function subscribeMealsStream(
  uid: string | null,
  from: string | undefined,
  to: string | undefined,
  listener: () => void
): () => void {
  if (!uid) return () => {};
  let stream = mealsStreamFor(uid, from, to);
  if (!stream) {
    const scope = mealsScope(uid, from, to);
    stream = {
      scope,
      uid,
      from,
      to,
      gen: 0,
      snapshot: EMPTY_MEALS_SNAPSHOT,
      refreshing: null,
      listeners: new Set(),
      waiters: [],
      unsubscribe: null,
    };
    sharedMealsStreams.set(scope, stream);
  }
  const bound = stream;
  keepStream(bound);
  bound.listeners.add(listener);
  // A failed read has ended, whoever is still on it: a screen that joins, or
  // comes back, asks again rather than being handed the failure.
  if (!bound.unsubscribe || bound.snapshot.error) {
    if (bound.snapshot.error) {
      bound.snapshot = askingAgain(bound.snapshot);
      emitMealsStream(bound);
    }
    attachMealsStream(bound);
  }
  return () => {
    bound.listeners.delete(listener);
    const { scope } = bound;
    if (bound.listeners.size > 0 || sharedMealsStreams.get(scope) !== bound)
      return;
    const close = () => {
      bound.gen += 1;
      bound.unsubscribe?.();
      bound.unsubscribe = null;
      resolveMealsWaiters(bound);
      if (sharedMealsStreams.get(scope) === bound) {
        sharedMealsStreams.delete(scope);
      }
    };
    if (bound.snapshot.error) close();
    else lingerStream(bound, uid, close);
  };
}

function getMealsStreamSnapshot(
  uid: string | null,
  from: string | undefined,
  to: string | undefined,
  reader?: object
): MealsStreamSnapshot {
  const stream = uid ? mealsStreamFor(uid, from, to) : undefined;
  if (!stream) return EMPTY_MEALS_SNAPSHOT;
  return reader && stream.refreshing?.by.has(reader)
    ? stream.refreshing.snapshot
    : stream.snapshot;
}

/** Food supplies the window needed by the selected day, its week and
 * recent suggestions. History callers can keep the existing paged query.
 * Concurrent consumers for the same `(uid, from, to)` share one ref-counted
 * Firestore listener. */
export function useMeals(dateWindow?: { from: string; to: string }) {
  const uid = useUid();
  const from = dateWindow?.from;
  const to = dateWindow?.to;

  const subscribe = useCallback(
    (listener: () => void) => subscribeMealsStream(uid, from, to, listener),
    [uid, from, to]
  );
  // Who is asking, so that a refresh is loading for this reader alone.
  const [reader] = useState(() => ({}));
  const getSnapshot = useCallback(
    () => getMealsStreamSnapshot(uid, from, to, reader),
    [uid, from, to, reader]
  );
  const snapshot = useSharedRead(subscribe, getSnapshot, askingAgain, reader);

  const refresh = useCallback(
    () =>
      new Promise<void>((resolve) => {
        if (!uid) {
          resolve();
          return;
        }
        const stream = mealsStreamFor(uid, from, to);
        if (!stream) {
          resolve();
          return;
        }
        stream.waiters.push(resolve);
        attachMealsStream(stream, reader);
      }),
    [uid, from, to, reader]
  );

  const queueVersion = useSyncExternalStore(
    subscribeQueuedWrites,
    queuedWritesVersion,
    queuedWritesVersion
  );

  const pendingMeals = useMemo(() => {
    void queueVersion;
    return uid ? pendingDocumentWrites(uid, `users/${uid}/meals`) : [];
  }, [uid, queueVersion]);

  const landingMeals = useLandingWrites(pendingMeals, snapshot.meals, uid);

  const allMeals = useMemo(() => {
    const byId = new Map(
      (uid ? snapshot.meals : []).map((meal) => [meal.id, meal])
    );
    for (const pending of [...landingMeals, ...pendingMeals]) {
      byId.set(
        pending.id,
        parseMealDoc(pending.id, {
          ...(pending.merge ? byId.get(pending.id) : {}),
          ...pending.data,
        })
      );
    }
    return [...byId.values()].filter(
      (meal) => (!from || meal.date >= from) && (!to || meal.date <= to)
    );
  }, [uid, snapshot.meals, from, to, pendingMeals, landingMeals]);
  const meals = useMemo(() => activeMealDocs(allMeals), [allMeals]);
  const deletedMeals = useMemo(
    () => allMeals.filter((meal) => !!meal.deletedAt),
    [allMeals]
  );
  const loading = !!uid && !snapshot.answered;
  const error = uid ? snapshot.error : null;
  // Empty cached results and optimistic durable deletes are useful to draw,
  // but cannot erase a previously saved daily count. Confirmation belongs to
  // the current account/window/retry and waits for both write queues to settle.
  const serverConfirmed =
    !!uid &&
    !loading &&
    !error &&
    snapshot.serverConfirmed === true &&
    pendingMeals.length === 0 &&
    landingMeals.length === 0;
  const hasMore = !!uid && snapshot.hasMore;
  const lastDoc = uid ? snapshot.lastDoc : null;
  const loadMore = useCallback(async () => {
    if (!uid || from || !lastDoc || !hasMore) return;
    const stream = mealsStreamFor(uid, from, to);
    const startGen = stream?.gen;
    const result = await getDocs(
      query(
        collection(db, "users", uid, "meals"),
        orderBy("createdAt", "desc"),
        startAfter(lastDoc),
        limit(MEALS_PAGE_SIZE)
      )
    );
    const data = result.docs.map((d) =>
      parseMealDoc(d.id, d.data() as Record<string, unknown>)
    );
    const current = mealsStreamFor(uid, from, to);
    if (current && current.gen === startGen) {
      current.snapshot = {
        ...current.snapshot,
        meals: [...current.snapshot.meals, ...data],
        lastDoc: result.docs.at(-1) ?? null,
        hasMore: result.docs.length >= MEALS_PAGE_SIZE,
      };
      emitMealsStream(current);
    }
  }, [uid, from, to, lastDoc, hasMore]);

  // F5c — soft-delete: queues `deletedAt: Timestamp.now()` instead
  // of removing the doc. Restoration clears `deletedAt`.
  //
  // A soft-deleted meal is hard-deleted 30 days after its `deletedAt` by
  // the server's hourly `purgeSoftDeletedMeals` (functions/lib/mealPurge.js,
  // F5c's STATUS; before then nothing purged, and this comment
  // once claimed a 24-hour job that never existed), sooner if the user taps
  // "Delete permanently" in Settings → Recently Deleted (`hardDeleteMeal`),
  // or with the account. Until then the archive lists it, with the days it
  // has left, and it can be restored.
  //
  // Existing call sites (Food.tsx) keep their 3-second in-session
  // undo timer in front of this call, so the soft-delete only fires
  // after the user has had a chance to undo. That's the in-session
  // toast surface; the Recently-Deleted Settings archive covers
  // recovery for the 30 days after it.
  const deleteMeal = useCallback(
    async (mealId: string) => {
      if (!uid) return;
      await undoMealEntries(uid, [mealId]);
    },
    [uid]
  );

  const restoreMeal = useCallback(
    async (mealId: string) => {
      if (!uid) return;
      await restoreMealEntries(uid, [mealId]);
    },
    [uid]
  );

  /**
   * F5a — partial update for a single meal doc. Atomic via Firestore
   * transaction so the counter bumps and field updates land together
   * even under concurrent writes. Bumps BOTH `revisionCount` (any
   * write) AND `userEditCount` (manual edit signal that drives the
   * Food6 ci7 "Edited" pill); AI-refinement code paths bump only
   * `revisionCount` and should NOT call through this function.
   *
   * Validates macro totals against the same `validateFoodEntry` floor
   * the create path uses — BLOCKED-tier values throw and the doc
   * is not written. WARN-tier values are returned to the caller via
   * the result so the UI can run its own confirmation flow before
   * retrying with `force=true` (mirrors the NL parse pattern).
   *
   * Lazy migration: if the doc predates the F5b counters (missing
   * `revisionCount` / `userEditCount`), the transaction reads them
   * as 0 and writes back 1.
   */
  const editMeal = useCallback(
    async (mealId: string, updates: EditMealUpdates): Promise<void> => {
      if (!uid) throw new Error("Not authenticated");

      // Validate against the create-path floor when macros are
      // present. We only block on the hard ceiling; WARN-tier values
      // are out of scope for this hook (UI flow handles them).
      const validation = validateFoodEntry({
        calories: updates.totalCalories,
        protein: updates.totalProtein,
        carbs: updates.totalCarbs,
        fat: updates.totalFat,
      });
      if (validation.kind === "blocked") {
        throw new Error(validation.reason);
      }

      const sanitizedUpdates: EditMealUpdates = {
        ...updates,
        ...(typeof updates.foodName === "string"
          ? { foodName: clampFoodName(updates.foodName) }
          : {}),
      };

      const collectionPath = `users/${uid}/meals`;
      const isPendingInQueue = pendingDocumentWrites(uid, collectionPath).some(
        (entry) => entry.id === mealId
      );
      const isOffline =
        typeof navigator !== "undefined" && navigator.onLine === false;

      const queueOfflineEdit = () => {
        const existing = allMeals.find((m) => m.id === mealId);
        if (!existing) throw new Error("Meal not found");
        const currentRevision =
          typeof existing.revisionCount === "number"
            ? existing.revisionCount
            : 0;
        const currentUserEdit =
          typeof existing.userEditCount === "number"
            ? existing.userEditCount
            : 0;
        const currentLocks = Array.isArray(existing.userEditedFields)
          ? existing.userEditedFields.filter(
              (k): k is string => typeof k === "string"
            )
          : [];
        const nextLocks = Array.from(
          new Set<string>([...currentLocks, ...Object.keys(updates)])
        );
        queueDurableWrite(
          uid,
          collectionPath,
          mealId,
          {
            ...sanitizedUpdates,
            updatedAt: Timestamp.now(),
            revisionCount: currentRevision + 1,
            userEditCount: currentUserEdit + 1,
            userEditedFields: nextLocks,
          },
          true
        );
        if (typeof navigator !== "undefined" && navigator.onLine) {
          void flushQueue(db, uid).catch(() => {});
        }
      };

      if (isPendingInQueue || isOffline) {
        queueOfflineEdit();
        return;
      }

      const ref = doc(db, "users", uid, "meals", mealId);
      try {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) throw new Error("Meal not found");
          const current = snap.data() as Record<string, unknown>;
          const currentRevision =
            typeof current.revisionCount === "number"
              ? current.revisionCount
              : 0;
          const currentUserEdit =
            typeof current.userEditCount === "number"
              ? current.userEditCount
              : 0;
          // F1d: union of existing locks + the keys of THIS update.
          // Deduped via Set. Defensive on the existing value: anything
          // not an array of strings is treated as empty so a corrupted
          // doc doesn't propagate junk.
          const currentLocks = Array.isArray(current.userEditedFields)
            ? (current.userEditedFields as unknown[]).filter(
                (k): k is string => typeof k === "string"
              )
            : [];
          const nextLocks = Array.from(
            new Set<string>([...currentLocks, ...Object.keys(updates)])
          );
          tx.update(ref, {
            ...sanitizedUpdates,
            updatedAt: serverTimestamp(),
            revisionCount: currentRevision + 1,
            userEditCount: currentUserEdit + 1,
            userEditedFields: nextLocks,
          });
        });
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (
          code === "unavailable" ||
          (typeof navigator !== "undefined" && navigator.onLine === false)
        ) {
          queueOfflineEdit();
          return;
        }
        throw err;
      }
    },
    [uid, allMeals]
  );

  /** Hard-delete — ends the 30-day soft-delete window now. Reserved for
   *  the Settings recently-deleted page's "Delete permanently" action;
   *  callers OUTSIDE that surface should call `deleteMeal` instead. The
   *  server's purge (functions/lib/mealPurge.js) deletes the same document
   *  when the 30 days are up; it cannot reach the phone, so the photo
   *  below is left to the photo store's 90-day sweep in that case.
   *
   *  Food9: also drops the meal's device-local photo. This is the
   *  delete-on-delete the Storage implementation never had — a photo
   *  uploaded there outlived its meal forever, and only the
   *  account-deletion prefix sweep ever removed it. Deliberately NOT
   *  done in the soft `deleteMeal`: restore from Recently Deleted has to
   *  be lossless, so the blob outlives the soft delete and is collected
   *  by the retention sweep instead. */
  const hardDeleteMeal = useCallback(
    async (mealId: string) => {
      if (!uid) throw new Error("Sign in again before deleting this meal.");
      await hardDeleteMealWithPhoto(uid, mealId);
    },
    [uid]
  );

  const getMealsForDate = useCallback(
    (date: string) => {
      return meals.filter((m) => m.date === date);
    },
    [meals]
  );

  // Routed through the shared sumMealTotals util, which Food's day also sums
  // its visible meals with, so the two cannot drift. If you're
  // adding a new macro (fibre, sugar, sodium, something new), update
  // mealTotals.ts — every caller gets it for free.
  const getDailyTotals = useCallback(
    (date: string) => sumMealTotals(meals.filter((m) => m.date === date)),
    [meals]
  );

  return {
    meals,
    deletedMeals,
    loading,
    error,
    serverConfirmed,
    refresh,
    hasMore,
    loadMore,
    deleteMeal,
    restoreMeal,
    hardDeleteMeal,
    editMeal,
    getMealsForDate,
    getDailyTotals,
  };
}

import { useState, useEffect, useCallback, useRef } from "react";
import {
  collection,
  query,
  orderBy,
  onSnapshot,
  doc,
  Timestamp,
  increment,
} from "firebase/firestore";
import { setDocGuarded, deleteDocGuarded } from "@/lib/firestoreWrite";
import { settleWrite } from "@/lib/settleWrite";
import { db } from "@/lib/firebase";
import { useUid } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { track as trackFoodEvent } from "@/lib/foodAnalytics";
import {
  isKeptFood,
  parseRecipeData,
  type FoodKind,
  type RecipeData,
} from "@/lib/recipeMath";

export { isKeptFood, type FoodKind };

export interface FoodFavourite {
  id: string;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
  sodium?: number;
  micros?: Record<string, number>;
  servingSize: string;
  lastUsed: Timestamp;
  useCount: number;
  timeOfDay: "morning" | "midday" | "evening" | "any";
  source: "manual" | "photo" | "barcode" | "search" | "nl";
  /** The product's barcode, for a product typed in after a scan found
   *  nothing (F2d). The scanner looks here before Open Food Facts, so the
   *  next scan of the same pack finds it. */
  barcode?: string;
  /** How the food got here. Absent (or "pantry") is the learned cache
   *  that logging fills on its own; "custom" is a food the person typed
   *  in on purpose in My foods, "recipe" a dish they built there. */
  kind?: FoodKind;
  /** Kept on purpose: never evicted by the pantry's soft cap. */
  pinned?: boolean;
  /** A recipe's ingredients and pot; its top-level figures are one serving. */
  recipe?: RecipeData;
}

export interface CustomFoodInput {
  name: string;
  servingSize: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
}

export interface RecipeInput {
  name: string;
  recipe: RecipeData;
  /** One serving's figures, worked out by the caller (`scaleRecipePortion`). */
  perServing: Omit<CustomFoodInput, "name" | "servingSize">;
}

/** Pantry collection ceiling. Once the user has accumulated >50
 *  distinct favourited foods, snapshot-driven eviction prunes back
 *  to 50 by selecting the lowest-useCount entry (oldest-lastUsed
 *  tie-break). The lowest-useCount-first sort naturally targets
 *  useCount=1 "fossil" entries before pruning higher-tier items,
 *  so a single sort rule handles both the soft ceiling and the
 *  fossil prune the round-3 grill specced separately. */
const SOFT_CAP = 50;

/** Eviction debounce. Avoids burst-deletes during high-volume
 *  meal-log sessions — multiple addFavourite calls within 500ms
 *  collapse to a single eviction pass after the snapshot settles. */
const EVICTION_DEBOUNCE_MS = 500;

/** Minimum useCount required for a favourite to surface as a Quick
 *  Add chip. Locked in the F2d grill: graduation gate of 2 prevents
 *  one-off entries (typos, single tries) from cluttering the row.
 *  NL typeahead deliberately bypasses this gate (PR 4) — typing the
 *  first 2 chars is an explicit intent signal that the chip surface
 *  doesn't have. */
const GRADUATION_THRESHOLD = 2;

function getTimeOfDay(hour: number): "morning" | "midday" | "evening" {
  if (hour < 11) return "morning";
  if (hour < 16) return "midday";
  return "evening";
}

/** Unicode-safe doc-id key. Previous version stripped all non-ASCII
 *  (`[^a-z0-9]/g`) which silently locked out users logging CJK,
 *  Cyrillic, Arabic, or accented Spanish meals — `name.replace(...)`
 *  collapsed to "" and addFavourite no-op'd. NFKC normalises
 *  combining accents, then we replace whitespace + slashes (the
 *  Firestore doc-id reserved chars) with `_`. */
function makeKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[\s/\\]+/g, "_");
}

function safeNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

function parseMicrosRecord(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, number> = {};
  let any = false;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) {
      out[k] = n;
      any = true;
    }
  }
  return any ? out : undefined;
}

function recipeField(raw: unknown): { recipe?: RecipeData } {
  const recipe = parseRecipeData(raw);
  return recipe ? { recipe } : {};
}

/** The fields that make a food a kept one, carried by every rewrite. */
function keptFields(f: FoodFavourite) {
  return {
    ...(f.kind ? { kind: f.kind } : {}),
    ...(f.pinned ? { pinned: true } : {}),
    ...(f.recipe ? { recipe: f.recipe } : {}),
  };
}

function parseFavouriteDoc(
  id: string,
  raw: Record<string, unknown>
): FoodFavourite {
  const tod = raw.timeOfDay;
  const timeOfDay: FoodFavourite["timeOfDay"] =
    tod === "morning" || tod === "midday" || tod === "evening" || tod === "any"
      ? tod
      : "any";
  const src = raw.source;
  const source: FoodFavourite["source"] =
    src === "photo" || src === "barcode" || src === "search" || src === "nl"
      ? src
      : "manual";
  const micros = parseMicrosRecord(raw.micros);
  return {
    id,
    name: typeof raw.name === "string" ? raw.name : "",
    calories: safeNum(raw.calories),
    protein: safeNum(raw.protein),
    carbs: safeNum(raw.carbs),
    fat: safeNum(raw.fat),
    fiber: raw.fiber == null ? undefined : safeNum(raw.fiber),
    sugar: raw.sugar == null ? undefined : safeNum(raw.sugar),
    sodium: raw.sodium == null ? undefined : safeNum(raw.sodium),
    ...(micros ? { micros } : {}),
    servingSize:
      typeof raw.servingSize === "string" ? raw.servingSize : "1 serving",
    lastUsed:
      raw.lastUsed instanceof Timestamp
        ? raw.lastUsed
        : Timestamp.fromMillis(0),
    useCount: safeNum(raw.useCount),
    timeOfDay,
    source,
    ...(typeof raw.barcode === "string" && raw.barcode
      ? { barcode: raw.barcode }
      : {}),
    ...(raw.kind === "pantry" || raw.kind === "custom" || raw.kind === "recipe"
      ? { kind: raw.kind }
      : {}),
    ...(raw.pinned === true ? { pinned: true } : {}),
    ...recipeField(raw.recipe),
  };
}

const NO_FAVOURITES: FoodFavourite[] = [];

export function useFoodFavourites() {
  const uid = useUid();
  const { isOnline } = useOnlineStatus();
  const [snapshot, setSnapshot] = useState<{
    uid: string;
    favourites: FoodFavourite[];
    error: string | null;
  } | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  // A previous account's pantry must never drive quick-add or eviction.
  const ownsSnapshot = !!uid && snapshot?.uid === uid;
  const favourites = ownsSnapshot ? snapshot.favourites : NO_FAVOURITES;
  const error = ownsSnapshot ? snapshot.error : null;
  const loading = !!uid && !ownsSnapshot;
  const retry = useCallback(() => {
    setSnapshot(null);
    setRetryToken((n) => n + 1);
  }, []);
  /** Re-entrancy guard for eviction. The snapshot can re-fire while
   *  a deleteDoc is in flight — without the guard, the effect would
   *  pick the same target (still present in the cached snapshot) and
   *  fire a second delete on the same id. Flipped true on schedule,
   *  cleared in the delete's finally. */
  const evictingRef = useRef(false);
  /** Previous-snapshot lookup keyed by doc id. Graduation detection
   *  diffs current snapshot against this map. */
  const previousByIdRef = useRef<Map<string, FoodFavourite>>(new Map());
  /** Skip graduation detection on the first snapshot — existing
   *  useCount=5+ items from prior sessions must not all "graduate"
   *  on every login. The flag flips true after the initial snapshot
   *  lands; from then on, transitions across the threshold fire
   *  graduation events. */
  const initialSnapshotSeenRef = useRef(false);

  useEffect(() => {
    initialSnapshotSeenRef.current = false;
    previousByIdRef.current = new Map();
    if (!uid) return;
    let active = true;

    const ref = collection(db, "users", uid, "foodFavourites");
    // Firestore order by useCount desc — coarse sort, cheap, single
    // index. Secondary tie-break by lastUsed desc happens client-side
    // in the snapshot handler to avoid the composite index requirement —
    // favourites are <50 docs per user, in-memory sort is free.
    const q = query(ref, orderBy("useCount", "desc"));

    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!active) return;
        const parsed = snap.docs.map((d) =>
          parseFavouriteDoc(d.id, d.data() as Record<string, unknown>)
        );
        // Stable tie-break on equal useCount: most-recently used wins.
        parsed.sort((a, b) => {
          if (b.useCount !== a.useCount) return b.useCount - a.useCount;
          return b.lastUsed.toMillis() - a.lastUsed.toMillis();
        });

        // Graduation detection: diff current vs previous snapshot
        // for `< 2 → >= 2` transitions. Skipped on the initial
        // snapshot so prior-session high-useCount items don't all
        // fire on first load. The inequality (rather than `=== 2`)
        // catches multi-increment jumps — offline sync can deliver
        // useCount 1 → 3 in a single snapshot.
        //
        // Emits analytics ONLY. This block also incremented a
        // `graduationToken` for "consumer-side coachmark trigger"
        // until 2026-08-12; no consumer ever existed, and no such
        // coachmark was ever specced — no design, no reserved key,
        // nothing in the plan file. The rest of graduation shipped
        // and works without it (this event, the funnel splits, the
        // useCount>=2 filtering). Deleted rather than annotated:
        // it was speculative state re-rendering every consumer of
        // this hook to drive UI nobody had designed.
        if (initialSnapshotSeenRef.current) {
          for (const fav of parsed) {
            const prev = previousByIdRef.current.get(fav.id);
            const wasBelow = (prev?.useCount ?? 0) < 2;
            const isAtOrAbove = fav.useCount >= 2;
            if (wasBelow && isAtOrAbove) {
              // Never the favourite's id: it is the food's name
              // (`makeKey`), so sending it sent what was typed.
              trackFoodEvent("food_pantry_graduated", {
                useCount: fav.useCount,
                source: fav.source,
              });
            }
          }
        } else {
          initialSnapshotSeenRef.current = true;
        }
        previousByIdRef.current = new Map(parsed.map((f) => [f.id, f]));

        setSnapshot({ uid, favourites: parsed, error: null });
      },
      // Favourites are a "nice to have" quick-log surface — if the
      // subscription fails, drop loading so the UI doesn't hang, preserve any
      // cached list, and expose the error so sheets can show Retry instead of
      // a false empty state.
      (err) => {
        if (!active) return;
        logger.error("[useFoodFavourites] snapshot subscription failed", err);
        setSnapshot((previous) => ({
          uid,
          favourites: previous?.uid === uid ? previous.favourites : [],
          error: "Couldn’t load your saved foods.",
        }));
      }
    );

    return () => {
      active = false;
      unsub();
    };
  }, [uid, retryToken]);

  /** Snapshot-driven eviction. Runs when the favourites snapshot
   *  delivers >SOFT_CAP entries, debounced to merge bursts. Lives
   *  here (not inside addFavourite) for two reasons:
   *    1. The post-increment snapshot reflects server-authoritative
   *       useCount values; picking an eviction target from local
   *       state inside addFavourite reads a stale view and can
   *       delete a doc that just graduated.
   *    2. Eviction is housekeeping, not user-critical. Decoupling
   *       it from the write path means an eviction failure can't
   *       bubble into the meal-save UX.
   *
   *  Online-only — when offline the local Firestore cache lags the
   *  server (pending increments not yet ack'd), and an eviction
   *  pick from stale data risks deleting the wrong doc. Eviction
   *  catches up when connectivity restores and the next snapshot
   *  delivers fresh state. */
  useEffect(() => {
    if (!uid) return;
    if (!isOnline) return;
    if (evictingRef.current) return;
    // Foods saved by hand (My foods, recipes, pinned) are never
    // candidates and never count toward the cap: someone with sixty
    // recipes still has fifty learned foods' room.
    const evictable = favourites.filter((f) => !isKeptFood(f));
    if (evictable.length <= SOFT_CAP) return;

    // Lowest useCount first; tie-break by oldest lastUsed. Selects
    // useCount=1 "fossils" before higher-tier items naturally, so
    // no separate fossil-prune pass is needed.
    const sorted = [...evictable].sort((a, b) => {
      if (a.useCount !== b.useCount) return a.useCount - b.useCount;
      return a.lastUsed.toMillis() - b.lastUsed.toMillis();
    });
    const target = sorted[0];

    const timer = setTimeout(async () => {
      evictingRef.current = true;
      try {
        await deleteDocGuarded(
          doc(db, "users", uid, "foodFavourites", target.id)
        );
        trackFoodEvent("food_pantry_eviction", {
          useCount: target.useCount,
          totalBefore: favourites.length,
        });
      } catch (err) {
        logger.error("[useFoodFavourites] eviction delete failed", err);
      } finally {
        evictingRef.current = false;
      }
    }, EVICTION_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [favourites, isOnline, uid]);

  /** Returns favourites filtered to time-of-day relevance, capped at
   *  `limit`. Two-tier ordering inside the cap:
   *    1. Exact-time matches (eg. tod === "morning") first, ranked by
   *       useCount desc → lastUsed desc.
   *    2. "any"-tagged items next, same ranking.
   *    3. Backfill with top-used non-matching items if still under limit.
   *  Without the two-tier split, a high-useCount "any" item would push
   *  out the user's actual morning routine — the time-of-day signal
   *  must come first within the cap.
   *
   *  Graduation gate (useCount >= 2) applied here so the Quick Add
   *  chip surface stays free of one-off entries. NL typeahead reads
   *  `favourites` directly and bypasses this filter (PR 4). */
  const getTimeRelevant = useCallback(
    (hour: number, limit = 5) => {
      const tod = getTimeOfDay(hour);
      const graduated = favourites.filter(
        (f) => f.useCount >= GRADUATION_THRESHOLD
      );
      const exact = graduated.filter((f) => f.timeOfDay === tod);
      const anyTime = graduated.filter((f) => f.timeOfDay === "any");
      const tiered = [...exact, ...anyTime];
      if (tiered.length >= limit) return tiered.slice(0, limit);
      // Backfill from remaining graduated (off-time-of-day) by useCount.
      const used = new Set(tiered.map((f) => f.id));
      const backfill = graduated.filter((f) => !used.has(f.id));
      return [...tiered, ...backfill].slice(0, limit);
    },
    [favourites]
  );

  const addFavourite = useCallback(
    async (meal: {
      name: string;
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
      fiber?: number;
      sugar?: number;
      sodium?: number;
      micros?: Record<string, number>;
      servingSize?: string;
      source?: FoodFavourite["source"];
      /** Written only when given, so a later log of the same food from
       *  another path never clears it. */
      barcode?: string;
    }) => {
      if (!uid) return { isNew: false, count: 0 };

      const key = makeKey(meal.name);
      if (!key) return { isNew: false, count: 0 };

      // OFF / AI sanity check — reject obvious zero-macro junk.
      // OFF returns the occasional product with all macros null and
      // calories 0; auto-adding those means the user re-taps the chip
      // and logs nothing. Cheap defense; the check only bites when
      // EVERY macro AND calorie is zero.
      const macroSum =
        safeNum(meal.calories) +
        safeNum(meal.protein) +
        safeNum(meal.carbs) +
        safeNum(meal.fat);
      if (macroSum === 0) {
        return { isNew: false, count: 0 };
      }

      const docRef = doc(db, "users", uid, "foodFavourites", key);
      const existing = favourites.find((f) => f.id === key);
      const previousCount = existing?.useCount ?? 0;
      const predictedCount = previousCount + 1;

      // Base payload — merges every write. useCount uses server-side
      // increment(1) so concurrent multi-device logs (offline queue
      // + watch + phone) don't lose increments to local-state races.
      type FavouritePayload = {
        name: string;
        calories: number;
        protein: number;
        carbs: number;
        fat: number;
        fiber: number | null;
        sugar: number | null;
        sodium: number | null;
        micros?: Record<string, number>;
        servingSize: string;
        lastUsed: Timestamp;
        useCount: ReturnType<typeof increment>;
        timeOfDay?: FoodFavourite["timeOfDay"];
        source?: FoodFavourite["source"];
        barcode?: string;
      };
      const cleanMicros = parseMicrosRecord(meal.micros);
      const payload: FavouritePayload = {
        name: meal.name.trim(),
        calories: meal.calories,
        protein: meal.protein,
        carbs: meal.carbs,
        fat: meal.fat,
        fiber: meal.fiber ?? null,
        sugar: meal.sugar ?? null,
        sodium: meal.sodium ?? null,
        ...(cleanMicros ? { micros: cleanMicros } : {}),
        servingSize: meal.servingSize || "1 serving",
        lastUsed: Timestamp.now(),
        useCount: increment(1),
        ...(meal.barcode ? { barcode: meal.barcode } : {}),
      };

      // Set timeOfDay + source ONLY on first write. merge:true would
      // otherwise overwrite both on every log: a "morning" oatmeal
      // logged once at dinner flips timeOfDay="evening" and vanishes
      // from morning Quick Add. Originating source is also more
      // analytically useful than last-write source.
      if (!existing) {
        payload.timeOfDay = getTimeOfDay(new Date().getHours());
        payload.source = meal.source || "manual";
      }

      // A food saved by hand keeps its own figures: logging half a
      // recipe, or a custom food at a different serving, counts the use
      // but must never rewrite what the person typed in.
      const write: Partial<FavouritePayload> =
        existing && isKeptFood(existing)
          ? { lastUsed: payload.lastUsed, useCount: payload.useCount }
          : payload;

      // Favourites are a quick-log cache, not critical data. If the write
      // fails we log and return a benign result so callers (notably the
      // meal save flow in FoodAnalyzer) don't bubble a favourites error
      // into what the user sees as a meal-save failure.
      try {
        await setDocGuarded(docRef, write, { merge: true });
      } catch (err) {
        logger.error("[useFoodFavourites] addFavourite write failed", err);
        return { isNew: false, count: previousCount };
      }

      // Graduation event = useCount crossing the threshold. Predicted
      // locally; the snapshot will catch up. Used by callers that
      // want to mark the first-graduation moment. It fires on
      // `previous < 2 && next >= 2`, so multi-increment jumps from
      // offline sync don't miss the trigger.
      return {
        isNew:
          previousCount < GRADUATION_THRESHOLD &&
          predictedCount >= GRADUATION_THRESHOLD,
        count: predictedCount,
      };
    },
    [uid, favourites]
  );

  /** Count a repeat/portion-scaled log against an existing favourite without
   *  overwriting its baseline macros or servingSize (e.g. logging 2× oats
   *  once must never corrupt the saved 1× oats entry). */
  const touchFavourite = useCallback(
    async (id: string): Promise<void> => {
      if (!uid || !id) return;
      try {
        await setDocGuarded(
          doc(db, "users", uid, "foodFavourites", id),
          { lastUsed: Timestamp.now(), useCount: increment(1) },
          { merge: true }
        );
      } catch (err) {
        logger.error("[useFoodFavourites] touchFavourite failed", err);
      }
    },
    [uid]
  );

  const removeFavourite = useCallback(
    async (id: string): Promise<boolean> => {
      if (!uid) return false;
      try {
        await settleWrite(
          deleteDocGuarded(doc(db, "users", uid, "foodFavourites", id)),
          { label: "useFoodFavourites.remove" }
        );
        return true;
      } catch (err) {
        logger.error("[useFoodFavourites] removeFavourite failed", err);
        return false;
      }
    },
    [uid]
  );

  /** Undo handler — restores a previously-removed favourite to its
   *  pre-delete shape. Used by the long-press → undo-toast flow so
   *  tapping Undo within the 5s window writes back the captured doc
   *  with `merge: false` (a full overwrite rather than the partial
   *  field-merge addFavourite uses), preserving the original
   *  useCount/lastUsed/timeOfDay/source intact. */
  const restoreFavourite = useCallback(
    async (favourite: FoodFavourite): Promise<boolean> => {
      if (!uid) return false;
      try {
        await settleWrite(
          setDocGuarded(
            doc(db, "users", uid, "foodFavourites", favourite.id),
            {
              name: favourite.name,
              calories: favourite.calories,
              protein: favourite.protein,
              carbs: favourite.carbs,
              fat: favourite.fat,
              fiber: favourite.fiber ?? null,
              sugar: favourite.sugar ?? null,
              sodium: favourite.sodium ?? null,
              ...(favourite.micros ? { micros: favourite.micros } : {}),
              servingSize: favourite.servingSize,
              lastUsed: favourite.lastUsed,
              useCount: favourite.useCount,
              timeOfDay: favourite.timeOfDay,
              source: favourite.source,
              ...(favourite.barcode ? { barcode: favourite.barcode } : {}),
              ...keptFields(favourite),
            },
            { merge: false }
          ),
          { label: "useFoodFavourites.restore" }
        );
        return true;
      } catch (err) {
        logger.error("[useFoodFavourites] restoreFavourite failed", err);
        return false;
      }
    },
    [uid]
  );

  /** My pantry's edit: a saved food's name, serving and figures, as the
   *  person corrects them. Its use count, time of day, source and barcode
   *  are kept. A food is filed under its name (`makeKey`), so a new name
   *  moves it to the new name's place, and a name another saved food
   *  already has is refused rather than merged into it. */
  const updateFavourite = useCallback(
    async (
      favourite: FoodFavourite,
      changes: Pick<
        FoodFavourite,
        "name" | "servingSize" | "calories" | "protein" | "carbs" | "fat"
      > & {
        fiber?: number | null;
        recipe?: RecipeData;
      }
    ): Promise<"saved" | "taken" | "failed"> => {
      if (!uid) return "failed";
      const name = changes.name.trim();
      const key = makeKey(name);
      if (!key) return "failed";
      /* Moved only when the name itself changes: a food saved under an
         older id scheme keeps its id while its figures are corrected. */
      const renamed = key !== makeKey(favourite.name) && key !== favourite.id;
      if (
        renamed &&
        favourites.some(
          (f) =>
            f.id !== favourite.id && (f.id === key || makeKey(f.name) === key)
        )
      )
        return "taken";
      const hasFiber = "fiber" in changes;
      const next = {
        name,
        servingSize: changes.servingSize.trim() || "1 serving",
        calories: safeNum(changes.calories),
        protein: safeNum(changes.protein),
        carbs: safeNum(changes.carbs),
        fat: safeNum(changes.fat),
        ...(hasFiber
          ? { fiber: changes.fiber == null ? null : safeNum(changes.fiber) }
          : {}),
        ...(changes.recipe ? { recipe: changes.recipe } : {}),
      };
      const fullDoc = {
        fiber: favourite.fiber ?? null,
        sugar: favourite.sugar ?? null,
        sodium: favourite.sodium ?? null,
        ...(favourite.micros ? { micros: favourite.micros } : {}),
        lastUsed: favourite.lastUsed,
        useCount: favourite.useCount,
        timeOfDay: favourite.timeOfDay,
        source: favourite.source,
        ...(favourite.barcode ? { barcode: favourite.barcode } : {}),
        ...keptFields(favourite),
        ...next,
      };
      try {
        if (!renamed) {
          /* Replacing a recipe uses a full overwrite (`merge: false`) so
             Firestore's deep map merge never keeps a cleared optional
             field like `recipe.cookedWeightGrams`. */
          await settleWrite(
            setDocGuarded(
              doc(db, "users", uid, "foodFavourites", favourite.id),
              changes.recipe ? fullDoc : next,
              { merge: !changes.recipe }
            ),
            { label: "useFoodFavourites.update" }
          );
          return "saved";
        }
        /* The new place first, the old one after: a failure between the
           two leaves the food under both names, never under neither. */
        await settleWrite(
          setDocGuarded(doc(db, "users", uid, "foodFavourites", key), fullDoc, {
            merge: false,
          }),
          { label: "useFoodFavourites.renameWrite" }
        );
        await settleWrite(
          deleteDocGuarded(
            doc(db, "users", uid, "foodFavourites", favourite.id)
          ),
          { label: "useFoodFavourites.renameDelete" }
        );
        return "saved";
      } catch (err) {
        logger.error("[useFoodFavourites] updateFavourite failed", err);
        return "failed";
      }
    },
    [uid, favourites]
  );

  /** Writes a food saved by hand in My foods. Filed under its name like
   *  every saved food; a learned food of the same name becomes the kept
   *  one (its count carries over), but another kept food is refused. It
   *  starts at the graduation count so it surfaces in quick add and the
   *  typeahead straight away. */
  const saveKept = useCallback(
    async (
      name: string,
      body: {
        servingSize: string;
        calories: number;
        protein: number;
        carbs: number;
        fat: number;
        fiber?: number;
        kind: "custom" | "recipe";
        recipe?: RecipeData;
      }
    ): Promise<"saved" | "taken" | "failed"> => {
      if (!uid) return "failed";
      const trimmed = name.trim();
      const key = makeKey(trimmed);
      if (!key) return "failed";
      const existing = favourites.find(
        (f) => f.id === key || makeKey(f.name) === key
      );
      if (existing && isKeptFood(existing)) return "taken";
      try {
        await settleWrite(
          setDocGuarded(
            doc(db, "users", uid, "foodFavourites", key),
            {
              name: trimmed,
              calories: safeNum(body.calories),
              protein: safeNum(body.protein),
              carbs: safeNum(body.carbs),
              fat: safeNum(body.fat),
              fiber: body.fiber == null ? null : safeNum(body.fiber),
              sugar: existing?.sugar ?? null,
              sodium: existing?.sodium ?? null,
              ...(existing?.micros ? { micros: existing.micros } : {}),
              servingSize: body.servingSize.trim() || "1 serving",
              lastUsed: Timestamp.now(),
              useCount: Math.max(GRADUATION_THRESHOLD, existing?.useCount ?? 0),
              timeOfDay: "any",
              source: "manual",
              kind: body.kind,
              pinned: true,
              ...(body.recipe ? { recipe: body.recipe } : {}),
            },
            { merge: false }
          ),
          { label: "useFoodFavourites.saveKept" }
        );
        trackFoodEvent(
          body.kind === "recipe" ? "food_recipe_saved" : "food_custom_saved",
          body.recipe ? { ingredients: body.recipe.ingredients.length } : {}
        );
        return "saved";
      } catch (err) {
        logger.error("[useFoodFavourites] saveKept failed", err);
        return "failed";
      }
    },
    [uid, favourites]
  );

  const saveCustomFood = useCallback(
    (input: CustomFoodInput) =>
      saveKept(input.name, {
        servingSize: input.servingSize,
        calories: input.calories,
        protein: input.protein,
        carbs: input.carbs,
        fat: input.fat,
        fiber: input.fiber,
        kind: "custom",
      }),
    [saveKept]
  );

  const saveRecipe = useCallback(
    (input: RecipeInput) =>
      saveKept(input.name, {
        servingSize: "1 serving",
        ...input.perServing,
        kind: "recipe",
        recipe: input.recipe,
      }),
    [saveKept]
  );

  return {
    favourites,
    loading,
    error,
    retry,
    getTimeRelevant,
    addFavourite,
    touchFavourite,
    removeFavourite,
    restoreFavourite,
    updateFavourite,
    saveCustomFood,
    saveRecipe,
  };
}

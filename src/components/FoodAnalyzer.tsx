import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useFoodAnalysis } from "@/hooks/useFoodAnalysis";
import { useCountUp } from "@/hooks/useCountUp";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  useFoodFavourites,
  type FoodFavourite,
} from "@/hooks/useFoodFavourites";
import {
  AlertTriangle,
  RotateCcw,
  Check,
  Plus,
  Minus,
  Download,
  X,
} from "lucide-react";
import { m, useTransform } from "framer-motion";
import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { Drawer } from "vaul";
import { Timestamp } from "firebase/firestore";
import { createMealEntry, notifyMealsLogged } from "@/lib/mealEntry";
import { saveFoodPhoto } from "@/lib/foodPhotoStore";
import { invalidateFoodPhotoCache } from "@/hooks/useFoodPhotoUrls";
import { useUid } from "@/lib/auth";
import {
  OFF_CREDIT,
  offHasNutrition,
  offProductToPortion,
} from "@/lib/offNutrition";
// The scan reads the model's figures; a barcode result's are numbers already.
import { modelNumber } from "@/lib/foodParseHelpers";
import { toast } from "@/lib/toast";
import { logger } from "@/lib/logger";
import { appErrorMessage } from "@/lib/callableErrors";
import {
  classifyCallableError,
  classifyHttpStatus,
  recordCallableLatency,
} from "@/lib/perfTelemetry";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { isPhotoShareSupported, sharePhotoToLibrary } from "@/lib/sharePhoto";
import FoodCameraModal, {
  type BarcodeLookupFailure,
  type PhotoLock,
  type ScanFailureKind,
  type ScanMode,
} from "./FoodCameraModal";
import BarcodeAmount from "./food/BarcodeAmount";
import { foodArtKindFor, foodArtUrl } from "@/lib/foodArt";
import PortionFigures from "./nutrition/PortionFigures";
import AfterLogging from "./nutrition/AfterLogging";
import type { DayBudget } from "@/lib/portionLeft";
import { parseAmount, type AmountUnit } from "@/lib/mealPortion";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Spinner } from "@/components/ui/Spinner";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import BottomSheet, { SheetDisc } from "@/components/ui/BottomSheet";
import { MEAL_LABELS } from "./food/mealConstants";
import { mealSlotFor } from "@/lib/mealSlots";
import {
  validateFoodEntry,
  checkAggregateAgainstTarget,
} from "@/lib/foodValidation";
import { filterIdentifiableAiItems } from "@/lib/aiFoodIdentification";
import { buildFoodNameFromItems } from "@/lib/foodNameBuilder";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import type { AiConsentGate } from "@/hooks/useAiConsent";
import { lazyRetry } from "@/lib/lazyRetry";

/* Opened on a photo's result only, so it loads then. */
const PhotoDetailField = lazyRetry(() => import("./food/PhotoDetailField"));

interface Props {
  date: string;
  meal?: string | null;
  onSaved?: () => void;
  /**
   * Fired when the user hits the camera permission-denied fallback and
   * taps "Type it instead". Parent page typically closes the analyzer
   * and focuses the NL text composer.
   */
  onRequestTypedInput?: () => void;
  /* Fired from the page-level empty-result card's "Log manually"
     action (the landing when the user exits the scanner after a
     failure rather than retaking). Closes the analyzer flow and
     opens the manual logger drawer. Optional. */
  onRequestManualLog?: () => void;
  /* Daily calorie target (Nutr1: flat === baseTarget; no eat-back,
     no calorie bonus — day-type fuelling is a net-neutral macro
     shift). Drives the aggregate-vs-target sanity check
     in saveMeal so a 5,700 cal AI scan on a 2,200 cal target
     opens a "review items" prompt before persisting. Optional —
     when omitted the aggregate check is skipped (parent still
     loading targets, or caller doesn't want the gate). */
  effectiveDailyTarget?: number;
  /** Photo scanning is not on this account's tier: the scanner opens on
   *  Barcode and its photo tabs carry the Pro offer. See PhotoLock. */
  photoLock?: PhotoLock | null;
  /** Opened from a button that says "Scan a barcode": on that tab, for a Pro
   *  account too. */
  openOnBarcode?: boolean;
  /** The day's AI reads are used (`useScanUsage`). */
  noReadsLeft?: boolean;
  /** Permission before a photo goes to Google (src/lib/aiConsent.ts).
   *  Required, with no default: a scanner that forgot it would send
   *  photos nobody agreed to send. Food owns the gate, so the scanner and
   *  the composer ask one question and share its answer. */
  aiConsent: AiConsentGate;
  /** Fired each time the scanner comes on screen (the page's opening
   *  animation waits for it). */
  onCameraShown?: () => void;
  /** A barcode with no match, and the person chose Describe it (F2d):
   *  the scanner closes and the parent opens the composer. */
  onDescribeProduct?: () => void;
  /** A barcode with no match or no figures, and the person chose Type
   *  details (F2d): the scanner closes and the parent opens the product
   *  form with what is known of it. */
  onTypeProductDetails?: (product: ScannedProduct) => void;
  /** Open on the choice for this product rather than the live scanner:
   *  the way back from the product form, so the person can change their
   *  mind without scanning again. */
  notFoundProduct?: ScannedProduct | null;
  /** The day the result would be logged to, for the line under its
   *  totals that says what is left after it. */
  day?: DayBudget | null;
}

type MealResult = {
  foodName: string;
  items: Array<{
    name: string;
    portionSize: string;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber?: number;
    sugar?: number;
    sodium?: number;
    micros?: import("@/hooks/useMeals").MealMicros;
  }>;
  totalCalories: number;
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  totalFiber?: number;
  totalSugar?: number;
  totalSodium?: number;
  totalMicros?: import("@/hooks/useMeals").MealMicros;
  confidence: "high" | "medium" | "low" | "barcode" | "database" | "manual";
  imageUrl?: string;
  barcode?: string;
  brand?: string;
  /** A barcode result's numbers are per 100 g ("low") or per the
   *  serving the product states ("high"). */
  unitConfidence?: "high" | "low";
  /** The product came from the person's own pantry, not Open Food
   *  Facts, so it carries no credit to the database. */
  fromPantry?: boolean;
};

/** The database answered, and has no product with this code. The scanner
 *  shows the no-match choice for it, not this message. */
class BarcodeNotFoundError extends Error {}

/** The database has the product and nobody has typed its nutrition in. It
 *  used to come through as a food of 0 kcal, ready to log. */
class NoNutritionError extends Error {
  readonly productName: string | undefined;
  constructor(productName: string | undefined) {
    super("No nutrition listed.");
    this.productName = productName;
  }
}

/** A product to be typed in from its pack. */
export interface ScannedProduct {
  barcode: string;
  /** The database has it, with no figures. Otherwise it has no such code. */
  noNutrition?: true;
  name?: string;
}

const productFailure = (product: ScannedProduct): ScanFailureKind =>
  product.noNutrition ? "barcode-no-nutrition" : "barcode-not-found";
const BARCODE_NOT_FOUND = "Barcode not found.";

async function fetchOpenFoodFacts(barcode: string): Promise<MealResult> {
  const url =
    `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json` +
    `?fields=product_name,brands,nutriments,serving_size,image_url`;

  const startedAt =
    typeof performance !== "undefined" ? performance.now() : Date.now();
  let res: Response;
  try {
    res = await fetch(url);
  } catch (err) {
    recordCallableLatency({
      endpoint: "barcodeLookup",
      callMs:
        (typeof performance !== "undefined" ? performance.now() : Date.now()) -
        startedAt,
      ok: false,
      status: classifyCallableError(err),
    });
    throw err;
  }
  recordCallableLatency({
    endpoint: "barcodeLookup",
    callMs:
      (typeof performance !== "undefined" ? performance.now() : Date.now()) -
      startedAt,
    ok: res.ok || res.status === 404,
    status: res.status === 404 ? "ok" : classifyHttpStatus(res.status),
  });
  /* An unknown code can come back as a 404 as well as with `status: 0`.
     Either way the database has no such product, which is not a failure
     to reach it. */
  if (res.status === 404) throw new BarcodeNotFoundError(BARCODE_NOT_FOUND);
  if (!res.ok) throw new Error("Couldn’t look up barcode. Try again.");
  const data = await res.json();

  if (!data || data.status !== 1 || !data.product) {
    throw new BarcodeNotFoundError(BARCODE_NOT_FOUND);
  }

  if (!offHasNutrition(data.product)) {
    const known = data.product.product_name;
    throw new NoNutritionError(
      typeof known === "string" && known.trim() ? known.trim() : undefined
    );
  }

  // One converter for OFF data, shared with the Food search results —
  // see src/lib/offNutrition.ts for the per-100 g → per-serving contract.
  const portion = offProductToPortion(data.product, "Barcode item", "label");
  const {
    name,
    brand,
    calories,
    protein,
    carbs,
    fat,
    fiber,
    sugar,
    sodium,
    micros,
  } = portion;

  return {
    foodName: name,
    brand,
    barcode,
    imageUrl: data.product.image_url || undefined,
    items: [
      {
        name: brand ? `${name} (${brand})` : name,
        portionSize: portion.servingSize,
        calories,
        protein,
        carbs,
        fat,
        ...(fiber !== undefined ? { fiber } : {}),
        ...(sugar !== undefined ? { sugar } : {}),
        ...(sodium !== undefined ? { sodium } : {}),
        ...(micros ? { micros } : {}),
      },
    ],
    totalCalories: calories,
    totalProtein: protein,
    totalCarbs: carbs,
    totalFat: fat,
    ...(fiber !== undefined ? { totalFiber: fiber } : {}),
    ...(sugar !== undefined ? { totalSugar: sugar } : {}),
    ...(sodium !== undefined ? { totalSodium: sodium } : {}),
    ...(micros ? { totalMicros: micros } : {}),
    confidence: "barcode",
    unitConfidence: portion.unitConfidence,
  };
}

/** A product typed in after a scan found nothing, as a barcode result:
 *  its pantry figures are per serving, as the form took them. */
function pantryProduct(fav: FoodFavourite, barcode: string): MealResult {
  return {
    foodName: fav.name,
    barcode,
    items: [
      {
        name: fav.name,
        portionSize: fav.servingSize || "1 serving",
        calories: fav.calories,
        protein: fav.protein,
        carbs: fav.carbs,
        fat: fav.fat,
      },
    ],
    totalCalories: fav.calories,
    totalProtein: fav.protein,
    totalCarbs: fav.carbs,
    totalFat: fav.fat,
    confidence: "barcode",
    unitConfidence: "high",
    fromPantry: true,
  };
}

/** Peak-end "Saved ✓" flash before the modal auto-closes. Trimmed from a
 *  1200ms hold: the meal is already committed by then (the awaited setDoc),
 *  and the favourite + photo writes are fire-and-forget, so anything past a
 *  brief confirming flash was pure dead time (Doherty / responsiveness). */
const SAVED_FLASH_MS = 500;

/** The total-calorie figure, counting up as a result lands. Safe for a
 *  LIVE editable value: `useCountUp` animates only its first nonzero
 *  target — every later target (portion edits, item removals) is an
 *  instant set(), so the display keeps tracking the numbers exactly.
 *  Mounted inside the result card, which unmounts between analyses, so
 *  each new scan gets its own count-up. */
function CountedCalories({ value }: { value: number }) {
  const counted = useCountUp(value);
  const shown = useTransform(counted, (text) => formatCalories(Number(text)));
  // It counts, so its digits keep one width and the unit stands still.
  return <m.span className="font-figure tabular-nums">{shown}</m.span>;
}

export default function FoodAnalyzer({
  date,
  meal: targetMealCategory,
  onSaved,
  onRequestTypedInput,
  onRequestManualLog,
  effectiveDailyTarget,
  photoLock = null,
  openOnBarcode = false,
  noReadsLeft = false,
  aiConsent,
  onCameraShown,
  onDescribeProduct,
  onTypeProductDetails,
  notFoundProduct = null,
  day = null,
}: Props) {
  const uid = useUid();
  const { addFavourite, favourites } = useFoodFavourites();

  const {
    analyzeFood,
    loading: aiLoading,
    error: aiError,
    result: aiResult,
    reset: resetAI,
    refine: refineAI,
  } = useFoodAnalysis();

  const [cameraOpen, setCameraOpen] = useState(false);
  /* The mode a reopened scanner starts on: Retake on a barcode result
     goes back to Barcode, on a label photo back to Label. */
  const [cameraTab, setCameraTab] = useState<ScanMode>(
    notFoundProduct || openOnBarcode ? "barcode" : "food"
  );
  const lastCaptureModeRef = useRef<"food" | "label">("food");
  /* Ref mirror for async capture handlers: `onCaptureBase64` awaits a
     network round-trip, and the `cameraOpen` it closed over is stale
     by the time the await resolves. Reading the ref answers "is the
     modal still open NOW?" — without it, an X-out during a slow scan
     followed by a late failure would park `scanFailure` on a CLOSED
     modal, and the next scan session would open onto a stale verdict.
     A layout effect, so the ref changes in the same commit as the modal:
     a passive effect runs later, and a barcode read in between would
     find the scanner on screen but the ref still closed. */
  const cameraOpenRef = useRef(cameraOpen);
  useLayoutEffect(() => {
    cameraOpenRef.current = cameraOpen;
  }, [cameraOpen]);
  /* The scan's completion beat: after a USABLE analysis lands, the
     modal is held open ~420ms in a "locked" state (frame tightens,
     laser gone, Done) so the scan visibly resolves instead of
     hard-cutting to the result card. Success-with-results only, and
     skipped entirely under reduced motion, which must never be made
     to WAIT for theatre. */
  const [scanLocked, setScanLocked] = useState(false);
  /* The scan's FAILURE beat: when analysis ends with nothing to show
     (request failed / nothing identifiable / offline), the modal
     stays open and resolves in place — honest copy + Retake +
     Type-it-instead — instead of silently closing mid-sweep and
     dumping the user on a page-level card. Cleared on retake and on
     every path that closes the modal, so a reopen can never show a
     stale verdict. */
  const [scanFailure, setScanFailure] = useState<ScanFailureKind | null>(
    notFoundProduct ? productFailure(notFoundProduct) : null
  );
  /* The product the no-match choice is about, handed to Type details. */
  const [productToType, setProductToType] = useState<ScannedProduct | null>(
    notFoundProduct
  );
  /* The user-facing reason behind an "error" failure, straight from the
     hook (server rate-limit / quota / auth copy, or the hook's mapped
     network lines). Shown verbatim as the failure beat's sub-line so a
     rate-limited user reads "wait a moment" instead of a generic
     connection line telling them to retry a closed window. */
  const [scanFailureDetail, setScanFailureDetail] = useState<string | null>(
    notFoundProduct?.name ?? null
  );
  const clearScanFailure = () => {
    setScanFailure(null);
    setScanFailureDetail(null);
  };
  const [capturedBase64, setCapturedBase64] = useState<string | null>(null);

  const [barcodeResult, setBarcodeResult] = useState<MealResult | null>(null);
  const [barcodeLoading, setBarcodeLoading] = useState(false);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);

  /* The barcode result's amount, as typed. Per-100g numbers are measured
     in grams and everything else in servings, as the search result's
     sheet measures them, so a product is logged the same way whether it
     was scanned or searched. */
  const [amountText, setAmountText] = useState("1");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  /* Suspicious-value confirm state. Only fires for AI photo
     results (barcode skips validation). */
  const [warnTitle, setWarnTitle] = useState<string | null>(null);
  const [warnDescription, setWarnDescription] = useState<string>("");
  /* Per-trigger Cancel label so the per-entry warn (where the
     user adjusts an obviously-wrong macro field) reads "Edit"
     while the aggregate-vs-target warn (where the user reviews
     AI-detected items in the editor) reads "Review items".
     Defaults to "Edit" — matches the F1 wording. */
  const [warnCancelLabel, setWarnCancelLabel] = useState<string>("Edit");
  const [pendingSave, setPendingSave] = useState<(() => Promise<void>) | null>(
    null
  );

  // Auto-open camera with 150ms delay to avoid jarring. Once: leaving Food
  // for another page and coming back runs every effect again (Layout's
  // <Activity>), and a scanner that had been closed opened by itself.
  const openedItself = useRef(false);
  useEffect(() => {
    if (openedItself.current) return;
    const timer = setTimeout(() => {
      openedItself.current = true;
      setCameraOpen(true);
    }, 150);
    return () => clearTimeout(timer);
  }, []);

  /* Filter generic / unidentifiable AI items out of the result
     before it reaches the editor or save flow. The AI photo path
     can return a "Unidentifiable" item — sometimes with zero
     macros, sometimes with a stray hallucinated 2-cal value —
     and the editor would otherwise let the user save it as a
     diary entry. The reliable signal is the NAME, not the
     macros (real zero-cal foods like Water and Black coffee
     must remain savable). When all items in the AI result are
     generic, we set cleanedAiResult to null and surface the
     empty-result state below. Barcode results are not filtered:
     they go through OFF data with user-confirmed product names. */
  const cleanedAiResult: MealResult | null = useMemo(() => {
    if (!aiResult) return null;
    /* Array.isArray belt on top of the hook's boundary assertion — a
       malformed body reaching this render memo used to CRASH the Food
       page (filter on undefined). The hook now rejects those shapes,
       but a render-time guard costs nothing and a crash here takes the
       whole page. */
    const rawItems = (aiResult as MealResult).items;
    const items = filterIdentifiableAiItems(
      Array.isArray(rawItems) ? rawItems : []
    );
    if (items.length === 0) return null;
    return { ...(aiResult as MealResult), items };
  }, [aiResult]);

  /* True when the AI completed but every item it returned was
     generic / unidentifiable. Drives the empty-result render
     branch below. Distinct from `showError` (which fires on AI
     network failure) — here the AI succeeded but produced
     nothing usable. */
  const aiResultIsEmpty = aiResult !== null && cleanedAiResult === null;

  /* Payoff: one success tap the moment a USABLE result lands — the
     physical counterpart of the scan completing. Keyed to the cleaned
     result, so an analysis that found nothing identifiable (which
     surfaces as an error card) never celebrates. The barcode path
     already has its own feedback (toast). */
  useEffect(() => {
    if (cleanedAiResult) haptic("success");
  }, [cleanedAiResult]);
  const reducedMotion = useReducedMotion();

  const activeResult: MealResult | null = useMemo(() => {
    return cleanedAiResult || barcodeResult;
  }, [cleanedAiResult, barcodeResult]);

  const isBarcode = activeResult?.confidence === "barcode";
  const amountUnit: AmountUnit =
    barcodeResult?.unitConfidence === "low" ? "grams" : "servings";
  const parsedAmount = parseAmount(amountText);
  const typedAmount =
    parsedAmount === null ||
    !/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(amountText.trim()) ||
    (amountUnit === "grams" &&
      (!Number.isInteger(parsedAmount) || parsedAmount > 5000))
      ? null
      : parsedAmount;
  /* Servings of what the numbers are per: per 100 g, 30 g is 0.3. Null
     while the field is blank or unreadable, which holds the Log button. */
  const barcodeServings =
    typedAmount === null
      ? null
      : amountUnit === "grams"
        ? typedAmount / 100
        : typedAmount;
  /* Keep the numeric calculation defined while incomplete. The result
     sheet shows dashes and suppresses the forecast until the amount is
     valid. */
  const servings = barcodeServings ?? 1;

  /* ── Per-item edit state (PR N) ───────────────────────────────────────
     AI photo / text-parse results often need correction before save —
     e.g. the model detected a side dish that wasn't actually on the
     plate, or got the portion size wrong on one item. Without the
     ability to fix it inline, the user's only option was Reset → re-
     scan, or Save and live with bad data.

     `itemEdits` is a sparse map keyed by the item's index in
     `activeResult.items`. Missing entries default to {multiplier: 1,
     removed: false} — i.e. the item passes through untouched. The
     state is reset whenever `activeResult` changes (a new analysis
     comes back) so edits don't bleed between scans — during render,
     so no render of the new result carries the last scan's edits. */
  type ItemEdit = { multiplier: number; removed: boolean };
  const [itemEdits, setItemEdits] = useState<Record<number, ItemEdit>>({});
  const [editsFor, setEditsFor] = useState(activeResult);
  if (editsFor !== activeResult) {
    setEditsFor(activeResult);
    setItemEdits({});
  }

  /* The per-item editor only renders for multi-item AI / text results.
     - Barcode results are by definition single-item; their existing
       typed amount is the right control there.
     - Single-item AI results would mean only one row to edit, and the
       global totals are already the per-item totals — adding an editor
       would be redundant chrome. */
  const isMultiItem =
    !!activeResult && activeResult.items.length > 1 && !isBarcode;

  /* Derived: each item annotated with its current multiplier + removed
     flag. The base item is preserved untouched so `saveMeal` can
     reconstruct the persisted shape from the original + edits. */
  type EditedItem = MealResult["items"][number] & {
    multiplier: number;
    removed: boolean;
    index: number;
  };
  const editedItems = useMemo<EditedItem[]>(() => {
    if (!activeResult) return [];
    return activeResult.items.map((item, i) => ({
      ...item,
      multiplier: itemEdits[i]?.multiplier ?? 1,
      removed: itemEdits[i]?.removed ?? false,
      index: i,
    }));
  }, [activeResult, itemEdits]);

  const activeItems = useMemo(
    () => editedItems.filter((it) => !it.removed),
    [editedItems]
  );

  /* When the user has removed every item, saving a 0-calorie meal is
     never what they want — disable Save and show a small recovery
     prompt below the totals. They can either restore a row or reset
     the whole analysis. */
  const allRemoved = isMultiItem && activeItems.length === 0;

  /* Display totals.
     - Multi-item AI: sum of (item × per-item multiplier) over active items.
     - Single-item AI: pass-through totals × 1 (current behaviour).
     - Barcode: pass-through totals × the typed servings.
     The single source of truth for what's rendered AND what's saved. */
  const displayTotals = useMemo(() => {
    if (!activeResult) return { calories: 0, protein: 0, carbs: 0, fat: 0 };
    if (isMultiItem) {
      return activeItems.reduce(
        (sum, item) => ({
          calories: sum.calories + modelNumber(item.calories) * item.multiplier,
          protein: sum.protein + modelNumber(item.protein) * item.multiplier,
          carbs: sum.carbs + modelNumber(item.carbs) * item.multiplier,
          fat: sum.fat + modelNumber(item.fat) * item.multiplier,
        }),
        { calories: 0, protein: 0, carbs: 0, fat: 0 }
      );
    }
    /* Single-item AI results derive totals from the item, exactly as
       the multi-item branch does above — the model's totals fields are
       an ordinary hallucination site ({items:[{calories:240}],
       totalCalories:480}), and trusting them displayed one number over
       a row saying another, then saved the disagreement. Barcode
       results keep the totals×servings path: their totals are built
       client-side FROM the item in fetchOpenFoodFacts, so the two
       cannot diverge. */
    if (!isBarcode && activeResult.items.length === 1) {
      const only = activeResult.items[0];
      return {
        calories: modelNumber(only.calories),
        protein: modelNumber(only.protein),
        carbs: modelNumber(only.carbs),
        fat: modelNumber(only.fat),
      };
    }
    const factor = isBarcode ? servings : 1;
    return {
      calories: modelNumber(activeResult.totalCalories) * factor,
      protein: modelNumber(activeResult.totalProtein) * factor,
      carbs: modelNumber(activeResult.totalCarbs) * factor,
      fat: modelNumber(activeResult.totalFat) * factor,
    };
  }, [activeResult, activeItems, isMultiItem, isBarcode, servings]);

  const setItemMultiplier = (i: number, next: number) => {
    setItemEdits((prev) => ({
      ...prev,
      [i]: {
        multiplier: Math.max(0.5, Math.min(4, Math.round(next * 2) / 2)),
        removed: prev[i]?.removed ?? false,
      },
    }));
  };

  const removeItem = (i: number) => {
    haptic("light");
    setItemEdits((prev) => ({
      ...prev,
      [i]: { multiplier: prev[i]?.multiplier ?? 1, removed: true },
    }));
  };

  const restoreItem = (i: number) => {
    haptic("light");
    setItemEdits((prev) => ({
      ...prev,
      [i]: { multiplier: prev[i]?.multiplier ?? 1, removed: false },
    }));
  };

  // Hero photo shown at the top of the result card. Prefer the user's own
  // captured photo (AI food scan); fall back to the product image pulled
  // from OpenFoodFacts for barcode results. Null means no hero band.
  // Memoised so the (large) data URL is built once per capture, not per
  // render. The image URL is read into a local first: with
  // `activeResult?.imageUrl` in the dependency list, the React Compiler
  // inferred all of `activeResult` as the input and could not keep the memo.
  const resultImageUrl = activeResult?.imageUrl;
  const heroImageSrc = useMemo(() => {
    if (capturedBase64) return `data:image/jpeg;base64,${capturedBase64}`;
    if (resultImageUrl) return resultImageUrl;
    return null;
  }, [capturedBase64, resultImageUrl]);

  /* The sheet shows the result once the scanner has closed over it. */
  const sheetOpen = !!activeResult && !cameraOpen;
  /* The name the diary row will carry (performSave builds the same). */
  const resultTitle = !activeResult
    ? ""
    : isBarcode
      ? activeResult.foodName
      : buildFoodNameFromItems(
          isMultiItem ? activeItems : activeResult.items,
          activeResult.foodName
        );
  /* Where the log lands: the targeted meal, or the slot the diary will
     file it under by the time of day. */
  const logSlot = mealSlotFor({
    meal: targetMealCategory ?? undefined,
    createdAt: Timestamp.now(),
  });

  const showLoading = aiLoading || barcodeLoading;
  const showError = aiError || barcodeError;

  const handleResetAll = () => {
    setBarcodeResult(null);
    setBarcodeError(null);
    setBarcodeLoading(false);
    setCapturedBase64(null);
    setAmountText("1");
    clearScanFailure();
    resetAI();
  };

  /* Back to the scanner, on the tab the result came from. */
  const retake = () => {
    haptic("light");
    const mode: ScanMode = isBarcode ? "barcode" : lastCaptureModeRef.current;
    handleResetAll();
    setCameraTab(mode);
    setCameraOpen(true);
  };

  const performSave = async (meal: MealResult) => {
    if (!uid) return;
    setSaving(true);
    try {
      /* For barcode + single-item AI we keep the original "scale by the
       typed amount" behaviour. For multi-item AI we use the per-item
       multiplier edits and skip removed items entirely. The two paths
       converge on the same persisted shape. */
      const s = isBarcode ? servings : 1;
      const persisted = (n: number) => (isBarcode ? n : Math.round(n));

      const scaleOpt = (
        val: unknown,
        factor: number,
        decimals = 1
      ): number | undefined => {
        const n = Number(val);
        if (!Number.isFinite(n) || n <= 0) return undefined;
        const mult = decimals === 0 ? 1 : 10 ** decimals;
        return isBarcode ? n * factor : Math.round(n * factor * mult) / mult;
      };
      const scaleMicros = (
        bag: import("@/hooks/useMeals").MealMicros | undefined,
        factor: number
      ): import("@/hooks/useMeals").MealMicros | undefined => {
        if (!bag) return undefined;
        const out: import("@/hooks/useMeals").MealMicros = {};
        for (const [k, v] of Object.entries(bag)) {
          if (typeof v === "number" && Number.isFinite(v) && v > 0) {
            out[k as keyof typeof out] = isBarcode
              ? v * factor
              : Math.round(v * factor * 10) / 10;
          }
        }
        return Object.keys(out).length > 0 ? out : undefined;
      };

      const persistedItems = isMultiItem
        ? activeItems.map((item) => {
            const fiber = scaleOpt(item.fiber, item.multiplier, 1);
            const sugar = scaleOpt(item.sugar, item.multiplier, 1);
            const sodium = scaleOpt(item.sodium, item.multiplier, 0);
            const micros = scaleMicros(item.micros, item.multiplier);
            return {
              name: item.name,
              /* Annotate the portionSize with the multiplier when it isn't
               1× so the saved entry reads accurately in the diary
               ("1.5x 1 cup pasta"). Mirrors the existing barcode treatment. */
              portionSize:
                item.multiplier !== 1
                  ? `${item.multiplier}x ${item.portionSize}`
                  : item.portionSize,
              calories: Math.round(
                modelNumber(item.calories) * item.multiplier
              ),
              protein: Math.round(modelNumber(item.protein) * item.multiplier),
              carbs: Math.round(modelNumber(item.carbs) * item.multiplier),
              fat: Math.round(modelNumber(item.fat) * item.multiplier),
              ...(fiber !== undefined ? { fiber } : {}),
              ...(sugar !== undefined ? { sugar } : {}),
              ...(sodium !== undefined ? { sodium } : {}),
              ...(micros ? { micros } : {}),
            };
          })
        : meal.items.map((item) => {
            const {
              fiber: rawFiber,
              sugar: rawSugar,
              sodium: rawSodium,
              micros: rawMicros,
              ...rest
            } = item;
            const fiber = scaleOpt(rawFiber, s, 1);
            const sugar = scaleOpt(rawSugar, s, 1);
            const sodium = scaleOpt(rawSodium, s, 0);
            const micros = scaleMicros(rawMicros, s);
            return {
              ...rest,
              portionSize:
                s !== 1 ? `${s}x ${item.portionSize}` : item.portionSize,
              /* safeNum here matches the multi-item branch above: a 200
                 body whose item carries "~30g" or omits a field would
                 otherwise persist NaN into the diary doc (setDocGuarded
                 strips undefined, not NaN) and poison every downstream
                 consumer that sums item macros. */
              calories: persisted(modelNumber(item.calories) * s),
              protein: persisted(modelNumber(item.protein) * s),
              carbs: persisted(modelNumber(item.carbs) * s),
              fat: persisted(modelNumber(item.fat) * s),
              ...(fiber !== undefined ? { fiber } : {}),
              ...(sugar !== undefined ? { sugar } : {}),
              ...(sodium !== undefined ? { sodium } : {}),
              ...(micros ? { micros } : {}),
            };
          });

      /* Diary row name derived from items, not from the AI's
       generated container title. F4 audit found that the model
       (Gemini 2.0 Flash) interprets the prompt's "name of the
       food/meal" as a category label and returns titles like
       "Breakfast Ingredients" or "Lunch Plate" — which then
       surfaced in the diary row even though the actual
       identified items (Granola, Blueberries, Hummus) were
       correctly stored in `items`. The NL parse path already
       built the foodName from items via
       `items.map(i => i.name).join(", ")`; aligning the AI
       scan persistence with the same shape (smart "+N" form
       borrowed from Quick Add to avoid 200-char rows on
       multi-item scans). Barcode results pass an explicit
       fallback so single-product entries keep their product
       name when items happen to be empty. */
      const derivedFoodName = isBarcode
        ? meal.foodName
        : buildFoodNameFromItems(persistedItems, meal.foodName);

      const sumOptional = (
        values: (number | undefined)[],
        decimals = 1
      ): number | undefined => {
        let sum = 0;
        let any = false;
        for (const v of values) {
          if (typeof v === "number" && Number.isFinite(v) && v > 0) {
            sum += v;
            any = true;
          }
        }
        if (!any) return undefined;
        const mult = decimals === 0 ? 1 : 10 ** decimals;
        return Math.round(sum * mult) / mult;
      };
      const sumMicroBags = (
        bags: (import("@/hooks/useMeals").MealMicros | undefined)[]
      ): import("@/hooks/useMeals").MealMicros | undefined => {
        const out: import("@/hooks/useMeals").MealMicros = {};
        for (const bag of bags) {
          if (!bag) continue;
          for (const [k, v] of Object.entries(bag)) {
            if (typeof v === "number" && Number.isFinite(v) && v > 0) {
              const key = k as keyof typeof out;
              out[key] = Math.round(((out[key] ?? 0) + v) * 10) / 10;
            }
          }
        }
        return Object.keys(out).length > 0 ? out : undefined;
      };

      const scaledFiber = isMultiItem
        ? sumOptional(
            persistedItems.map((i) => i.fiber),
            1
          )
        : meal.totalFiber != null
          ? scaleOpt(meal.totalFiber, s, 1)
          : sumOptional(
              persistedItems.map((i) => i.fiber),
              1
            );
      const scaledSugar = isMultiItem
        ? sumOptional(
            persistedItems.map((i) => i.sugar),
            1
          )
        : meal.totalSugar != null
          ? scaleOpt(meal.totalSugar, s, 1)
          : sumOptional(
              persistedItems.map((i) => i.sugar),
              1
            );
      const scaledSodium = isMultiItem
        ? sumOptional(
            persistedItems.map((i) => i.sodium),
            0
          )
        : meal.totalSodium != null
          ? scaleOpt(meal.totalSodium, s, 0)
          : sumOptional(
              persistedItems.map((i) => i.sodium),
              0
            );
      const scaledMicros = isMultiItem
        ? sumMicroBags(persistedItems.map((i) => i.micros))
        : (scaleMicros(meal.totalMicros, s) ??
          sumMicroBags(persistedItems.map((i) => i.micros)));

      const mealRef = await createMealEntry(uid, {
        date,
        foodName: derivedFoodName,
        items: persistedItems,
        totalCalories: persisted(displayTotals.calories),
        totalProtein: persisted(displayTotals.protein),
        totalCarbs: persisted(displayTotals.carbs),
        totalFat: persisted(displayTotals.fat),
        ...(scaledFiber !== undefined ? { totalFiber: scaledFiber } : {}),
        ...(scaledSugar !== undefined ? { totalSugar: scaledSugar } : {}),
        ...(scaledSodium !== undefined ? { totalSodium: scaledSodium } : {}),
        ...(scaledMicros ? { totalMicros: scaledMicros } : {}),
        confidence: meal.confidence,
        barcode: meal.barcode || null,
        brand: meal.brand || null,
        imageUrl: meal.imageUrl || null,
        createdAt: Timestamp.now(),
        ...(targetMealCategory ? { meal: targetMealCategory } : {}),
      });

      /* Persist the captured photo for the diary timeline ("photos
         big, text compact"). Food9: this writes to the DEVICE, not to
         Firebase Storage — no `photoUrl`/`photoPath` is written to the
         meal doc, and nothing about the photo reaches a server. The
         store keys on `mealRef.id`, which is minted client-side above,
         so no reconciliation write is needed at all.

         Deliberately AFTER the doc write and fire-and-forget: the photo
         is an enhancement, never a gate. Any failure resolves false and
         the row simply stays text.

         Gated on `isAiCapture` rather than on `capturedBase64` alone.
         The capture survives a FAILED scan (the user may retake), so a
         bare truthiness check attached a rejected food photo to whatever
         was saved next — a barcode result scanned in the same session
         rendered, and stored, someone else's failed plate. */
      const isAiCapture = !isBarcode && Boolean(capturedBase64);
      if (isAiCapture && capturedBase64) {
        const photoBase64 = capturedBase64;
        const savedMealId = mealRef.id;
        void saveFoodPhoto(uid, savedMealId, photoBase64).then((ok) => {
          // Drop the cached readdir so the diary's next resolve sees the
          // new file; without this the row stays text until remount.
          if (ok) invalidateFoodPhotoCache(uid);
        });
      }

      // Preserve favourites functionality — favourite reflects the
      // edited totals, not the original AI estimate, so a re-log via
      // the favourite chip lands on the same numbers the user saved.
      /* Favourite uses the same derived name as the diary row so
       re-logging via the Quick Add chip lands on the same label
       the user saw in the diary — pre-F5.1 the favourite carried
       the AI's container title ("Breakfast Ingredients") while
       the diary now reads correctly, which would have been a
       confusing inconsistency. */
      // Fire-and-forget (was awaited): the favourite is a quick-log CACHE,
      // not the commit — the meal is already saved above. addFavourite catches
      // its own errors and returns benign, so it can't fail the save; keeping
      // the save blocked on this cache round-trip was pure perceived latency.
      void addFavourite({
        name: derivedFoodName,
        calories: persisted(displayTotals.calories),
        protein: persisted(displayTotals.protein),
        carbs: persisted(displayTotals.carbs),
        fat: persisted(displayTotals.fat),
        ...(scaledFiber !== undefined ? { fiber: scaledFiber } : {}),
        ...(scaledSugar !== undefined ? { sugar: scaledSugar } : {}),
        ...(scaledSodium !== undefined ? { sodium: scaledSodium } : {}),
        ...(scaledMicros ? { micros: scaledMicros } : {}),
        servingSize: persistedItems[0]?.portionSize ?? "1 serving",
        source: meal.barcode ? "barcode" : "photo",
      });

      notifyMealsLogged(uid, [mealRef.id], `Logged ${derivedFoodName}`, {
        path: isBarcode ? "barcode" : "photo",
      });
      setSaving(false);
      setSaved(true);

      setTimeout(() => {
        setSaved(false);
        handleResetAll();
        setCameraOpen(false);
        onSaved?.();
      }, SAVED_FLASH_MS);
    } catch (err) {
      // Catch every throw on the save path — pre-fix any error
      // (offline setDoc, addFavourite quota, localStorage in
      // private mode) left `saving=true` forever with no toast,
      // making the save button stuck and the camera modal unable
      // to close. Toast + reset so the user gets feedback and can
      // retry.
      setSaving(false);
      logger.error("[FoodAnalyzer] save failed", err);
      toast.error(appErrorMessage(err, "Couldn’t save. Try again."));
    }
  };

  /* Suspicious-value gate. AI photo + multi-item AI are user-input
     boundaries (the user is committing AI-estimated numbers as
     theirs). Barcode reuses already-validated OFF data — skip.
     Two layered checks for non-barcode results:

       1. Aggregate-vs-target sanity (target-relative). Catches
          AI scans summing to >150% of the user's effective daily
          calorie target — almost always a hallucination or a
          misidentified recipe batch. Surfaces first because the
          contextual copy ("over a full day's target") is more
          useful than the absolute-threshold copy.

       2. Per-entry suspicious-value validation (absolute floor).
          Catches typos / outright invalid values regardless of
          target — negative/NaN are blocked outright; >5000 cal /
          >300g protein / etc surface a Save anyway prompt.

     Save anyway on the aggregate prompt skips re-prompting on the
     per-entry threshold — the user has already acknowledged the
     high total once. */
  const saveMeal = async (meal: MealResult) => {
    if (meal.confidence !== "barcode") {
      const aggregateVerdict = checkAggregateAgainstTarget(
        displayTotals.calories,
        effectiveDailyTarget
      );
      if (aggregateVerdict) {
        setWarnTitle(aggregateVerdict.title);
        setWarnDescription(aggregateVerdict.description);
        setWarnCancelLabel("Review items");
        setPendingSave(() => () => performSave(meal));
        return;
      }

      const verdict = validateFoodEntry({
        calories: Math.round(displayTotals.calories),
        protein: Math.round(displayTotals.protein),
        carbs: Math.round(displayTotals.carbs),
        fat: Math.round(displayTotals.fat),
      });
      if (verdict.kind === "blocked") {
        toast.error(verdict.reason, { id: "food-validation-error" });
        return;
      }
      if (verdict.kind === "warn") {
        setWarnTitle(verdict.title);
        setWarnDescription(verdict.description);
        setWarnCancelLabel("Edit");
        setPendingSave(() => () => performSave(meal));
        return;
      }
    }
    await performSave(meal);
  };

  const handleSave = async () => {
    if (!activeResult || saving || saved) return;
    if (isBarcode && barcodeServings === null) return;

    const meal: MealResult = {
      foodName: activeResult.foodName ?? "Meal",
      items: activeResult.items ?? [],
      totalCalories: modelNumber(activeResult.totalCalories),
      totalProtein: modelNumber(activeResult.totalProtein),
      totalCarbs: modelNumber(activeResult.totalCarbs),
      totalFat: modelNumber(activeResult.totalFat),
      ...(activeResult.totalFiber != null
        ? { totalFiber: activeResult.totalFiber }
        : {}),
      ...(activeResult.totalSugar != null
        ? { totalSugar: activeResult.totalSugar }
        : {}),
      ...(activeResult.totalSodium != null
        ? { totalSodium: activeResult.totalSodium }
        : {}),
      ...(activeResult.totalMicros
        ? { totalMicros: activeResult.totalMicros }
        : {}),
      confidence: activeResult.confidence ?? "low",
      barcode: activeResult.barcode,
      brand: activeResult.brand,
      imageUrl: activeResult.imageUrl,
    };

    await saveMeal(meal);
  };

  // Matches FoodCameraModal: (base64, mode). `mode` is remembered so
  // Retake reopens the scanner on the tab the photo came from.
  //
  // Every outcome resolves VISIBLY inside the modal:
  //  - usable result  → 420ms locked beat (motion users), then close
  //                     to the result card
  //  - request failed → failure beat "error"
  //  - AI answered but found nothing identifiable (a photo of the
  //    dog / the desk / your parents) → failure beat "no-food"
  //  - offline        → pre-empted BEFORE the request: an instant
  //                     honest answer beats burning the sweep on a
  //                     fetch that must fail
  //
  // NOTE `analyzeFood` never throws — the hook catches internally,
  // sets its own error state, and returns null. The old try/catch +
  // toast here was dead code, which is how every failure came to
  // close the modal silently mid-sweep: `usable` was false, no
  // branch handled it, and the close ran unconditionally. The page-
  // level error/empty cards remain as the landing if the user exits
  // the modal instead of retaking.
  const onCaptureBase64 = async (base64: string, mode: "food" | "label") => {
    lastCaptureModeRef.current = mode;
    /* Nothing goes to Google before the person has said yes. The first
       photo asks (AiConsentSheet, over the scanner, the shot held); an
       account that has said no is never sent one, and its photo tabs
       offer the switch instead of a shutter. Offline nothing would be
       sent either way, so the offline answer below comes first, without
       a question. Anything but Allow drops the shot as if it was never
       taken, and so does closing the scanner while the question is up. */
    if (navigator.onLine) {
      const consent = await aiConsent.ensure();
      if (consent !== "allowed" || !cameraOpenRef.current) return;
    }
    setBarcodeResult(null);
    setBarcodeError(null);
    setCapturedBase64(base64);
    clearScanFailure();

    if (!navigator.onLine) {
      setScanFailure("offline");
      return;
    }

    const { data, errorMessage, limitReached } = await analyzeFood(base64);
    /* The user may have X-ed out during the round-trip (the escape
       hatch exists precisely for slow scans), which abandons the scan.
       A late outcome must not act on a closed modal: no failure parked
       for the next session to trip over, no invisible locked beat, no
       redundant close. The hook's own result and error are dropped too:
       a result would open the sheet seconds later over whatever the page
       is doing, without its photo, logging to whatever day the diary
       shows by then. */
    if (!cameraOpenRef.current) {
      resetAI();
      return;
    }
    const usable =
      data && filterIdentifiableAiItems(data.items ?? []).length > 0;
    if (usable) {
      if (!reducedMotion) {
        setScanLocked(true);
        await new Promise((r) => setTimeout(r, 420));
        setScanLocked(false);
      }
      setCameraOpen(false);
    } else {
      setScanFailureDetail(data ? null : errorMessage);
      setScanFailure(data ? "no-food" : limitReached ? "limit" : "error");
    }
  };

  // Save captured photo to the user's camera roll via the Web Share API.
  // Guards against empty base64 in case the button is tapped before capture
  // completes (e.g. rapid double-tap, race with analysis).
  const handleSavePhoto = async () => {
    if (!capturedBase64) return;
    haptic("light");
    const success = await sharePhotoToLibrary(capturedBase64);
    if (success) {
      toast.success("Photo saved");
    }
  };

  /* Resolves to how the lookup failed, which decides whether the scanner
     tries the same code again, or to undefined once the product is found
     (which closes the scanner). */
  const onBarcodeDetected = async (
    raw: string
  ): Promise<BarcodeLookupFailure | undefined> => {
    const code = raw.replace(/\s+/g, "");

    /* Drop any capture left over from an earlier food scan in this same
       session. `capturedBase64` is only cleared by handleResetAll, so a
       failed food scan followed by a barcode scan used to render the
       rejected plate as the barcode product's hero (heroImageSrc prefers
       the capture) — and, pre-Food9, upload it as that meal's photo. */
    setCapturedBase64(null);
    clearScanFailure();
    setProductToType(null);

    /* A product typed in after an earlier scan found nothing is in the
       pantry under its code. It is looked up first, so the same pack
       scans in two taps the second time, offline too. */
    const pantryHit = (favourites ?? []).find((f) => f.barcode === code);
    if (pantryHit) {
      setAmountText("1");
      setBarcodeError(null);
      setBarcodeResult(pantryProduct(pantryHit, code));
      setCameraOpen(false);
      toast.success("Found in My foods");
      return undefined;
    }

    /* Same offline pre-empt as the photo path — without it, the fetch
       rejects with TypeError and the user was toasted the literal
       browser-internal string "Failed to fetch", the dishonest cousin
       of the modal's "You're offline" one tab over. */
    if (!navigator.onLine) {
      const msg = "You’re offline. Barcode lookup needs a connection.";
      setBarcodeError(msg);
      toast.error(msg, { id: "barcode-offline" });
      return "unreachable";
    }

    setBarcodeLoading(true);
    setBarcodeError(null);
    setBarcodeResult(null);

    try {
      const meal = await fetchOpenFoodFacts(code);
      /* Closed mid-lookup: the scan was abandoned, as with a photo. */
      if (!cameraOpenRef.current) return undefined;
      setAmountText(meal.unitConfidence === "low" ? "" : "1");
      setBarcodeResult(meal);
      setCameraOpen(false);
      toast.success("Barcode found");
      return undefined;
    } catch (e: unknown) {
      const failure =
        e instanceof BarcodeNotFoundError || e instanceof NoNutritionError
          ? "not-found"
          : "unreachable";
      if (!cameraOpenRef.current) return failure;
      /* No such product, or none of its figures: the scanner resolves on
         the choice of Describe it or Type details (F2d) rather than a
         toast that left the person to find the manual form. */
      if (failure === "not-found") {
        const product: ScannedProduct = {
          barcode: code,
          ...(e instanceof NoNutritionError && {
            noNutrition: true,
            name: e.productName,
          }),
        };
        setProductToType(product);
        setScanFailureDetail(product.name ?? null);
        setScanFailure(productFailure(product));
        return failure;
      }
      /* TypeError = the fetch itself failed (connection dropped
         mid-lookup) — its message is browser-internal, never copy. */
      const msg =
        e instanceof TypeError
          ? "Couldn’t reach the barcode database. Check your connection."
          : e instanceof Error
            ? e.message
            : "Couldn’t look up that barcode.";
      setBarcodeError(msg);
      /* One id, because the scanner tries an unreachable code again while
         it stays in view, and each try would otherwise add a toast. */
      toast.error(msg, { id: "barcode-lookup" });
      return failure;
    } finally {
      setBarcodeLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <FoodCameraModal
        open={cameraOpen}
        onClose={() => {
          /* Failure must not survive the modal: a reopen after an
             X-out would otherwise show a stale verdict over a fresh
             session. The page-level error/empty cards are the
             landing instead. */
          clearScanFailure();
          setCapturedBase64(null);
          setCameraOpen(false);
        }}
        onCaptureBase64={onCaptureBase64}
        onBarcodeDetected={onBarcodeDetected}
        photoLock={photoLock}
        noReadsLeft={noReadsLeft}
        aiOff={
          aiConsent.status === "off"
            ? { onTurnOn: () => void aiConsent.ask() }
            : null
        }
        initialTab={cameraTab}
        onShown={onCameraShown}
        loading={showLoading}
        locked={scanLocked}
        failure={scanFailure}
        failureDetail={scanFailureDetail}
        onScanRetry={() => {
          /* Retake discards the rejected capture along with its verdict.
             Leaving it set is what let a failed plate leak into whatever
             was saved next in the same session. */
          setCapturedBase64(null);
          clearScanFailure();
        }}
        onRequestTypedInput={
          onRequestTypedInput
            ? () => {
                clearScanFailure();
                setCameraOpen(false);
                onRequestTypedInput();
              }
            : undefined
        }
        onDescribeProduct={
          onDescribeProduct
            ? () => {
                clearScanFailure();
                setCameraOpen(false);
                onDescribeProduct();
              }
            : undefined
        }
        onTypeProductDetails={
          onTypeProductDetails && productToType
            ? () => {
                const product = productToType;
                clearScanFailure();
                setCameraOpen(false);
                onTypeProductDetails(product);
              }
            : undefined
        }
      />

      {/* While the scanner is open, its own overlay shows the wait. A scan
          still running once it has closed was abandoned and its outcome
          is dropped, so the page does not say it is still analysing. */}
      {showLoading && cameraOpen && (
        <div className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
          <Spinner
            size="sm"
            variant="muted"
            label={barcodeLoading ? "Fetching nutrition" : "Analysing food"}
          />
          {barcodeLoading ? "Fetching nutrition…" : "Analysing…"}
        </div>
      )}

      {showError && !activeResult && (
        <div className="bg-destructive/10 rounded-xl p-4 space-y-2">
          <p className="text-sm text-destructive-strong">
            Couldn’t identify food.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                haptic("light");
                handleResetAll();
                setCameraOpen(true);
              }}
              leftIcon={<RotateCcw className="size-4" />}
            >
              Try again
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                // As the empty result's Log manually: hand off to the
                // parent's manual logger, not just close the camera.
                handleResetAll();
                setCameraOpen(false);
                onRequestManualLog?.();
              }}
            >
              Log manually
            </Button>
          </div>
        </div>
      )}

      {/* Empty-result state. AI succeeded but returned only
          generic / unidentifiable items ("Unidentifiable",
          "Unknown food", or hallucinated stray macros on a
          generic name). The editor + Save UI is intentionally
          suppressed in favour of an explicit "Couldn't identify
          food" copy with two recovery actions. The low-confidence
          banner from F2 does NOT render above this state — the
          empty state replaces it because there's nothing useful
          to review. */}
      {aiResultIsEmpty && !showError && !showLoading && (
        <div className="bg-card rounded-2xl p-4 space-y-3 surface-flat">
          <div className="space-y-1">
            <p className="text-base font-semibold text-foreground">
              Couldn’t identify food
            </p>
            <p className="text-sm text-muted-foreground">
              Try another photo, or log it manually.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="primary"
              onClick={() => {
                handleResetAll();
                setCameraOpen(true);
              }}
              leftIcon={<RotateCcw className="size-4" />}
            >
              Try again
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                /* Mirrors the AI failure → manual fallback wired
                   in F1's followup. Resets analyzer state, closes
                   the camera, hands off to the parent's manual
                   logger (which preserves selectedDate +
                   targetMeal from the Food page state). */
                handleResetAll();
                setCameraOpen(false);
                onRequestManualLog?.();
              }}
            >
              Log manually
            </Button>
          </div>
        </div>
      )}

      {/* The result, as a sheet over the page. A card added below the
          composer lands behind the tab bar when the scanner closes, with
          its Log button a screen and a half down, and nothing scrolls to
          it. The sheet keeps Log on screen and closes on log, retake, or
          a swipe down (which drops the result). */}
      <BottomSheet
        open={sheetOpen}
        onOpenChange={(next) => {
          if (!next) handleResetAll();
        }}
        title={null}
        hideHeader
        dismissible={!saving && !saved}
        maxHeight="max-h-[88dvh]"
      >
        {activeResult && (
          <>
            <div className="flex justify-center pt-3 pb-1">
              <div className="h-1 w-10 rounded-full sheet-handle" />
            </div>
            <div
              data-testid="scan-result-sheet"
              className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pt-2 pb-4"
            >
              {/* Low-confidence pre-save banner. Sticks to the top of the
                  sheet while the item list scrolls, so the warning stays
                  in view while editing. Save stays enabled — the banner
                  informs, it doesn't block. */}
              {activeResult.confidence === "low" && (
                <div
                  className="sticky top-0 z-10 px-3 py-2.5 rounded-xl bg-card surface-flat dark:border dark:border-border dark:bg-muted dark:shadow-none text-foreground flex items-start gap-2"
                  role="status"
                >
                  <AlertTriangle
                    className="size-4 shrink-0 mt-0.5 text-warning-strong"
                    aria-hidden="true"
                  />
                  <div className="text-xs leading-relaxed">
                    <span className="font-semibold">
                      AI estimate. Review carefully.
                    </span>
                    <span className="ml-1 text-muted-foreground">
                      Some items may need correcting before you save.
                    </span>
                  </div>
                </div>
              )}

              {/* Title block. The title is the name the diary row will
                  carry: the product for a barcode, the name built from the
                  items for a photo. The AI's own title is not shown; it
                  tends to be a category such as "Lunch Plate". The title
                  follows the edits, so removing an item renames the log.
                  The photo is a thumbnail: you took it a second ago, and
                  at full width it pushed the items down by about 215pt.
                  In px: at large text the name needs the width. */}
              <div className="flex items-center gap-[12px]">
                {(heroImageSrc || isBarcode) && (
                  <img
                    src={
                      heroImageSrc || foodArtUrl(foodArtKindFor([resultTitle]))
                    }
                    onError={
                      isBarcode
                        ? (event) => {
                            const fallback = foodArtUrl(
                              foodArtKindFor([resultTitle])
                            );
                            if (
                              event.currentTarget.getAttribute("src") !==
                              fallback
                            )
                              event.currentTarget.src = fallback;
                          }
                        : undefined
                    }
                    alt=""
                    className="size-[64px] shrink-0 rounded-xl bg-muted object-cover"
                  />
                )}
                <div className="min-w-0">
                  <Drawer.Title className="text-xl font-bold text-foreground line-clamp-2 text-balance">
                    {resultTitle}
                  </Drawer.Title>
                  <p className="text-sm break-words text-muted-foreground">
                    {isBarcode
                      ? (activeResult.brand ?? "From its barcode")
                      : "AI estimate · check the portions"}
                  </p>
                </div>
                {/* As the shared header's, which this sheet does without.
                    Out of sight while it saves, when the sheet cannot be
                    left, and the name keeps its place. */}
                <div
                  className={cn(
                    "-mr-[4px] ml-auto shrink-0 self-start",
                    (saving || saved) && "invisible"
                  )}
                >
                  <SheetDisc
                    label="Close sheet"
                    icon={X}
                    onClick={handleResetAll}
                  />
                </div>
              </div>

              {/* Totals before the items: the number you are logging
                  reads first, in the part every food sheet says it in. */}
              <div
                className="space-y-2"
                aria-live={isBarcode ? "polite" : undefined}
              >
                <PortionFigures
                  figures={
                    isBarcode && barcodeServings === null ? null : displayTotals
                  }
                  macroText={
                    isBarcode
                      ? (n) => String(Math.round(n * 10) / 10)
                      : undefined
                  }
                  caloriesFigure={
                    isBarcode ? undefined : (
                      <CountedCalories
                        value={Math.round(displayTotals.calories)}
                      />
                    )
                  }
                />
                <AfterLogging
                  day={isBarcode && barcodeServings === null ? null : day}
                  portion={{
                    calories: displayTotals.calories,
                    protein: displayTotals.protein,
                  }}
                />
              </div>

              {/* The amount, typed, with the same control as the search
                  result's sheet. */}
              {isBarcode && (
                <BarcodeAmount
                  calories={activeResult.totalCalories}
                  label={activeResult.items[0]?.portionSize || "serving"}
                  amount={typedAmount}
                  unit={amountUnit}
                  value={amountText}
                  onChange={setAmountText}
                  disabled={saving || saved}
                />
              )}

              {isBarcode && activeResult.barcode && onTypeProductDetails && (
                <Button
                  variant="ghost"
                  fullWidth
                  disabled={saving || saved}
                  onClick={() =>
                    onTypeProductDetails({ barcode: activeResult.barcode! })
                  }
                >
                  Wrong product? Enter details
                </Button>
              )}

              {/* A barcode result is Open Food Facts' data, whose licence
                  (ODbL) asks for a credit wherever it is shown. One from
                  the person's own pantry is not. */}
              {isBarcode && !activeResult.fromPantry && (
                <p className="text-micro text-muted-foreground text-center">
                  {OFF_CREDIT}
                </p>
              )}

              {/* Per-item breakdown — editable for multi-item AI results,
                  so a wrongly detected item can be removed and a portion
                  changed without rescanning. The calories sit under the
                  name with the portion ("150 g · 248 kcal"), which gives
                  the name the row's width: beside a stepper, a calorie
                  column and a remove button it cut off at "Grilled
                  chicken br…". */}
              {activeResult.items.length > 1 && (
                <div className="@container space-y-2 border-t border-border/40 pt-3">
                  {editedItems.map((item) => {
                    const i = item.index;
                    const itemCal = Math.round(
                      modelNumber(item.calories) * item.multiplier
                    );
                    if (item.removed) {
                      return (
                        <m.div
                          key={`${item.name}-${i}-removed`}
                          initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: DURATION_BASE,
                            ease: EASE_OUT,
                          }}
                          /* An item row's height, so Restore's tap area
                             reaches past this row by the 4px the item
                             controls reach past theirs: the areas meet
                             between rows and never overlap. */
                          className="flex min-h-9 items-center justify-between gap-2 py-1"
                        >
                          <p className="text-sm text-muted-foreground line-through truncate flex-1">
                            {item.name}
                          </p>
                          <button
                            type="button"
                            onClick={() => restoreItem(i)}
                            aria-label={`Restore ${item.name}`}
                            /* 16px of text, reaching 14px past it each
                               side: a 44px tap area. */
                            className="flex items-center gap-1 rounded-md text-xs font-medium text-foreground hover:opacity-80 transition active:scale-95 shrink-0 relative before:absolute before:-inset-3.5 before:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <RotateCcw className="size-3" />
                            Restore
                          </button>
                        </m.div>
                      );
                    }
                    return (
                      <m.div
                        key={`${item.name}-${i}`}
                        initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: DURATION_BASE,
                          ease: EASE_OUT,
                          delay: Math.min(i, 6) * 0.05,
                        }}
                        /* At larger text the controls drop under the name:
                           beside them "Grilled chicken" was cut at "chick…"
                           and its calories went altogether. */
                        className="flex items-center gap-2 @max-[17em]:flex-wrap @max-[17em]:justify-end"
                        data-testid="scan-result-item"
                      >
                        <div className="min-w-0 flex-1 @max-[17em]:basis-full">
                          <p className="line-clamp-2 text-sm font-medium break-words text-foreground">
                            {item.name}
                          </p>
                          <p className="line-clamp-2 text-xs text-muted-foreground">
                            {item.portionSize}
                            {" · "}
                            {formatCalories(itemCal)} {CALORIE_UNIT}
                          </p>
                        </div>
                        {isMultiItem && (
                          <div
                            className="flex items-center gap-1 shrink-0"
                            aria-label={`${item.name} portion`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setItemMultiplier(i, item.multiplier - 0.5)
                              }
                              aria-label={`Decrease ${item.name} portion`}
                              disabled={item.multiplier <= 0.5}
                              className="size-7 relative before:absolute before:-inset-2 before:content-[''] rounded-full bg-muted flex items-center justify-center text-muted-foreground hover:bg-muted/70 disabled:opacity-40 active:scale-90 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                              <Minus className="size-3.5" />
                            </button>
                            <span className="text-sm font-medium font-mono tabular-nums text-foreground w-9 text-center">
                              {item.multiplier}×
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setItemMultiplier(i, item.multiplier + 0.5)
                              }
                              aria-label={`Increase ${item.name} portion`}
                              disabled={item.multiplier >= 4}
                              className="size-7 relative before:absolute before:-inset-2 before:content-[''] rounded-full bg-muted flex items-center justify-center text-muted-foreground hover:bg-muted/70 disabled:opacity-40 active:scale-90 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                              <Plus className="size-3.5" />
                            </button>
                          </div>
                        )}
                        {isMultiItem && (
                          <button
                            type="button"
                            onClick={() => removeItem(i)}
                            aria-label={`Remove ${item.name}`}
                            /* ml-2 on top of the row's gap-2: + and this
                               button each reach 8px past their box, so a
                               16px gap lets the two reaches meet rather
                               than overlap, where this one, drawn later,
                               would take every tap. */
                            className="ml-2 size-7 relative before:absolute before:-inset-2 before:content-[''] rounded-full flex items-center justify-center text-muted-foreground hover:text-destructive-strong hover:bg-destructive/10 active:scale-90 transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <X className="size-3.5" />
                          </button>
                        )}
                      </m.div>
                    );
                  })}
                </div>
              )}

              {/* "All items removed" recovery prompt. Only shown for
                  multi-item AI results when every row has been removed —
                  saving a 0-calorie meal is never the user's intent. */}
              {allRemoved && (
                <div className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground text-center">
                  All items removed. Restore one above, or retake the photo.
                </div>
              )}

              {/* Add a detail (PhotoDetailField), on a photo's result
                  only: a barcode result has no photo to send. Loaded with
                  the result, not with the scanner. A reset clears the photo,
                  which takes the line away, so a new scan starts it empty. */}
              {!isBarcode && capturedBase64 && (
                <div className="space-y-2 border-t border-border/40 pt-3">
                  <Suspense fallback={null}>
                    <PhotoDetailField
                      photo={capturedBase64}
                      aiConsent={aiConsent}
                      refine={refineAI}
                      disabled={saving || saved}
                    />
                  </Suspense>
                </div>
              )}
            </div>

            {/* The actions, fixed at the sheet's foot so the log is always
                a tap away. Log names where the meal goes: the pills that
                pick the slot are on the page, well away from this button.
                It takes its own line when large text leaves no room.
                Food orange, an owner call recorded in CLAUDE.md's Button
                mapping. */}
            <div className="flex flex-wrap items-center gap-2 border-t border-border/40 px-4 pt-3 pb-4">
              <Button
                variant="secondary"
                size="lg"
                onClick={retake}
                disabled={saving || saved}
              >
                {isBarcode ? "Scan again" : "Retake"}
              </Button>

              {/* Save photo to camera roll via Web Share API. Hidden on
                  platforms that don't support navigator.share with files
                  (Android < 12, desktop browsers). The support check is a
                  module-level cached constant — no per-mount cost. */}
              {isPhotoShareSupported() && capturedBase64 && (
                <IconButton
                  variant="outline"
                  size="lg"
                  aria-label="Save photo to Photos library"
                  icon={<Download className="size-4" />}
                  onClick={handleSavePhoto}
                />
              )}

              <Button
                variant="nutrition"
                size="lg"
                className="flex-1"
                onClick={handleSave}
                /* Disabled while saving (no double-tap), when every item
                   was removed (a 0-calorie log is never meant), and while
                   a barcode result's amount is blank. */
                disabled={
                  saving ||
                  allRemoved ||
                  (isBarcode && barcodeServings === null)
                }
                /* Saved keeps the button's own fill: the tick and the word
                   say it (DS10 call 4: success green is a tick, not a
                   fill). */
              >
                {saved ? (
                  <>
                    <Check className="size-4" aria-hidden="true" /> Saved
                  </>
                ) : saving ? (
                  "Saving…"
                ) : (
                  `Log to ${MEAL_LABELS[logSlot]}`
                )}
              </Button>
            </div>
          </>
        )}
      </BottomSheet>
      {/* Suspicious-value override prompt for AI photo saves. The
          pending save is captured at validation time so the
          dialog commits the same totals the user was warned about
          even if state shifts between prompt and confirm. */}
      <ConfirmDialog
        open={warnTitle !== null}
        overSheet={sheetOpen}
        title={warnTitle ?? ""}
        description={warnDescription}
        confirmLabel="Save anyway"
        cancelLabel={warnCancelLabel}
        onConfirm={async () => {
          const save = pendingSave;
          setWarnTitle(null);
          setPendingSave(null);
          setWarnCancelLabel("Edit");
          if (save) await save();
        }}
        onCancel={() => {
          setWarnTitle(null);
          setPendingSave(null);
          setWarnCancelLabel("Edit");
        }}
      />
    </div>
  );
}

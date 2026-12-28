import { saveQuickMeal } from "@/lib/quickMealEntry";
import {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
  useId,
  Suspense,
} from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { useNavigate, useSearchParams } from "react-router-dom";
import GuideHint from "@/components/guide/GuideHint";
import { useGuideHint } from "@/hooks/useGuideHint";
import { useLatestCallback } from "@/hooks/useLatestCallback";
import type { TrainingTimelineSession } from "@/lib/foodTimelineSessions";
import { foodComposerBody, hintDue } from "@/lib/firstGuide";
import { useDailyLogs } from "@/hooks/useFirestore";
import { useAuth, useUid } from "@/lib/auth";
import { beforeStart, startDayKey } from "@/lib/startDay";
import { addDays, differenceInCalendarDays, format } from "date-fns";
import { toast } from "@/lib/toast";
import { m } from "framer-motion";
import PageShell from "@/components/ui/PageShell";
import { pageItemVariant } from "@/components/ui/pageMotion";
import { haptic } from "@/lib/haptic";
import { logger } from "@/lib/logger";
import { cn } from "@/lib/utils";
import { appErrorMessage } from "@/lib/callableErrors";
import {
  commitMealDeletes,
  deleteAfterUndoWindow,
  MEAL_UNDO_WINDOW_MS,
} from "@/lib/mealDeleteCommit";

const ManualFoodLogger = lazyRetry(() =>
  import("@/components/ManualFoodLogger").then((m) => ({
    default: m.ManualFoodLogger,
  }))
);
import { recentMealsWindow } from "@/lib/recentMealsWindow";
import { useMeals, type Meal, type MealItem } from "@/hooks/useMeals";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { useDaySwipe } from "@/hooks/useDaySwipe";
import PullToRefreshIndicator from "@/components/ui/PullToRefreshIndicator";
import { Timestamp } from "firebase/firestore";
import { createMealEntry, notifyMealsLogged } from "@/lib/mealEntry";
import { copySelectedMeals, type MealCopySelection } from "@/lib/mealCopy";
import { buildCopyPreviousDay } from "@/lib/copyYesterday";
import { usualMeal, usualMealHeading, usualMealPortion } from "@/lib/usualMeal";
import { finishGap, finishSuggestions } from "@/lib/finishMyDay";
import FinishDayRow from "@/components/food/FinishDayRow";
import { duplicatedServingPayload } from "@/lib/servingEdit";
import {
  applyFoodSuggestionToInput,
  parseFoodText,
  getFoodSuggestions,
} from "@/lib/nlFoodParser";
import type { ParsedFood, FoodSuggestion } from "@/lib/nlFoodParser";
import { modelNumber, parseModelNumber, safeNum } from "@/lib/foodParseHelpers";
import { Pencil, X } from "lucide-react";
import IconButton from "@/components/ui/IconButton";
const FoodAnalyzer = lazyRetry(() => import("@/components/FoodAnalyzer"));
/* The sheets a tap opens load with the tap, not with the page: Food's
   chunk is the page's first paint. They are fetched once the page has
   drawn (below), so the first tap does not wait on the network. */
const loadCopyEntrySheet = () => import("@/components/food/CopyEntrySheet");
const loadQuickMealPortionSheet = () =>
  import("@/components/food/QuickMealPortionSheet");
const loadHeroDrillDownSheet = () =>
  import("@/components/food/HeroDrillDownSheet");
const loadServingSizeDrawer = () =>
  import("@/components/nutrition/ServingSizeDrawer").then((m) => ({
    default: m.ServingSizeDrawer,
  }));
const loadEditServingsSheet = () =>
  import("@/components/food/EditServingsSheet");
const loadFinishDaySheet = () => import("@/components/food/FinishDaySheet");
const CopyEntrySheet = lazyRetry(loadCopyEntrySheet);
const CopyMealSheet = lazyRetry(
  () => import("@/components/food/CopyMealSheet")
);
const QuickMealPortionSheet = lazyRetry(loadQuickMealPortionSheet);
const HeroDrillDownSheet = lazyRetry(loadHeroDrillDownSheet);
const ServingSizeDrawer = lazyRetry(loadServingSizeDrawer);
const EditServingsSheet = lazyRetry(loadEditServingsSheet);
const FinishDaySheet = lazyRetry(loadFinishDaySheet);
const MyFoodsSheet = lazyRetry(() => import("@/components/food/MyFoodsSheet"));
const CustomFoodSheet = lazyRetry(
  () => import("@/components/food/CustomFoodSheet")
);
const RecipeBuilderSheet = lazyRetry(
  () => import("@/components/food/RecipeBuilderSheet")
);
const GroceryListSheet = lazyRetry(
  () => import("@/components/food/GroceryListSheet")
);
const ProModal = lazyRetry(() => import("@/components/ProModal"));
/* The water row reads the water hook, which Home's glass reads too.
   Loaded on its own, the hook goes into a chunk of its own rather than
   into the one Home and Food share for the calorie ring. It loads as the
   diary first draws, under the meals. */
const FoodWaterRow = lazyRetry(() => import("@/components/food/FoodWaterRow"));
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { validateFoodEntry } from "@/lib/foodValidation";
import { offProductToPortion, type OffProductLike } from "@/lib/offNutrition";
import {
  compareQuickAddTallies,
  orderQuickAddItems,
  pickRepresentativeMeal,
  type QuickAddItem,
} from "@/lib/quickAddOrder";
import { isKeptFood } from "@/lib/recipeMath";
import { isGenericAiFoodName } from "@/lib/aiFoodIdentification";
import { isQuickAddName } from "@/lib/quickAddName";
import {
  useFoodFavourites,
  type CustomFoodInput,
  type FoodFavourite,
  type RecipeInput,
} from "@/hooks/useFoodFavourites";
import { useSubscription } from "@/lib/subscription";
import { useFoodAnalysis } from "@/hooks/useFoodAnalysis";
import { useAiConsent } from "@/hooks/useAiConsent";
const AiConsentSheet = lazyRetry(
  () => import("@/components/food/AiConsentSheet")
);
import { useEffectiveTargets } from "@/hooks/useEffectiveTargets";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useVoiceFoodInput } from "@/hooks/useVoiceFoodInput";
import { useWidgetFoodSection } from "@/hooks/useHomeWidgetSections";
import FoodHeroCard from "@/components/food/FoodHeroCard";
import { useRingHandedOff } from "@/lib/ringHandoff";
import FoodMacroRow from "@/components/food/FoodMacroRow";
import MetabolismCard from "@/components/food/MetabolismCard";
import MyFoodsRow from "@/components/food/MyFoodsRow";
import PlanLevelOffer from "@/components/food/PlanLevelOfferCard";
import RaceCutOffer from "@/components/food/RaceCutOfferCard";
import { StepActivityOffer } from "@/components/food/StepActivityOfferCard";
import FoodLogFlight from "@/components/food/FoodLogFlight";
import { useFoodLogFlight } from "@/hooks/useFoodLogFlight";
import { foodArtKindFor, foodArtUrl, logHeading } from "@/lib/foodArt";
import FoodTimeline from "@/components/food/FoodTimeline";
import FoodDateBar from "@/components/food/FoodDateBar";
import FoodTargetsLink from "@/components/food/FoodTargetsLink";
import FoodWeekStrip from "@/components/food/FoodWeekStrip";
import { useIncompleteFoodDays } from "@/hooks/useIncompleteFoodDays";
import { setFoodDayIncomplete } from "@/lib/incompleteFoodDays";
import { SectionErrorBoundary } from "@/components/SectionErrorBoundary";
import { foodWeek, foodWeekStart } from "@/lib/foodWeek";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useLocalHour } from "@/hooks/useLocalHour";
import { keepFoodDraft, keptFoodDraft } from "@/lib/foodDraft";
import { useDailyTargetsInRange } from "@/hooks/useDailyTargetsInRange";
import FoodOfflineBanner from "@/components/food/FoodOfflineBanner";
import {
  entryPortion,
  mealFromItems,
  nameFromItems,
  rescaleMealPortion,
} from "@/lib/mealPortion";
import { useScanUsage } from "@/hooks/useScanUsage";
import { useInFlightGuard } from "@/hooks/useInFlightGuard";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import { useScanButtonOverrides } from "@/components/food/scanButtonOverrides";
import FoodComposerCard from "@/components/food/FoodComposerCard";
import ScanGrow from "@/components/food/ScanGrow";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import FoodProOffer from "@/components/food/FoodProOffer";
import { FoodSkeleton } from "@/components/LoadingSkeleton";
import type {
  PantrySuggestion,
  QuickAddSection,
  OffFailure,
  OFFResult,
} from "@/components/food/FoodSuggestionsDropdown";
import {
  MEAL_LABELS,
  inferMostLikelyMealSlot,
  typicalHourForMeal,
  type MealKey,
} from "@/components/food/mealConstants";
import { mealLoggedAt, mealSlotFor } from "@/lib/mealSlots";
import { sumMealTotals } from "@/lib/mealTotals";
import { recoverySportOf } from "@/lib/recoveryFood";
import type { DayBudget } from "@/lib/portionLeft";
import { track as trackFoodEvent } from "@/lib/foodAnalytics";
import { sweepFoodPhotosOnce } from "@/lib/foodPhotoStore";
import Card from "@/components/ui/Card";

/** Quick add rows shown when the box is focused, and how many its More
 *  row opens to. */
const QUICK_ADD_SHOWN = 5;
const QUICK_ADD_MORE = 15;

const DEFAULT_QUICK_MEALS = [
  { name: "Grilled Chicken & Rice", cal: 450, pro: 40, carb: 45, fat: 12 },
  { name: "Protein Shake", cal: 250, pro: 30, carb: 20, fat: 5 },
  { name: "Oatmeal & Banana", cal: 350, pro: 10, carb: 60, fat: 8 },
  { name: "Eggs on Toast", cal: 380, pro: 22, carb: 30, fat: 18 },
  { name: "Greek Yoghurt & Berries", cal: 200, pro: 15, carb: 25, fat: 5 },
  { name: "Tuna Salad", cal: 300, pro: 35, carb: 10, fat: 12 },
];

// Rotating placeholder examples — shown in the NL input when empty +
// unfocused. The input does dual duty: short terms ("Eggs") surface
// database/search suggestions, longer phrases ("200g chicken & rice")
// parse as natural language. The first prompt makes both modes
// explicit; subsequent rotations show real strings the parser
// handles, which serve as both decoration and a working tutorial.
// The first two name the two modes between them. Each must fit the
// composer's field on one line beside the pencil and the camera, which
// leave the text 196px on a 320px phone.
const NL_EXAMPLE_PROMPTS = [
  "Search a food",
  "Describe a meal",
  "Try “eggs on toast”",
  "Try “200g chicken”",
];

// Meal slot ordering + labels live in components/food/mealConstants
// so the extracted child components (FoodComposerCard,
// FoodSuggestionsDropdown) share the same identity without prop-
// drilling.

export default function Food() {
  const uid = useUid();
  const { saveLog } = useDailyLogs();

  // Food6 ci5: deep-link `/food?date=YYYY-MM-DD` makes the URL the
  // source of truth for which day the diary shows. Lets external
  // links (notifications, share cards, Home2 widgets) point at a
  // specific day, and means browser back/forward navigates between
  // days the same way the on-screen arrows do. URL writes are
  // {replace:true} so each arrow tap doesn't accumulate history.
  // Out-of-range or malformed `?date=` values silently fall back to
  // today rather than throwing — direct URLs come from many places
  // and should be lenient.
  const [searchParams, setSearchParams] = useSearchParams();
  /* The session a finish screen's "Log recovery food" came from, if any. */
  const refuelSport = recoverySportOf(searchParams.get("context"));
  const navigate = useNavigate();
  /* The food-box hint goes first on its visit (FV2): the Pro line under
     the box waits until the hint has been closed, so the first visit shows
     one thing at a time. */
  const composerHint = useGuideHint("food-composer");
  const [composerHintClosed, setComposerHintClosed] = useState(false);
  const proLineWaits = hintDue({
    allowed: composerHint.allowed,
    owed: composerHint.owed,
    closed: composerHintClosed,
  });
  const FOOD_TAP_BACK_DAYS = 90;
  // Today, from the shared day key: it moves at midnight and when the app
  // comes back, so a diary left open overnight opens on the new day.
  const todayStr = useLocalDateKey();
  const minDateStr = format(
    addDays(parseLocalDate(todayStr), -FOOD_TAP_BACK_DAYS),
    "yyyy-MM-dd"
  );
  const selectedDate = useMemo(() => {
    const fromUrl = searchParams.get("date");
    if (
      fromUrl &&
      /^\d{4}-\d{2}-\d{2}$/.test(fromUrl) &&
      fromUrl >= minDateStr &&
      fromUrl <= todayStr
    ) {
      return fromUrl;
    }
    return todayStr;
  }, [searchParams, minDateStr, todayStr]);
  const setSelectedDate = useLatestCallback((next: string) => {
    setSearchParams(
      (params) => {
        const updated = new URLSearchParams(params);
        if (next === todayStr) updated.delete("date");
        else updated.set("date", next);
        return updated;
      },
      { replace: true }
    );
  });
  const [scanOpen, setScanOpen] = useState(false);
  /* Each Scan tap starts a fresh scanner session. The analyzer stays
     mounted after its camera is closed with the X, so a tap that toggled
     it would close it, and a second tap would be needed to open it.
     Keying it by session remounts it, and its camera opens on every tap. */
  const [scanSession, setScanSession] = useState(0);
  /* A barcode with no match (F2d). Type details opens the product form
     with its code; leaving the form without saving reopens the scanner on
     the same choice, so Describe it is still one tap away. Describe it
     opens the composer asking what the product is. */
  const [manualBarcode, setManualBarcode] = useState<string | null>(null);
  const manualSavedRef = useRef(false);
  const [scanForkCode, setScanForkCode] = useState<string | null>(null);
  const [describeHint, setDescribeHint] = useState(false);
  /* The opening animation: the Scan button's box when tapped, until the
     layer that grows out of it has faded (null under reduced motion). */
  const [scanGrowFrom, setScanGrowFrom] = useState<DOMRect | null>(null);
  const [scannerShown, setScannerShown] = useState(false);
  const reducedMotion = useReducedMotion();
  // A meal typed and not yet logged survives a tab switch (`foodDraft`).
  const [{ text: nlInput, revision: nlInputRevision }, setNlDraft] = useState(
    () => ({ text: keptFoodDraft(uid, selectedDate), revision: 0 })
  );
  useEffect(() => {
    keepFoodDraft(uid, nlInput, selectedDate);
  }, [uid, nlInput, selectedDate]);
  // The draft's revision now, for a save that finishes later.
  const nlRevisionRef = useRef(nlInputRevision);
  useEffect(() => {
    nlRevisionRef.current = nlInputRevision;
  }, [nlInputRevision]);
  const setNlInput = useCallback((text: string) => {
    setNlDraft((draft) => ({ text, revision: draft.revision + 1 }));
  }, []);
  const [nlParsing, setNlParsing] = useState(false);
  /* The list under the box is the focused field's: focusing turns it on
     (FoodComposerCard's onFocus) and leaving the field turns it off. It
     starts off, so a meal kept from earlier in the visit (`foodDraft`)
     does not search the food database as the page opens and lay a list
     over the page before the person has touched anything. */
  const [suggestionsActive, setSuggestionsActive] = useState(false);
  // Rotating placeholder index — cycles through example meals every few
  // seconds when the input is empty and not focused. Teaches users what
  // kind of string the NL parser understands without needing a help doc.
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const [inputFocused, setInputFocused] = useState(false);
  /* The meal a log goes to is the one the clock says, while the diary
     is on today: nothing on the page asks for it (the owner, 11 November
     2026), and the sheet a diary row opens moves a food to another
     meal. On another day there is none, as there was none when the
     meal chip stood in the field and a change of day cleared it; that
     log's meal is read from when it was written (`mealSlotFor`). */
  const clockHour = useLocalHour();
  const targetMeal = useMemo<MealKey | null>(
    () =>
      selectedDate === todayStr ? inferMostLikelyMealSlot(clockHour) : null,
    [selectedDate, todayStr, clockHour]
  );
  // Food6 a2: tap-on-hero opens a detailed nutrition-breakdown sheet
  // (calories + macros + activity-burn adjustment). Read-only — the
  // sheet is a drill-down for review, not an editing surface.
  const [heroSheetOpen, setHeroSheetOpen] = useState(false);
  const [heroSheetUsed, setHeroSheetUsed] = useState(false);
  const openHeroSheet = useCallback(() => {
    setHeroSheetUsed(true);
    setHeroSheetOpen(true);
  }, []);
  /* Fetch the tap-opened sheets once the page is up (see their loaders). */
  useEffect(() => {
    const id = window.setTimeout(() => {
      for (const load of [
        loadHeroDrillDownSheet,
        loadServingSizeDrawer,
        loadQuickMealPortionSheet,
        loadCopyEntrySheet,
        loadEditServingsSheet,
        loadFinishDaySheet,
      ])
        void load().catch(() => {});
    }, 1500);
    return () => window.clearTimeout(id);
  }, []);

  /* Food9 retention sweep. Meal photos live on the device now, so
     nothing server-side ages them out — this is what enforces the 90-day
     window (the diary's own tap-back limit, past which a photo is
     unreachable anyway) and the byte backstop. Once per uid per session,
     fire-and-forget: it must never delay the page, and a failed sweep
     just means the next session tries again. */
  useEffect(() => {
    if (!uid) return;
    void sweepFoodPhotosOnce(uid);
  }, [uid]);

  // Cycle the placeholder every 2.8s when the input is idle (empty +
  // unfocused). Stops the moment the user engages so the placeholder
  // doesn't shift mid-typing. The field names no meal, so it is free
  // to show what a log can look like.
  useEffect(() => {
    if (nlInput.trim() || inputFocused) return;
    const id = window.setInterval(() => {
      setPlaceholderIdx((i) => (i + 1) % NL_EXAMPLE_PROMPTS.length);
    }, 2800);
    return () => window.clearInterval(id);
  }, [nlInput, inputFocused]);
  // Swipe-to-delete: at most ONE row across the whole page can be open. State
  // lives here (at the page level), not per-row or per-section. Food rows
  // receive `isOpen` and `onOpenChange` as props — no context, no refs.
  const [openRowId, setOpenRowId] = useState<string | null>(null);

  // Optimistic delete: meals are immediately hidden from the visible list +
  // hero card totals when deleted, then actually removed from Firestore 3s
  // later. Tapping Undo on the toast within that window restores the row.
  // Gmail/Twitter/iOS Mail pattern — instant feedback + safe rollback.
  const [pendingDeleteIds, setPendingDeleteIds] = useState<Set<string>>(
    () => new Set()
  );

  const suggestionsRef = useRef<HTMLDivElement>(null);
  const {
    addFavourite,
    touchFavourite,
    getTimeRelevant,
    favourites,
    error: favouritesError,
    retry: retryFavourites,
    removeFavourite,
    restoreFavourite,
    updateFavourite,
    saveCustomFood,
    saveRecipe,
  } = useFoodFavourites();
  const [myFoodsOpen, setMyFoodsOpen] = useState(false);
  const [customFoodSheet, setCustomFoodSheet] = useState<{
    mode: "create" | "edit";
    food?: FoodFavourite;
  } | null>(null);
  const [recipeSheet, setRecipeSheet] = useState<{
    mode: "create" | "edit";
    food?: FoodFavourite;
  } | null>(null);
  const { isPro } = useSubscription();
  const { analyzeFoodText } = useFoodAnalysis();
  /* Permission before food goes to Google (src/lib/aiConsent.ts). One
     gate for the page: the composer uses it for typed meals and the
     scanner gets it as a prop, so both ask the same question once. */
  const aiConsent = useAiConsent();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /* Optimistic-hide set for long-press → remove. Chips with an id
     in here are filtered from the rendered row immediately so the
     user sees their action take effect before the deleteDoc round-
     trip. Cleared when the snapshot reflects the deletion (the
     chip won't reappear because the underlying favourite is gone)
     or rolled back if deleteDoc fails. The undo-toast Action also
     clears this set as part of restoring the doc.
     Lives up here (not next to handleRemoveFavourite below) because
     quickMeals useMemo reads from it — `useState` ordering matters. */
  const [pendingRemovalIds, setPendingRemovalIds] = useState<Set<string>>(
    () => new Set()
  );
  const visibleFavourites = useMemo(
    () => favourites.filter((f) => !pendingRemovalIds.has(f.id)),
    [favourites, pendingRemovalIds]
  );
  const keptFoodCount = useMemo(
    () =>
      visibleFavourites.filter((f) => isKeptFood(f) && f.name.trim()).length,
    [visibleFavourites]
  );
  /* Stable order cache, one entry a day and a meal (`quickOrderKey`).
     The frequency map underneath would otherwise reshuffle chips on
     every log (each new entry bumps a count and shifts ties).
     Snapshot the order ONCE per day and chosen meal and apply it on
     every render until either changes — vanished items drop, new
     items append at the end via `orderQuickAddItems` rather than
     rebuilding the whole cache and reintroducing the reshuffle bug. */
  const [quickAddOrderCache, setQuickAddOrderCache] = useState<
    Map<string, string[]>
  >(() => new Map());

  const [offResults, setOffResults] = useState<OFFResult[]>([]);
  /* OFF API outcome for the most recent query — surfaces inline
     fallback states in the suggestions dropdown so the user
     understands "we searched and there's nothing" vs "you haven't
     typed enough yet". */
  const [offEmpty, setOffEmpty] = useState(false);
  /* The online search failed for the query as it stands, or is being
     tried again. With foods found on the phone it is one line under
     them; with none it is a toast (below). */
  const [offFailure, setOffFailure] = useState<OffFailure | null>(null);
  const offDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /* Bumped by Retry, on the search-failure toast or its line under the foods
     found (`retryOffSearch`). Included in the OFF search effect deps so a
     retry re-runs the fetch against whatever the CURRENT query is (the user
     may have kept typing after the failure). */
  const [offRetryNonce, setOffRetryNonce] = useState(0);
  const [manualOpen, setManualOpen] = useState(false);
  const [offDrawerFood, setOffDrawerFood] = useState<OFFResult | null>(null);
  /* Hour-of-day pinned at the moment the user opens (or switches
     to) a date. F4 audit found that calling
     `getTimeRelevant(new Date().getHours(), 10)` directly inside
     the quickMeals useMemo was the F2 stable-ordering escape
     hatch: the hour wasn't a memo dep, so as wall-clock time
     advanced and the useMemo recomputed for unrelated reasons
     (a meal logged or deleted), a different time-of-day window
     could roll in via `getTimeRelevant`. The new favourite set
     would drop a previously-cached key, the cache filter would
     skip it at render, and a different chip would silently fill
     the slot. The user saw "chips change seconds apart" without
     touching anything that should have caused it. Pinning at
     selectedDate change makes the favourite set stable across
     the session for that date — the F2 stable-order contract
     is now intact at both the cache layer AND its upstream
     favourite-set computation. */
  const timeRelevantHour = useMemo(() => {
    /* selectedDate referenced here only to wire the recompute
       trigger — the hour value doesn't derive from selectedDate,
       it's "what's the wall-clock hour right now, at the moment
       this date was opened". The eslint-exhaustive-deps rule
       flags selectedDate as unnecessary because the body
       doesn't read it; the void reference satisfies the linter
       while keeping the freeze-on-date-change semantics
       readable to future maintainers. */
    void selectedDate;
    return new Date().getHours();
  }, [selectedDate]);
  /* The pantry's time of day follows the meal being added to (Food11
     call 7): breakfast offers the morning's foods at any hour it is
     logged. Snacks, and no meal chosen, have no hour of their own and
     keep the clock's, pinned as above. */
  const favouritesHour = typicalHourForMeal(targetMeal) ?? timeRelevantHour;

  /* Suspicious-value confirm state for the NL parse path. The
     pending save closure is captured at validation time and
     replayed on confirm — closures over `items` / `confidence` /
     `targetMeal` so the eventual save uses the same data the user
     was warned about, even if state changes mid-prompt. */
  const [nlWarnTitle, setNlWarnTitle] = useState<string | null>(null);
  const [nlWarnDescription, setNlWarnDescription] = useState<string>("");
  const [nlPendingSave, setNlPendingSave] = useState<
    (() => Promise<void>) | null
  >(null);

  const selectedDateObj = useMemo(
    () => new Date(selectedDate + "T12:00:00"),
    [selectedDate]
  );
  // Nutr1 (expenditure-inclusive): finalTarget === baseTarget (flat, no
  // eat-back). Day-type fuelling is a net-neutral macro shift; burn is
  // display-only.
  const dailyTargets = useEffectiveTargets(selectedDateObj);
  const dayTrainingSessions = dailyTargets.daySessions;
  const distanceUnit = useDistanceUnit();
  const voiceInput = useVoiceFoodInput({
    onTranscript: (text) => {
      setNlInput(text);
    },
    onComplete: (text) => {
      setNlInput(text);
      setInputFocused(true);
      setSuggestionsActive(true);
      inputRef.current?.focus();
    },
    onError: (msg) => {
      toast.error(msg, { id: "food-voice-error" });
    },
  });
  const [groceryOpen, setGroceryOpen] = useState(false);
  const scanUsage = useScanUsage();
  // #978 — at the AI-scan gate, open the inline ProModal (contextual, at the
  // moment of intent) instead of a hard /upgrade redirect. Only free users
  // reach this: a trial or Pro account's scanner has no offer in it. The
  // full /upgrade comparison page stays reachable from elsewhere.
  const [showProModal, setShowProModal] = useState(false);
  const handleUpgrade = () => {
    setShowProModal(true);
  };
  const scanOverrides = useScanButtonOverrides(scanUsage.isPro, (origin) => {
    haptic();
    setScannerShown(false);
    setScanGrowFrom(origin && !reducedMotion ? origin : null);
    setScanForkCode(null);
    setDescribeHint(false);
    setScanSession((n) => n + 1);
    setScanOpen(true);
  });

  /* The read starts the day before the week in view: that covers the week
     strip's seven days and the day before any day in the week (Copy
     yesterday), and it stays put while the user moves around one week. */
  const weekStartKey = foodWeekStart(selectedDate);
  const dayBeforeWeek = format(
    addDays(parseLocalDate(weekStartKey), -1),
    "yyyy-MM-dd"
  );
  const recentMealsFrom = recentMealsWindow(todayStr).from;
  const mealsFrom =
    dayBeforeWeek < recentMealsFrom ? dayBeforeWeek : recentMealsFrom;
  const {
    meals,
    getMealsForDate,
    deleteMeal,
    editMeal,
    loading: mealsLoading,
    error: mealsError,
    serverConfirmed: mealsServerConfirmed,
    refresh: refreshMeals,
  } = useMeals({
    from: mealsFrom,
    to: todayStr,
  });

  /* The failed half of a delete comes back on screen: `pendingDeleteIds`
     drives both the row's visibility and the day's calorie total, so
     dropping the ids whose write rejected restores both at once. The rule
     itself lives in `commitMealDeletes`; this is the wiring. */
  const commitDeletes = useCallback(
    (mealIds: string[], foodName: string) =>
      commitMealDeletes(mealIds, foodName, {
        deleteMeal,
        restore: (failed) =>
          setPendingDeleteIds((prev) => {
            const next = new Set(prev);
            for (const id of failed) next.delete(id);
            return next;
          }),
        report: (name) =>
          toast.error(`Couldn’t delete ${name}. Try again.`, {
            id: "food-delete-error",
          }),
      }),
    [deleteMeal]
  );

  /* Hide the entries now, delete them when the undo window closes, and
     hand back the toast's Undo. Deleting a row and stepping its servings
     down both come here. Leaving the app writes the delete early, and the
     toast `toastId` names goes with it: sonner holds a toast while the
     page is hidden, and its Undo would come back with nothing to undo. */
  const hideThenDelete = (
    mealIds: string[],
    foodName: string,
    toastId: string
  ) =>
    deleteAfterUndoWindow(mealIds, {
      hide: (ids) =>
        setPendingDeleteIds((prev) => {
          const next = new Set(prev);
          for (const id of ids) next.add(id);
          return next;
        }),
      show: (ids) =>
        setPendingDeleteIds((prev) => {
          const next = new Set(prev);
          for (const id of ids) next.delete(id);
          return next;
        }),
      // On success the ids stay in pendingDeleteIds: the Firestore
      // onSnapshot drops the meals from the array, making the pending ids a
      // harmless no-op filter on entries that no longer exist. Clearing
      // them before that snapshot arrives flashes the rows back into the
      // list. `commitDeletes` clears only the ids whose write REJECTED.
      commit: (ids) => {
        toast.dismiss(toastId);
        void commitDeletes([...ids], foodName);
      },
    });

  // Food6 ci3+perf: capture initial-render duration. `renderStartRef`
  // takes its first-paint timestamp from the post-mount effect (rather
  // than lazy useState which would trip the react-hooks/purity rule
  // for the impure `performance.now()` call inside render). The second
  // effect fires the telemetry once when `mealsLoading` transitions to
  // false — that's the moment the user sees real diary content rather
  // than skeleton state. Reported once per session via the ref guard.
  const renderStartRef = useRef<number>(0);
  const renderReportedRef = useRef(false);
  useEffect(() => {
    renderStartRef.current = performance.now();
  }, []);
  useEffect(() => {
    if (mealsLoading || renderReportedRef.current) return;
    if (renderStartRef.current === 0) return;
    const ms = performance.now() - renderStartRef.current;
    trackFoodEvent("food_initial_render_ms", { durationMs: Math.round(ms) });
    renderReportedRef.current = true;
  }, [mealsLoading]);
  const todaysMeals = useMemo(
    () => getMealsForDate(selectedDate),
    [getMealsForDate, selectedDate]
  );

  const [prevDate, setPrevDate] = useState(selectedDate);
  const [dateDir, setDateDir] = useState<-1 | 0 | 1>(0);
  /* The hero draws in when Food opens. A day switch remounts it (the
     `key` below, which also resets its log haptic and celebration
     guards), and from then on it arrives at the day's figures rather
     than counting up from zero on every tap of the week strip. Nor does it
     draw in while Home's wheel grows into it (`ringHandoff.ts`). */
  const [heroDrawIn, setHeroDrawIn] = useState(true);
  const heroArriving = useRingHandedOff();
  if (prevDate !== selectedDate) {
    setDateDir(selectedDate > prevDate ? 1 : -1);
    setPrevDate(selectedDate);
    if (heroDrawIn) setHeroDrawIn(false);
    // Clear any in-flight typed text on date change. Without this,
    // typing "2 eggs" for today, then tapping yesterday on the date
    // bar, would silently submit "2 eggs" against yesterday — a
    // trust-destroying bug because the calorie totals on both days
    // shift and the user can't see why.
    if (nlInput) setNlInput("");
  }

  // Visible meals = all of today's meals minus any that are pending delete.
  // Used for meal sections, hero card totals, and the food row list so the
  // user sees an instant disappearance while the 3s undo window is active.
  const visibleTodaysMeals = useMemo(
    () =>
      pendingDeleteIds.size === 0
        ? todaysMeals
        : todaysMeals.filter((m) => !pendingDeleteIds.has(m.id)),
    [todaysMeals, pendingDeleteIds]
  );

  const previousDayKey = useMemo(
    () => format(addDays(parseLocalDate(selectedDate), -1), "yyyy-MM-dd"),
    [selectedDate]
  );
  const previousDayMeals = getMealsForDate(previousDayKey);
  const previousDayCopy = useMemo(
    () =>
      buildCopyPreviousDay(previousDayMeals, selectedDate, pendingDeleteIds),
    [previousDayMeals, selectedDate, pendingDeleteIds]
  );
  const [copyingPreviousDay, setCopyingPreviousDay] = useState(false);

  const handleCopyPreviousDay = async () => {
    if (!uid || !previousDayCopy || copyingPreviousDay) return;
    setCopyingPreviousDay(true);
    try {
      const result = await copySelectedMeals(
        uid,
        selectedDate,
        previousDayCopy.selections
      );
      if (result.created.length > 0) {
        haptic("success");
        const count = result.created.length;
        notifyMealsLogged(
          uid,
          result.created.map((entry) => entry.id),
          `Copied ${count} ${count === 1 ? "meal" : "meals"} from ${isToday ? "yesterday" : "the day before"}`,
          { path: "copy" }
        );
      }
      if (result.error !== null) {
        haptic("error");
        logger.error("[copy-previous-day] Failed:", result.error);
        toast.error("Couldn’t copy meals. Try again.");
      }
    } finally {
      setCopyingPreviousDay(false);
    }
  };

  // The day's totals, from the meals on screen: the ring and macro columns
  // drop the moment an entry is deleted and come back if it is undone. The
  // same summer as every other surface's totals (`sumMealTotals`).
  const dailyTotals = useMemo(
    () => sumMealTotals(visibleTodaysMeals),
    [visibleTodaysMeals]
  );
  /* The Home Screen food widget's calories and protein (Wid1) follow a
     meal logged, edited or deleted here at once, without Home being drawn:
     today's figures as the wheel above shows them, with no protein goal
     below the essential-fat floor (Nutr3). Only today's: a day further
     back in the diary is not what the widget draws. */
  useWidgetFoodSection(
    uid,
    todayStr,
    selectedDate === todayStr && !mealsLoading && !mealsError
      ? {
          eaten: dailyTotals.calories,
          target: dailyTargets.finalTarget,
          protein: dailyTotals.protein,
          proteinTarget: dailyTargets.targetInfeasible
            ? 0
            : dailyTargets.protein,
        }
      : null
  );
  /* The day as the portion sheets count against it: what is logged and
     the targets, for their "left after this" line. */
  const dayBudget: DayBudget = {
    calories: dailyTotals.calories,
    protein: dailyTotals.protein,
    calorieTarget: dailyTargets.finalTarget,
    proteinTarget: dailyTargets.protein,
  };

  /* The day the account began, as Home's strip and Analytics read it, so
     the week strip draws no ring before it (Food10 (3)). */
  const { profile: accountProfile } = useAuth();
  const incompleteFoodDays = useIncompleteFoodDays(uid);
  const dayMarkedIncomplete = incompleteFoodDays.has(selectedDate);
  const accountStartKey = useMemo(
    () => startDayKey(accountProfile?.createdAt),
    [accountProfile?.createdAt]
  );

  /* The week strip. Each day's target as it stood is read over the same
     span as the meals, so the two move together and a week inside the
     last month never waits on a second read. The extra day covers the
     read's 24-hour arithmetic across a clock change. */
  const { targets: dayTargets } = useDailyTargetsInRange(
    uid,
    differenceInCalendarDays(
      parseLocalDate(todayStr),
      parseLocalDate(mealsFrom)
    ) + 1
  );
  const weekDays = useMemo(
    () =>
      foodWeek({
        selectedKey: selectedDate,
        todayKey: todayStr,
        minKey: minDateStr,
        meals,
        hiddenMealIds: pendingDeleteIds,
        snapshots: dayTargets,
        selectedTarget: dailyTargets.finalTarget,
        startKey: accountStartKey,
      }),
    [
      accountStartKey,
      selectedDate,
      todayStr,
      minDateStr,
      meals,
      pendingDeleteIds,
      dayTargets,
      dailyTargets.finalTarget,
    ]
  );

  useEffect(() => {
    const mealCount = todaysMeals.length;
    if (mealsLoading || mealsError) return;
    // Deleting/moving the final meal must also clear Home's food-day signal.
    // A cached empty query or a durable delete still waiting to sync is not
    // evidence of an empty server diary, so keep the old count until confirmed.
    if (mealCount === 0 && !mealsServerConfirmed) return;
    // Fire-and-forget previously: a failed log write (permission, offline)
    // would silently desync the streak system from the user's actual
    // activity. We removed the meal success toast in 0f68ff3
    // arguing visible meal-list state is the confirmation, but that
    // assumption only holds if the daily-log write actually succeeds.
    // Now we capture the failure — toast.error already same-id'd as
    // food-save-error so rapid retries collapse into one message.
    saveLog({
      date: selectedDate,
      meals: mealCount,
    }).catch((err) => {
      logger.error("[Food] daily log save failed", err);
      toast.error("Couldn’t update today’s log", { id: "food-save-error" });
    });
  }, [
    todaysMeals.length,
    selectedDate,
    saveLog,
    mealsLoading,
    mealsError,
    mealsServerConfirmed,
  ]);

  // Food6a-3: tap-back limited to 90 days; beyond that the History
  // page is the surface for review (privacy + data freshness).
  // Forward navigation is bounded by today — logging in the future
  // has no meaning in a diary. Bounds use todayStr / minDateStr
  // declared above alongside the URL-derived selectedDate.
  const changeDate = (delta: number) => {
    const d = new Date(selectedDate + "T12:00:00");
    const next = format(addDays(d, delta), "yyyy-MM-dd");
    if (next < minDateStr || next > todayStr) return;
    setSelectedDate(next);
    trackFoodEvent("food_date_navigated", {
      direction: delta < 0 ? "prev" : "next",
    });
  };

  const isToday = selectedDate === todayStr;

  /* A food logged today flies to the calorie wheel (Food11 call 6):
     `nextFlight` has when, `FoodLogFlight` draws it, and the hero holds
     the wheel's old calories until it lands. The picture is our drawing
     of the food, as its diary row has until a photo of its own has been
     read from the device. */
  const visibleMealIds = useMemo(
    () => visibleTodaysMeals.map((meal) => meal.id),
    [visibleTodaysMeals]
  );
  const logFlight = useFoodLogFlight({
    day: selectedDate,
    isToday,
    ready: !mealsLoading,
    ids: visibleMealIds,
    calories: dailyTotals.calories,
    reducedMotion,
  });
  const flyingMeal = logFlight.flight
    ? visibleTodaysMeals.find((meal) => meal.id === logFlight.flight?.mealId)
    : undefined;
  const foodFlight = logFlight.flight
    ? {
        key: logFlight.flight.mealId,
        src: foodArtUrl(
          foodArtKindFor([
            flyingMeal?.foodName ?? "",
            ...(flyingMeal?.items ?? []).map((item) => item.name ?? ""),
          ])
        ),
        fromCalories: logFlight.flight.fromCalories,
        target: dailyTargets.finalTarget,
      }
    : null;
  const canGoBack = selectedDate > minDateStr;
  const canGoForward = selectedDate < todayStr;
  const daySwipe = useDaySwipe({
    canGoBack,
    canGoForward,
    onStep: changeDate,
  });

  // Swipe-to-delete: close any open row when the user taps outside a food row.
  // A row marks itself with `data-food-row` so we can detect the boundary via
  // Element.closest. No-op if no row is currently open.
  useEffect(() => {
    if (!openRowId) return;
    const handler = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-food-row]")) return;
      setOpenRowId(null);
    };
    document.addEventListener("pointerdown", handler);
    return () => document.removeEventListener("pointerdown", handler);
  }, [openRowId]);

  const suggestions = useMemo(() => {
    const parts = nlInput.split(/,/);
    const lastPart = (parts[parts.length - 1] || "").trim();
    return lastPart.length >= 2 ? getFoodSuggestions(lastPart, 4) : [];
  }, [nlInput]);

  /** Pantry typeahead — case-insensitive substring match across the
   *  user's whole favourites collection. F2d locked decision: gate
   *  OFF (no useCount>=2 graduation filter) for this surface because
   *  typing 2+ chars is an explicit intent signal that the ambient
   *  chip row doesn't have. Capped at 3 to keep the dropdown lean —
   *  the chip row + manual search still cover the long tail.
   *  Mapped to the dropdown's narrower PantrySuggestion shape so the
   *  full FoodFavourite (with Timestamp + timeOfDay) doesn't leak
   *  into the presentational component's prop contract. */
  const pantrySuggestions = useMemo<PantrySuggestion[]>(() => {
    const parts = nlInput.split(/,/);
    const lastPart = (parts[parts.length - 1] || "").trim();
    if (lastPart.length < 2) return [];
    const needle = lastPart.toLowerCase();
    return visibleFavourites
      .filter((f) => f.name.toLowerCase().includes(needle))
      .slice(0, 3)
      .map((f) => ({
        id: f.id,
        name: f.name,
        calories: f.calories,
        protein: f.protein,
        carbs: f.carbs,
        fat: f.fat,
        ...(f.fiber != null ? { fiber: f.fiber } : {}),
        ...(f.sugar != null ? { sugar: f.sugar } : {}),
        ...(f.sodium != null ? { sodium: f.sodium } : {}),
        ...(f.micros ? { micros: f.micros } : {}),
        servingSize: f.servingSize,
        useCount: f.useCount,
        source: f.source,
        ...(f.kind ? { kind: f.kind } : {}),
        ...(f.recipe ? { recipe: f.recipe } : {}),
      }));
  }, [nlInput, visibleFavourites]);

  const offSearchQuery = useMemo(() => {
    const parts = nlInput.split(/,/);
    const lastPart = (parts[parts.length - 1] || "").trim();
    return lastPart.length >= 2 && suggestionsActive ? lastPart : null;
  }, [nlInput, suggestionsActive]);

  /* Dropdown surfaces local NL suggestions, OFF results, OR an
     inline "No matches" fallback row when the OFF API completed
     with zero matches and we have no local suggestions to show.
     Without that fallback the dropdown silently disappeared and
     the user had no signal that the search returned nothing. */
  const hasLocalMatches =
    pantrySuggestions.length > 0 || suggestions.length > 0;
  const showSuggestions =
    suggestionsActive &&
    (hasLocalMatches ||
      offResults.length > 0 ||
      (offEmpty && offSearchQuery !== null));

  const [prevOffQuery, setPrevOffQuery] = useState(offSearchQuery);
  if (offSearchQuery !== prevOffQuery) {
    setPrevOffQuery(offSearchQuery);
    // A failure belongs to the query it was for.
    setOffFailure(null);
    if (offSearchQuery === null) {
      setOffResults([]);
      /* Reset the inline empty state when the query clears so a
         stale "No matches" doesn't linger after the user has
         deleted their input. */
      setOffEmpty(false);
    }
  }

  useEffect(() => {
    if (!offSearchQuery) return;
    // Guard against out-of-order resolution: a newer query or Retry supersedes
    // this run. `cancelled` (set in cleanup) gates every state write, and the
    // AbortController cancels the in-flight fetch so a stale response can't
    // overwrite a newer one after resolving late.
    let cancelled = false;
    const controller = new AbortController();
    if (offDebounceRef.current) clearTimeout(offDebounceRef.current);
    offDebounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(offSearchQuery)}&search_simple=1&action=process&json=1&page_size=4&fields=product_name,brands,nutriments,serving_size&lc=en&countries_tags_contains=en`,
          { signal: controller.signal }
        );
        if (!res.ok) throw new Error(`OFF HTTP ${res.status}`);
        const data = await res.json();
        const products: OFFResult[] = (data.products || [])
          .filter(
            (p: {
              product_name?: string;
              nutriments?: Record<string, number>;
            }) => p.product_name && p.nutriments
          )
          .map((p: OffProductLike) => {
            // The barcode path's converter, shared: OFF publishes
            // nutrients per 100 g, so a stated gram serving scales the
            // numbers to that serving (high confidence) and anything else
            // is labelled "100g" and flagged low, which the drawer turns
            // into its confirm-serving banner. Pre-fix this mapping stored
            // the per-100 g values under the serving's label and flagged
            // HIGH precisely when a serving existed — a 30 g bar logged at
            // its 100 g numbers with the banner suppressed.
            const portion = offProductToPortion(p);
            return {
              name: portion.name,
              brand: portion.brand,
              calories: portion.calories,
              protein: portion.protein,
              carbs: portion.carbs,
              fat: portion.fat,
              ...(portion.fiber !== undefined ? { fiber: portion.fiber } : {}),
              ...(portion.sugar !== undefined ? { sugar: portion.sugar } : {}),
              ...(portion.sodium !== undefined
                ? { sodium: portion.sodium }
                : {}),
              ...(portion.micros ? { micros: portion.micros } : {}),
              servingSize: portion.servingSize,
              unitConfidence: portion.unitConfidence,
            };
          });
        if (cancelled) return; // a newer query/retry superseded this run
        setOffResults(products);
        setOffEmpty(products.length === 0);
        setOffFailure(null);
      } catch {
        // A superseded run's fetch is aborted in cleanup; that rejection is
        // not a user-facing failure, so drop it before touching state/toast.
        if (cancelled) return;
        /* Pre-F1 this caught silently with no user feedback. The
           catch fires for OFF API timeouts / network errors /
           5xx — distinct from a successful query that returned
           zero matches. */
        setOffResults([]);
        setOffEmpty(false);
        setOffFailure("failed");
      }
    }, 400);
    return () => {
      cancelled = true;
      controller.abort();
      if (offDebounceRef.current) clearTimeout(offDebounceRef.current);
    };
  }, [offSearchQuery, offRetryNonce]);

  // Re-runs the fetch: the nonce is in the effect's deps.
  const retryOffSearch = useCallback(() => {
    setOffFailure("retrying");
    setOffRetryNonce((n) => n + 1);
  }, []);

  /* A failed search is a toast only when it left nothing to pick. Over
     foods the phone did find, the toast said "Couldn’t search foods"
     across the foods it had just listed, and hid the top ones; there the
     dropdown says it in a line under them. The toast goes with the query
     it was for. */
  const offFailedEmpty = offFailure === "failed" && !hasLocalMatches;
  useEffect(() => {
    if (!offFailedEmpty) return;
    toast.error("Couldn’t search foods.", {
      id: "food-off-error",
      // sonner allows one action + one cancel, so both ways on stay on
      // the same toast.
      action: { label: "Retry", onClick: retryOffSearch },
      cancel: { label: "Log manually", onClick: () => setManualOpen(true) },
    });
    return () => {
      toast.dismiss("food-off-error");
    };
  }, [offFailedEmpty, retryOffSearch]);

  /* "2 eggs, toa" is a meal half written, so a match finishes its words. A
     food typed alone was a search, and its match opens how much, as an
     online one does (owner, 26 December 2026, DESIGN_DECISIONS §14bd): it
     used to fill the box and wait for Send. */
  const suggestionsFill = applyFoodSuggestionToInput(nlInput, "x") !== "x";
  const handleSuggestionSelect = (suggestion: FoodSuggestion) => {
    if (suggestionsFill) {
      setNlInput(applyFoodSuggestionToInput(nlInput, suggestion.name));
      setSuggestionsActive(false);
      return;
    }
    const { serving, ...figures } = suggestion;
    handleOFFSelect({
      ...figures,
      brand: "",
      servingSize: serving,
      known: true,
    });
  };

  const handleOFFSelect = (food: OFFResult) => {
    setOffDrawerFood(food);
    setSuggestionsActive(false);
    setNlInput("");
    setOffResults([]);
  };

  const handleOFFConfirm = async (servings: number) => {
    const food = offDrawerFood;
    if (!uid || !food) return;
    const s = servings;
    const entry = {
      calories: Math.round(food.calories * s),
      protein: Math.round(food.protein * s),
      carbs: Math.round(food.carbs * s),
      fat: Math.round(food.fat * s),
    };
    /* Database rows skipped validation on the premise that they reuse
       already-validated data. Open Food Facts is crowd-sourced and
       arrives unvalidated, so the blocked tier (negative / non-finite)
       applies here as on typed entries. Warn-tier values pass: a
       labelled product is the user's own evidence. */
    const verdict = validateFoodEntry(entry);
    if (verdict.kind === "blocked") {
      toast.error(verdict.reason, { id: "food-validation-error" });
      return;
    }
    const scaledFiber =
      food.fiber != null ? Math.round(food.fiber * s * 10) / 10 : undefined;
    const scaledSugar =
      food.sugar != null ? Math.round(food.sugar * s * 10) / 10 : undefined;
    const scaledSodium =
      food.sodium != null ? Math.round(food.sodium * s) : undefined;
    const scaledMicros = food.micros
      ? Object.fromEntries(
          Object.entries(food.micros)
            .filter(
              ([, v]) => typeof v === "number" && Number.isFinite(v) && v > 0
            )
            .map(([k, v]) => [k, Math.round((v as number) * s * 10) / 10])
        )
      : undefined;
    const hasScaledMicros =
      scaledMicros && Object.keys(scaledMicros).length > 0;
    try {
      const added = await createMealEntry(uid, {
        date: selectedDate,
        foodName: food.name,
        items: [
          {
            name: food.name,
            portionSize:
              s !== 1 ? `${s}x ${food.servingSize}` : food.servingSize,
            ...entry,
            ...(scaledFiber !== undefined ? { fiber: scaledFiber } : {}),
            ...(scaledSugar !== undefined ? { sugar: scaledSugar } : {}),
            ...(scaledSodium !== undefined ? { sodium: scaledSodium } : {}),
            ...(hasScaledMicros ? { micros: scaledMicros } : {}),
          },
        ],
        totalCalories: entry.calories,
        totalProtein: entry.protein,
        totalCarbs: entry.carbs,
        totalFat: entry.fat,
        ...(scaledFiber !== undefined ? { totalFiber: scaledFiber } : {}),
        ...(scaledSugar !== undefined ? { totalSugar: scaledSugar } : {}),
        ...(scaledSodium !== undefined ? { totalSodium: scaledSodium } : {}),
        ...(hasScaledMicros ? { totalMicros: scaledMicros } : {}),
        confidence: "database",
        createdAt: Timestamp.now(),
        // The armed meal slot applies here exactly as on every other
        // save path; this one ignored it, so a search pick landed
        // by time of day and the NEXT save inherited the stale slot.
        ...(targetMeal ? { meal: targetMeal } : {}),
      });
      void addFavourite({ ...food, source: "search" });
      setOffDrawerFood(null);
      notifyMealsLogged(uid, [added.id], `Logged ${food.name}`, {
        path: food.known ? "typeahead" : "barcode",
      });
      // No success toast — the food appears in the meal list and the
      // macro tiles animate, which is the confirmation. See ToastProvider
      // commit notes for the wider rule.
    } catch {
      toast.error("Couldn’t save. Try again.", {
        id: "food-save-error",
      });
    }
  };

  const handleNLParse = async () => {
    if (!nlInput.trim() || !uid || nlParsing) return;
    // Autocomplete is a separate, optional request. Once the user submits,
    // cancel its effect and dismiss its stale error before parsing/saving.
    setSuggestionsActive(false);
    toast.dismiss("food-off-error");
    setNlParsing(true);
    let items: ParsedFood[];
    let confidence: string;
    /* Why a Pro account's meal was read on the phone, when the day's AI
       reads are used. It goes in whichever toast answers this meal: one of
       its own was covered by that toast the moment it showed. */
    let readOnPhone: string | undefined;
    /* A Pro typed meal goes to Gemini only with the person's yes: asked
       the first time (AiConsentSheet), and never sent once they have said
       no, when it is read on the phone as a free account's is — and
       logged all the same. Closing the question without an answer logs
       nothing and keeps the draft, so Log asks again. */
    const consent = isPro ? await aiConsent.gate.ensure() : null;
    if (consent === "dismissed") {
      setNlParsing(false);
      return;
    }
    if (consent === "allowed") {
      try {
        const { data: result, limitReached } = await analyzeFoodText(nlInput);
        if (limitReached)
          readOnPhone =
            "You’ve used today’s AI reads, so this was read on your phone.";
        // Every item needs a calorie figure to log. One the model wrote as
        // words is read as the local parser would read the meal; a macro it
        // left out is 0, as the scan path counts it, never the NaN total
        // the raw value made.
        if (
          result &&
          result.items?.length > 0 &&
          result.items.every((i) => parseModelNumber(i.calories) !== null)
        ) {
          items = result.items.map((i) => ({
            name: i.name,
            calories: modelNumber(i.calories),
            protein: modelNumber(i.protein),
            carbs: modelNumber(i.carbs),
            fat: modelNumber(i.fat),
            // Carry the AI's portion estimate ("1 cup", "200g", etc.)
            // through to the save path so the diary row records what
            // the AI thought it identified instead of a placeholder.
            ...(i.portionSize ? { portionLabel: i.portionSize } : {}),
          }));
          confidence = "ai-parse";
        } else {
          items = parseFoodText(nlInput);
          confidence = "nl-parse";
        }
      } catch {
        items = parseFoodText(nlInput);
        confidence = "nl-parse";
      }
    } else {
      items = parseFoodText(nlInput);
      confidence = "nl-parse";
    }
    if (items.length === 0) {
      toast.error("Couldn’t read that. Try rewording it, or add it manually.", {
        id: "food-nl-error",
        description: readOnPhone,
        action: { label: "Log manually", onClick: () => setManualOpen(true) },
      });
      setNlParsing(false);
      return;
    }
    if (confidence === "nl-parse") {
      const quantityIssues = items.filter((i) => i.quantityIssue);
      if (quantityIssues.length > 0) {
        const corrections = quantityIssues.map((item) => {
          const issue = item.quantityIssue!;
          return `${item.name} (${issue.expectedUnit ? `use ${issue.expectedUnit}` : `reference portion: ${issue.referencePortion}`})`;
        });
        toast.warning(
          `Couldn’t calculate these quantities: ${corrections.join(", ")}. Nothing logged. Correct the description or add the foods manually.`,
          {
            id: "food-nl-warning",
            description: readOnPhone,
            duration: 10000,
            action: {
              label: "Edit description",
              onClick: (event) => {
                // Release the toast's focus restoration before handing
                // focus to the editable draft.
                event.currentTarget.blur();
                inputRef.current?.focus();
              },
            },
            cancel: {
              label: "Log manually",
              onClick: () => setManualOpen(true),
            },
          }
        );
        setNlParsing(false);
        return;
      }
      const unresolved = items.filter((i) => i.unrecognized);
      if (unresolved.length > 0) {
        toast.warning(
          `Couldn’t find macros for: ${unresolved.map((i) => i.name).join(", ")}. Nothing logged. Correct the description or add the foods manually.`,
          {
            id: "food-nl-warning",
            description: readOnPhone,
            action: {
              label: "Edit description",
              onClick: (event) => {
                event.currentTarget.blur();
                inputRef.current?.focus();
              },
            },
            cancel: {
              label: "Log manually",
              onClick: () => setManualOpen(true),
            },
          }
        );
        // Keep the whole draft: saving a known subtotal would lose the
        // unresolved foods from the diary and from later corrections.
        setNlParsing(false);
        return;
      }
    }
    /* Per-item suspicious-value validation. Runs only on freshly
       parsed user-entered text — database / barcode / quick-add
       paths skip validation (per F1 scope). Negative / NaN values
       are blocked outright; high-but-possible values open the
       Save anyway dialog with the offending item's verdict. The
       first warn surfaces; we don't chain dialogs for multi-item
       parses. */
    let warnVerdict: { title: string; description: string } | null = null;
    for (const item of items) {
      const v = validateFoodEntry({
        calories: item.calories,
        protein: item.protein,
        carbs: item.carbs,
        fat: item.fat,
      });
      if (v.kind === "blocked") {
        toast.error(v.reason, { id: "food-validation-error" });
        setNlParsing(false);
        return;
      }
      if (v.kind === "warn" && !warnVerdict) {
        warnVerdict = { title: v.title, description: v.description };
      }
    }

    const performNLSave = async () => {
      const totalCalories = items.reduce((s, i) => s + i.calories, 0);
      const totalProtein = items.reduce((s, i) => s + i.protein, 0);
      const totalCarbs = items.reduce((s, i) => s + i.carbs, 0);
      const totalFat = items.reduce((s, i) => s + i.fat, 0);
      try {
        const added = await createMealEntry(uid, {
          date: selectedDate,
          foodName: items.map((i) => i.name).join(", "),
          items: items.map((i) => ({
            name: i.name,
            // Preserve the user's typed portion when one was detected
            // (e.g. "200g", "150ml"); otherwise fall back to the
            // generic placeholder. Without this fallback the diary
            // row reads "1 serving" even when the user wrote "200g
            // chicken", which broke trust between input and record.
            portionSize: i.portionLabel ?? "1 serving",
            calories: i.calories,
            protein: i.protein,
            carbs: i.carbs,
            fat: i.fat,
          })),
          totalCalories,
          totalProtein,
          totalCarbs,
          totalFat,
          confidence,
          createdAt: Timestamp.now(),
          ...(targetMeal ? { meal: targetMeal } : {}),
        });
        // A completed save owns only its submitted draft. Revision tracking
        // also preserves a new entry that happens to use the same words.
        setNlDraft((draft) =>
          draft.revision === nlInputRevision
            ? { text: "", revision: draft.revision + 1 }
            : draft
        );
        /* Done with the box, unless more was typed while this saved: left
           focused and empty, it opened its Log again list over the row
           just logged, under the toast that names it. */
        if (nlRevisionRef.current === nlInputRevision) {
          if (document.activeElement === inputRef.current)
            inputRef.current?.blur();
          setInputFocused(false);
        }
        const inputSegmentCount = nlInput
          .split(/[,\n]+/)
          .map((s) => s.trim())
          .filter(Boolean).length;
        const mergedCount = inputSegmentCount - items.length;
        const itemNoun = items.length > 1 ? "items" : "item";
        const mergedSuffix =
          mergedCount > 0 ? ` (${mergedCount} combined)` : "";
        /* Source-aware success copy. AI-parsed entries surface
           "Logged from AI estimate" so the user understands the
           numbers came from an AI guess and can review them.
           Local NL parser keeps the existing item-count copy
           (the user typed it themselves). */
        if (confidence === "ai-parse") {
          notifyMealsLogged(uid, [added.id], "Logged from AI estimate", {
            path: "nl",
          });
        } else {
          notifyMealsLogged(
            uid,
            [added.id],
            `${items.length} ${itemNoun} logged${mergedSuffix}`,
            { path: "nl" },
            readOnPhone
          );
        }

        /* F2d grill — auto-add to Quick Add pantry. Fire-and-forget
           per item: the favourites write is best-effort cache (see
           addFavourite error-handling) and must not block the meal-
           save UX. Source is the parser origin so analytics can
           split graduation funnels by entry path; AI parses go in
           as "search" since the upstream union has no "ai" value
           and AI hits more closely resemble OFF database picks than
           free-text typing. */
        const favouriteSource = confidence === "ai-parse" ? "search" : "nl";
        for (const item of items) {
          void addFavourite({
            name: item.name,
            calories: item.calories,
            protein: item.protein,
            carbs: item.carbs,
            fat: item.fat,
            servingSize: item.portionLabel,
            source: favouriteSource,
          });
        }
      } catch {
        toast.error("Couldn’t save. Try again.", {
          id: "food-save-error",
        });
      }
      setNlParsing(false);
    };

    if (warnVerdict) {
      /* Park the save behind the confirm dialog. setNlParsing stays
         true so Log stays disabled while the user decides;
         performNLSave will reset it on resolve. */
      setNlPendingSave(() => performNLSave);
      setNlWarnTitle(warnVerdict.title);
      setNlWarnDescription(warnVerdict.description);
      return;
    }

    await performNLSave();
  };

  // Edit-servings state. The sheet itself (EditServingsSheet) owns
  // the stepper's target value — Food.tsx just tracks which group is
  // open and persists the change when the user taps Save.
  const [editingGroup, setEditingGroup] = useState<{
    id: string;
    foodName: string;
    meals: Meal[];
  } | null>(null);

  /* A row's entries on their way to another day (the edit sheet's Copy to
     another day). */
  const [copyMeal, setCopyMeal] = useState<{
    date: string;
    slot: MealKey;
  } | null>(null);
  const [copyingEntries, setCopyingEntries] = useState<Meal[] | null>(null);
  const handleCopyEntry = async (
    date: string,
    selections: readonly MealCopySelection[]
  ) => {
    if (!uid) return { created: [], error: new Error("Sign in again.") };
    const result = await copySelectedMeals(uid, date, selections);
    if (result.created.length > 0) {
      haptic("success");
      const name = selections[0]?.source.foodName ?? "Meal";
      const dayName =
        date === todayStr
          ? "today"
          : formatShortWeekdayDayMonth(parseLocalDate(date));
      notifyMealsLogged(
        uid,
        result.created.map((entry) => entry.id),
        `Copied ${name} to ${dayName}`,
        { path: "copy" }
      );
    }
    if (result.error !== null) {
      haptic("error");
      logger.error("[copy-entry] Failed:", result.error);
    }
    return result;
  };

  const applyServingsChange = async (changes: {
    targetCount: number;
    targetMeal: MealKey | null;
    targetName: string | null;
    targetMacros: {
      totalCalories?: number;
      totalProtein?: number;
      totalCarbs?: number;
      totalFat?: number;
    } | null;
    targetPortion: number | null;
    targetItems: MealItem[] | null;
  }) => {
    if (!uid || !editingGroup) return;
    const { meals: groupMeals, foodName } = editingGroup;
    const currentCount = groupMeals.length;
    const {
      targetCount,
      targetMeal,
      targetName,
      targetMacros,
      targetPortion,
      targetItems,
    } = changes;

    // F5a: slot + rename + macro changes ALL fan out to one editMeal
    // per doc in the group. Combine them into a SINGLE editMeal call
    // per doc when multiple fire so userEditCount doesn't double- /
    // triple-bump on the same logical write. macros land as per-doc
    // totals (per-serving values were already computed in the sheet
    // — passing them through to editMeal sets each doc's total to the
    // per-serving figure, which makes the group total = N × value).
    // A new portion (one entry only) rescales the entry's items and totals
    // from what it holds, and writes the multiplier into the items'
    // portions the way every scaled log does. Typed figures still win.
    // Edited items (an entry of several foods) replace the entry's items,
    // its totals become their sum, and a name made from the items follows
    // the ones that are left; a name typed in the sheet still wins.
    if (
      targetMeal ||
      targetName ||
      targetMacros ||
      targetPortion ||
      targetItems
    ) {
      try {
        await Promise.all(
          groupMeals.map((m) => {
            const itemName =
              !targetName && targetItems ? nameFromItems(m, targetItems) : null;
            return editMeal(m.id, {
              ...(targetPortion ? rescaleMealPortion(m, targetPortion) : {}),
              ...(targetItems ? mealFromItems(m, targetItems) : {}),
              ...(targetMeal ? { meal: targetMeal } : {}),
              ...(targetName ? { foodName: targetName } : {}),
              ...(itemName ? { foodName: itemName } : {}),
              ...(targetMacros ?? {}),
            });
          })
        );
      } catch (err) {
        haptic("error");
        logger.error("[Food] meal edit failed", err);
        toast.error("Couldn’t save your changes");
        // Keep the editor open and do not change servings or announce success
        // after any of the existing entries failed to update.
        return;
      }
    }
    if (targetCount === currentCount || targetCount < 1) {
      // Confirmation copy. Prefer the most specific signal — rename
      // is rarer + more deliberate than slot or macros, so when
      // multiple fire we lead with rename. Each axis lands its own
      // single-axis message. Count branch below has its own toast.
      if (targetName) {
        haptic("success");
        toast.success(`Renamed to ${targetName}`, {
          id: `food-rename-${editingGroup.id}`,
        });
      } else if (targetMeal) {
        haptic("success");
        toast.success(`Moved ${foodName} to ${MEAL_LABELS[targetMeal]}`, {
          id: `food-slot-${foodName}`,
        });
      } else if (targetMacros || targetPortion || targetItems) {
        haptic("success");
        toast.success(`Updated ${foodName}`, {
          id: `food-macros-${editingGroup.id}`,
        });
      }
      setEditingGroup(null);
      return;
    }
    haptic("light");
    const createdIds: string[] = [];
    try {
      if (targetCount > currentCount) {
        /* `source` is the PRE-EDIT snapshot: editingGroup.meals is captured
           when the sheet opens and never refreshed, so cloning it verbatim
           carried none of the rename / slot / macro change that the editMeal
           fan-out above had just applied to its siblings. A 200 → 300 kcal
           edit made alongside a 2 → 4 serving step produced 300, 300, 200,
           200; a rename produced new docs under the OLD name, which group as
           a separate row. duplicatedServingPayload applies the same changes
           to the duplicate. */
        const source = groupMeals[groupMeals.length - 1];
        const adds = targetCount - currentCount;
        const duplicate = duplicatedServingPayload(source, {
          targetMeal,
          targetName,
          targetMacros,
        });
        for (let i = 0; i < adds; i++) {
          const added = await createMealEntry(uid, {
            date: selectedDate,
            ...duplicate,
            confidence: "duplicate",
            createdAt: Timestamp.now(),
          });
          createdIds.push(added.id);
        }
        setEditingGroup(null);
        setOpenRowId(null);
        // No `food_log_saved` telemetry on this branch or its catch: adding
        // servings to a row already in the diary is a CORRECTION, not an
        // entry path. Counting it would inflate the log totals and blunt the
        // path comparison the event exists for. The omission is deliberate.
        notifyMealsLogged(
          uid,
          createdIds,
          `Added ${adds} ${adds === 1 ? "serving" : "servings"}`
        );
      } else {
        /* Decrement branch — actual data loss, so it is undoable
           exactly as a row delete is (`hideThenDelete`). Without
           this, stepping a count down was irreversible. */
        const removes = currentCount - targetCount;
        const toRemove = groupMeals.slice(-removes);
        const toastId = `food-edit-${foodName}`;
        const undo = hideThenDelete(
          toRemove.map((m) => m.id),
          foodName,
          toastId
        );
        setEditingGroup(null);
        setOpenRowId(null);

        toast.success(
          `Updated to ${targetCount} ${targetCount === 1 ? "serving" : "servings"}`,
          {
            id: toastId,
            action: { label: "Undo", onClick: undo },
            duration: MEAL_UNDO_WINDOW_MS,
          }
        );
      }
    } catch {
      if (createdIds.length > 0) {
        setEditingGroup(null);
        setOpenRowId(null);
        notifyMealsLogged(
          uid,
          createdIds,
          `Added ${createdIds.length} servings; the remaining servings could not be saved`
        );
      } else {
        toast.error("Couldn’t update. Try again.", { id: "food-edit-error" });
      }
    }
  };

  const repeatingGroupsRef = useRef<Set<string>>(new Set());
  const handleRepeatMealGroup = async (group: {
    id: string;
    foodName: string;
    meals: Meal[];
  }) => {
    if (!uid || group.meals.length === 0) return;
    if (repeatingGroupsRef.current.has(group.id)) return;
    repeatingGroupsRef.current.add(group.id);
    try {
      const source = group.meals[group.meals.length - 1];
      const duplicate = duplicatedServingPayload(source, {
        targetMeal: null,
        targetName: null,
        targetMacros: null,
      });
      const added = await createMealEntry(uid, {
        date: selectedDate,
        ...duplicate,
        confidence: "duplicate",
        createdAt: Timestamp.now(),
      });
      setOpenRowId(null);
      notifyMealsLogged(uid, [added.id], `Added another ${group.foodName}`);
    } catch {
      toast.error("Couldn’t add another serving. Try again.", {
        id: "food-repeat-error",
      });
    } finally {
      repeatingGroupsRef.current.delete(group.id);
    }
  };

  const handleDeleteMeal = (mealIds: string[], foodName: string) => {
    /* Accepts a list of meal IDs because each FoodRow visually represents
       a *grouped* set of identical meal entries (e.g. "Rice ×3"). The
       previous implementation only deleted the last entry in the group,
       leaving "Rice ×2" behind — an obvious correctness bug from the
       user's perspective. Looping over every ID in the group makes the
       row's visible state and the underlying data agree.

       Optimistic hide / undo window / Firestore delete logic is
       symmetric across all IDs — they go in and out of pending together
       so the toast's "Undo" action restores the entire group. */
    if (mealIds.length === 0) return;

    // B0: how long the entry survived. A correction made in seconds and a
    // change of mind made hours later look identical in a raw delete count
    // and want opposite fixes — the first is a mis-tap the entry path
    // should have prevented, the second is ordinary diary editing. Age is
    // taken from the OLDEST meal in the group, so a row built up over time
    // reports the life of the row rather than of its newest serving.
    const loggedTimes = mealIds
      .map((id) => meals.find((m) => m.id === id))
      .map((m) => (m ? mealLoggedAt(m.createdAt)?.getTime() : undefined))
      .filter((t): t is number => typeof t === "number");
    if (loggedTimes.length > 0) {
      trackFoodEvent("meal_deleted", {
        ageSeconds: Math.max(
          0,
          Math.round((Date.now() - Math.min(...loggedTimes)) / 1000)
        ),
      });
    }

    const toastId = `food-delete-${mealIds[0]}`;
    const undo = hideThenDelete(mealIds, foodName, toastId);
    setOpenRowId(null);

    // Pluralised when the group held multiple servings so the user knows
    // how many entries the action covered.
    const message =
      mealIds.length === 1
        ? `${foodName} deleted`
        : `${mealIds.length} servings of ${foodName} deleted`;

    toast(message, {
      id: toastId,
      action: { label: "Undo", onClick: undo },
      duration: MEAL_UNDO_WINDOW_MS,
    });
  };

  /* The diary's three handlers, each one function for the page's life, so a
     letter typed in the box does not draw the day's rows again. */
  const deleteDiaryRow = useLatestCallback(handleDeleteMeal);
  const repeatDiaryRow = useLatestCallback(
    (group: { id: string; foodName: string; meals: Meal[] }) =>
      void handleRepeatMealGroup(group)
  );
  const openDiarySession = useLatestCallback(
    (session: TrainingTimelineSession) =>
      void navigate(
        session.kind === "run" ? `/run/${session.id}` : `/workout/${session.id}`
      )
  );

  // Merged Quick Add source, for the meal being added to (Food11 call 7).
  //
  // Three layers, in priority order:
  //   1. Time-relevant favourites — foods the user has explicitly
  //      starred, filtered by time-of-day. Favourites are the
  //      strongest user signal (explicit), so they go first. The time
  //      of day is the chosen meal's (breakfast is morning, whenever
  //      it is logged); snacks, and no meal chosen, keep the clock's.
  //   2. History over the last 30 days, ranked for the chosen meal
  //      (`compareQuickAddTallies`): the foods logged at that meal
  //      first, most often first, then the rest by how often they
  //      are logged at all. Frequency rather than recency, so a
  //      one-off (takeaway pizza last night) does not rise above a
  //      habit like daily Greek yoghurt. Tie-broken by last-logged so
  //      ties favour the more recent of two equally-frequent items
  //      (handles "I switched from oats to yoghurt" gracefully).
  //   3. Seeded defaults — first-time users with no history still
  //      see suggestions.
  //
  // Dedupe is by normalized food name across all three sources.
  // Five show at first, to keep the list scannable; its More row opens
  // up to fifteen in the same order, so the first five never move.
  const quickMealCandidates = useMemo(() => {
    /* Build the live key→item map first. Cap is enforced AFTER
       cache application via orderQuickAddItems (was previously
       enforced during ranking, which combined with the cache
       would risk dropping cached keys before they got a chance
       to claim their stable slot). */
    const current = new Map<string, QuickAddItem>();

    const push = (entry: Omit<QuickAddItem, "key">) => {
      const key = entry.name.toLowerCase().trim();
      if (!key || current.has(key)) return;
      /* Legacy hygiene: filter generic / unidentifiable AI names
         (e.g. "Unidentifiable", "Unknown food") at render time so
         pre-F4 entries that may already exist in the user's
         frequency map don't surface as Quick Add chips. Filter
         lives here rather than in `orderQuickAddItems` so the
         cached order in `quickAddOrderCache` stays untouched —
         skipping at render preserves F2's stable-order contract.
         New AI saves are blocked at the FoodAnalyzer source so
         this filter is purely backstop for legacy data. */
      if (isGenericAiFoodName(entry.name)) return;
      current.set(key, { key, ...entry });
    };

    // 1. Time-relevant favourites (richest data — known portion size).
    //    Hour pinned at `timeRelevantHour` (declared above, keyed on
    //    selectedDate) — see that block's comment for why a fresh
    //    `new Date().getHours()` here would re-introduce the F2 escape
    //    hatch the F4 audit identified.
    for (const f of getTimeRelevant(favouritesHour, 10)) {
      // Optimistic hide for in-flight long-press removals — skip
      // chips whose favourite is pending delete so the row updates
      // immediately on user action without waiting for the snapshot.
      if (pendingRemovalIds.has(f.id)) continue;
      push({
        name: f.name,
        cal: f.calories,
        pro: f.protein,
        carb: f.carbs,
        fat: f.fat,
        ...(f.fiber != null ? { fiber: f.fiber } : {}),
        ...(f.sugar != null ? { sugar: f.sugar } : {}),
        ...(f.sodium != null ? { sodium: f.sodium } : {}),
        ...(f.micros && Object.keys(f.micros).length > 0
          ? { micros: f.micros }
          : {}),
        portionSize: f.servingSize || "1 serving",
        /* favouriteId enables the long-press → remove flow on
           chips that came from the user's pantry. Recents /
           defaults stay non-removable (no id to delete against
           — they re-derive from meal history each render). */
        favouriteId: f.id,
        ...(f.kind ? { kind: f.kind } : {}),
        ...(f.recipe ? { recipe: f.recipe } : {}),
      });
    }

    // 2. History over the last 30 days, ranked for the chosen meal.
    //    `meal.date` is a local `YYYY-MM-DD` string; lexical comparison
    //    against the (also-local) cutoff string is correct and avoids
    //    parsing every meal's date into a Date object.
    const cutoff = format(addDays(parseLocalDate(todayStr), -30), "yyyy-MM-dd");
    // Collect every log per food-name so FOOD-03 can pick the MODAL
    // portion (below) instead of whichever version was logged last.
    const byFood = new Map<
      string,
      {
        count: number;
        atMeal: number;
        lastLogged: string;
        logs: (typeof meals)[number][];
      }
    >();
    for (const meal of meals) {
      if (!meal.date || meal.date < cutoff) continue;
      const key = meal.foodName.toLowerCase().trim();
      // A nameless Quick add entry is a number, not a food to repeat.
      if (!key || isQuickAddName(key)) continue;
      const atMeal =
        targetMeal !== null && mealSlotFor(meal) === targetMeal ? 1 : 0;
      const existing = byFood.get(key);
      if (existing) {
        existing.count += 1;
        existing.atMeal += atMeal;
        existing.logs.push(meal);
        if (meal.date > existing.lastLogged) existing.lastLogged = meal.date;
      } else {
        byFood.set(key, {
          count: 1,
          atMeal,
          lastLogged: meal.date,
          logs: [meal],
        });
      }
    }
    // FOOD-03: the chip's macros come from the user's MOST FREQUENT
    // version of the food, not the most recent — so one atypical /
    // mis-scanned entry can't overwrite the stable default. Ranking
    // still uses total frequency (unchanged); only which *version*
    // represents the food changed.
    const freq = new Map<
      string,
      {
        count: number;
        atMeal: number;
        lastLogged: string;
        meal: (typeof meals)[number];
      }
    >();
    for (const [key, group] of byFood) {
      freq.set(key, {
        count: group.count,
        atMeal: group.atMeal,
        lastLogged: group.lastLogged,
        meal: pickRepresentativeMeal(group.logs, (m) => m.date),
      });
    }
    const ranked = Array.from(freq.values()).sort(compareQuickAddTallies);
    for (const entry of ranked) {
      /* Smart display label for multi-item meals.
         AI-detected meals from photo scans return verbose foodNames
         like "Plate with Fish, Fries, Salad, and Roasted Vegetables"
         that read poorly in a chip — even with truncation. The items
         array carries individual food names ("Fish", "Fries", "Salad",
         "Roasted Vegetables"), so we can build a tight summary:
         "Fish, Fries +2" when the meal has 3+ items.
         Two-item and single-item meals keep their foodName because
         a 2-item summary "Fish, Fries" isn't shorter than a clean
         foodName like "Bacon and Eggs". */
      const items = entry.meal.items ?? [];
      const smartName =
        items.length > 2 && items[0]?.name && items[1]?.name
          ? `${items[0].name}, ${items[1].name} +${items.length - 2}`
          : entry.meal.foodName;
      push({
        name: smartName,
        cal: entry.meal.totalCalories || 0,
        pro: entry.meal.totalProtein || 0,
        carb: entry.meal.totalCarbs || 0,
        fat: entry.meal.totalFat || 0,
        ...(entry.meal.totalFiber != null
          ? { fiber: entry.meal.totalFiber }
          : {}),
        ...(entry.meal.totalSugar != null
          ? { sugar: entry.meal.totalSugar }
          : {}),
        ...(entry.meal.totalSodium != null
          ? { sodium: entry.meal.totalSodium }
          : {}),
        ...(entry.meal.totalMicros &&
        Object.keys(entry.meal.totalMicros).length > 0
          ? { micros: entry.meal.totalMicros }
          : {}),
        portionSize:
          items.length === 1 ? items[0].portionSize || "1 serving" : "1 meal",
        /* FOOD-01: multi-item historical meals repeat as a BUNDLE — the
           original foodName + full items[] ride on the chip so a tap
           re-logs the real composition (and the real name) instead of
           flattening the meal into one "Fish, Fries +2" synthetic row.
           The smartName above stays presentation-only. Single-item
           meals keep the existing faithful one-item path. */
        bundle:
          items.length > 1
            ? {
                foodName: entry.meal.foodName,
                items: items.map((it) => ({
                  name: it.name || entry.meal.foodName,
                  portionSize: it.portionSize || "1 serving",
                  calories: safeNum(it.calories),
                  protein: safeNum(it.protein),
                  carbs: safeNum(it.carbs),
                  fat: safeNum(it.fat),
                  ...(it.fiber != null ? { fiber: it.fiber } : {}),
                  ...(it.sugar != null ? { sugar: it.sugar } : {}),
                  ...(it.sodium != null ? { sodium: it.sodium } : {}),
                  ...(it.micros && Object.keys(it.micros).length > 0
                    ? { micros: it.micros }
                    : {}),
                })),
              }
            : undefined,
      });
    }

    // 3. Seeded defaults so first-time users still see suggestions
    if (current.size === 0) {
      for (const d of DEFAULT_QUICK_MEALS) {
        push({ ...d, portionSize: "1 serving", example: true });
      }
    }

    return current;
    /* The day reaches this list through `timeRelevantHour` (inside
       `favouritesHour`), which is keyed on selectedDate: the body never
       reads the date itself, so listing it too only recomputed an
       identical list. */
  }, [
    meals,
    getTimeRelevant,
    favouritesHour,
    targetMeal,
    pendingRemovalIds,
    todayStr,
  ]);

  /* One stable order a day AND a meal. Choosing another meal is asking
     for another list, so it ranks afresh; a log, which only moves the
     counts under the list on screen, still reshuffles nothing. Each
     day's meals keep their own order, so going back to one restores
     it. */
  const quickOrderKey = `${selectedDate}|${targetMeal ?? ""}`;
  const cachedQuickOrder = quickAddOrderCache.get(quickOrderKey);
  if (!cachedQuickOrder) {
    setQuickAddOrderCache(
      new Map(quickAddOrderCache).set(
        quickOrderKey,
        Array.from(quickMealCandidates.keys())
      )
    );
  }
  /* The ranked list runs to fifteen. `orderQuickAddItems` fills in rank
     order and stops at its cap, so the first five of fifteen are exactly
     the five a cap of five gives. */
  const quickMealsRanked = useMemo(
    () =>
      orderQuickAddItems(
        cachedQuickOrder ?? [],
        quickMealCandidates,
        QUICK_ADD_MORE
      ),
    [cachedQuickOrder, quickMealCandidates]
  );
  const quickMeals = useMemo(
    () => quickMealsRanked.slice(0, QUICK_ADD_SHOWN),
    [quickMealsRanked]
  );

  const hasStrongQuickAddSuggestions = useMemo(() => {
    if (quickMeals.length === 0) return false;
    if (favourites.length > 0) return true;

    // Local 30-day cutoff. meal.date is a local YYYY-MM-DD (it mirrors
    // selectedDate, which derives from a local `format`), so the cutoff
    // must be local too — a UTC toISOString cutoff skews the window by a
    // day near midnight in non-UTC zones (CLAUDE.md: no local/UTC mix).
    const cutoff = format(addDays(parseLocalDate(todayStr), -30), "yyyy-MM-dd");

    return meals.some((meal) => {
      if (!meal.date || meal.date < cutoff) return false;
      return !isGenericAiFoodName(meal.foodName);
    });
  }, [favourites.length, meals, quickMeals.length, todayStr]);

  const [quickAdding, setQuickAdding] = useState<string | null>(null);
  /* The day the Log again list's More row was opened on. Another day
     opens on five again. */
  const [moreRecentsDate, setMoreRecentsDate] = useState<string | null>(null);
  const moreRecentsOpen = moreRecentsDate === selectedDate;
  // Synchronous latch closing the same-frame double-tap window that the
  // `quickAdding` state guard alone can't (iOS ghost-click → duplicate meal).
  const quickAddGuard = useInFlightGuard();

  const handleRemoveFavourite = async (favouriteId: string, name: string) => {
    /* Capture the doc BEFORE the optimistic hide so undo can
       restore an exact copy (useCount, lastUsed, timeOfDay,
       source). Reading from `favourites` not from props because
       the parent owns the canonical pantry state. */
    const captured = favourites.find((f) => f.id === favouriteId);
    if (!captured) return;

    setPendingRemovalIds((prev) => {
      const next = new Set(prev);
      next.add(favouriteId);
      return next;
    });
    trackFoodEvent("food_pantry_chip_removed", {
      useCount: captured.useCount,
    });

    const ok = await removeFavourite(favouriteId);
    if (!ok) {
      // Rollback the optimistic hide — chip reappears, error toast
      // explains the failure. The favourite doc is still present
      // server-side.
      setPendingRemovalIds((prev) => {
        const next = new Set(prev);
        next.delete(favouriteId);
        return next;
      });
      toast.error("Couldn’t remove. Try again.", { id: "pantry-remove-error" });
      return;
    }

    /* iOS Mail / Gmail destructive-with-undo pattern: single toast
       with an Undo action, 5s window. Replaces the earlier confirm-
       dialog-plus-toast double-confirmation flow — the optimistic
       hide is the "confirmation" and the toast is the recovery path. */
    toast(`Removed ${name}`, {
      id: `pantry-remove-${favouriteId}`,
      duration: 5000,
      action: {
        label: "Undo",
        onClick: async () => {
          const restored = await restoreFavourite(captured);
          if (restored) {
            // Clear the optimistic hide so the chip surfaces again
            // on the next snapshot.
            setPendingRemovalIds((prev) => {
              const next = new Set(prev);
              next.delete(favouriteId);
              return next;
            });
          } else {
            toast.error("Couldn’t undo. The item stays removed.", {
              id: "pantry-undo-error",
            });
          }
        },
      },
    });
  };

  const usualSlot = targetMeal ?? inferMostLikelyMealSlot(clockHour);
  const usual = useMemo(
    () => usualMeal(meals, usualSlot, selectedDate),
    [meals, usualSlot, selectedDate]
  );
  const usualHeadingId = useId();
  const usualPortion = usual && usualMealPortion(usual);
  /* What fits the rest of today (`finishMyDay.ts`): the person's own
     foods at portions that fit what the day has left. Today only, since
     a day that is over has nothing to finish, and never beside "Your
     usual": the place under the composer offers one thing at a time,
     and a usual meal still to log is the likelier next one. */
  const finishDay = useMemo(
    () => ({
      calories: dayBudget.calories,
      protein: dayBudget.protein,
      calorieTarget: dayBudget.calorieTarget,
      proteinTarget: dayBudget.proteinTarget,
    }),
    [
      dayBudget.calories,
      dayBudget.protein,
      dayBudget.calorieTarget,
      dayBudget.proteinTarget,
    ]
  );
  const finishFoods = useMemo(
    () =>
      isToday && !usual
        ? finishSuggestions(meals, selectedDate, finishDay, usualSlot)
        : [],
    [isToday, usual, meals, selectedDate, finishDay, usualSlot]
  );
  const finishLeft = finishFoods.length > 0 ? finishGap(finishDay) : null;
  const [finishOpen, setFinishOpen] = useState(false);
  const [portionMeal, setPortionMeal] = useState<QuickAddItem | null>(null);
  const handleQuickMealAdd = async (
    meal: QuickAddItem,
    slot = targetMeal
  ): Promise<boolean> => {
    if (meal.example) {
      setNlInput(meal.name);
      setSuggestionsActive(false);
      inputRef.current?.focus();
      return false;
    }
    if (!uid || quickAdding || !quickAddGuard.begin()) return false;
    /* Telemetry, emitted BEFORE the save so taps that fail mid-write
       count too. `fromPantry` splits "tapped a saved food" from "tapped
       a recent". Never the favourite's id: it is the food's name. */
    trackFoodEvent("food_pantry_chip_tapped", {
      fromPantry: meal.favouriteId !== undefined,
    });
    setQuickAdding(meal.name);
    try {
      // FOOD-01: bundle chips re-log the original foodName + items[]
      // (composition preserved); plain chips keep the single synthetic
      // item. Pure helper so the 1/2/3+-item shapes are unit-tested.
      const undo = await saveQuickMeal(uid, meal, selectedDate, slot);
      haptic("success");
      let undoing = false;
      toast.success(
        navigator.onLine
          ? `Logged ${meal.name}${slot ? ` to ${slot}` : ""}`
          : "Saved on this phone. Syncs when you’re back online",
        {
          duration: 5000,
          action: {
            label: "Undo",
            onClick: async () => {
              if (undoing) return;
              undoing = true;
              try {
                await undo();
                toast.success("Meal entry undone");
              } catch (err) {
                logger.error("[Food] meal undo failed", err);
                toast.error(appErrorMessage(err, "Couldn’t undo meal."));
                undoing = false;
              }
            },
          },
        }
      );
      return true;
    } catch (err) {
      toast.error(
        appErrorMessage(
          err,
          "Couldn’t save. Check your connection and retry this meal."
        ),
        { id: "food-save-error" }
      );
      return false;
    } finally {
      quickAddGuard.end();
      setQuickAdding(null);
    }
  };

  const favouriteToQuickAdd = (fav: FoodFavourite): QuickAddItem => ({
    key: fav.id,
    name: fav.name,
    portionSize: fav.servingSize || "1 serving",
    cal: fav.calories,
    pro: fav.protein,
    carb: fav.carbs,
    fat: fav.fat,
    ...(fav.fiber != null ? { fiber: fav.fiber } : {}),
    ...(fav.sugar != null ? { sugar: fav.sugar } : {}),
    ...(fav.sodium != null ? { sodium: fav.sodium } : {}),
    ...(fav.micros ? { micros: fav.micros } : {}),
    favouriteId: fav.id,
    ...(fav.kind ? { kind: fav.kind } : {}),
    ...(fav.recipe ? { recipe: fav.recipe } : {}),
  });

  const pantryToQuickAdd = (fav: PantrySuggestion): QuickAddItem => ({
    key: fav.id,
    name: fav.name,
    portionSize: fav.servingSize || "1 serving",
    cal: fav.calories,
    pro: fav.protein,
    carb: fav.carbs,
    fat: fav.fat,
    ...(fav.fiber != null ? { fiber: fav.fiber } : {}),
    ...(fav.sugar != null ? { sugar: fav.sugar } : {}),
    ...(fav.sodium != null ? { sodium: fav.sodium } : {}),
    ...(fav.micros ? { micros: fav.micros } : {}),
    favouriteId: fav.id,
    ...(fav.kind ? { kind: fav.kind } : {}),
    ...(fav.recipe ? { recipe: fav.recipe } : {}),
  });

  /** Opens QuickMealPortionSheet, enriching with the pantry's recipe pot
   *  when a usual or recent entry matches a saved recipe by id or name. */
  const openPortionFor = (item: QuickAddItem) => {
    if (item.recipe) {
      setPortionMeal(item);
      return;
    }
    const needle = item.name.toLowerCase().trim();
    const match = visibleFavourites.find(
      (f) =>
        f.recipe &&
        (f.id === item.favouriteId || f.name.toLowerCase().trim() === needle)
    );
    setPortionMeal(
      match
        ? {
            ...item,
            favouriteId: item.favouriteId ?? match.id,
            kind: match.kind ?? "recipe",
            recipe: match.recipe,
          }
        : item
    );
  };

  /* Typeahead pantry pick. Same persisted shape as a chip tap
     (full macros + servingSize known, no portion drawer needed),
     but routed through its own analytic so dashboards can split
     "Quick Add chip" vs "typed and picked from pantry" funnels.
     Clears the NL input + dismisses the dropdown so the user sees
     the meal land in the diary rather than the dropdown lingering. */
  const handlePantrySelect = async (
    fav: (typeof pantrySuggestions)[number]
  ) => {
    trackFoodEvent("food_pantry_typeahead_selected", {
      useCount: fav.useCount,
    });
    const saved = await handleQuickMealAdd(pantryToQuickAdd(fav));
    if (saved) {
      void touchFavourite?.(fav.id);
      setNlInput("");
      setSuggestionsActive(false);
    }
  };

  const handleLogMyFood = async (food: FoodFavourite): Promise<boolean> => {
    const saved = await handleQuickMealAdd(
      favouriteToQuickAdd(food),
      targetMeal
    );
    if (saved) {
      void touchFavourite?.(food.id);
    }
    return saved;
  };

  const handleCreateCustomFood = async (
    input: CustomFoodInput,
    andLog: boolean
  ): Promise<"saved" | "taken" | "failed"> => {
    if (!saveCustomFood) return "failed";
    const result = await saveCustomFood(input);
    if (result !== "saved") return result;
    if (andLog) {
      await handleQuickMealAdd(
        {
          key: input.name.toLowerCase().trim(),
          name: input.name,
          cal: input.calories,
          pro: input.protein,
          carb: input.carbs,
          fat: input.fat,
          ...(input.fiber != null ? { fiber: input.fiber } : {}),
          portionSize: input.servingSize || "1 serving",
          kind: "custom",
        },
        targetMeal
      );
    } else {
      toast.success(`Saved ${input.name}`, { id: "food-custom-saved" });
    }
    return "saved";
  };

  const handleUpdateCustomFood = async (
    food: FoodFavourite,
    input: CustomFoodInput
  ): Promise<"saved" | "taken" | "failed"> => {
    if (!updateFavourite) return "failed";
    const result = await updateFavourite(food, {
      name: input.name,
      servingSize: input.servingSize,
      calories: input.calories,
      protein: input.protein,
      carbs: input.carbs,
      fat: input.fat,
      fiber: input.fiber ?? null,
    });
    if (result === "saved") {
      toast.success(`Saved ${input.name}`, { id: `food-saved-${food.id}` });
    }
    return result;
  };

  const handleCreateRecipe = async (
    input: RecipeInput,
    andLog: boolean
  ): Promise<"saved" | "taken" | "failed"> => {
    if (!saveRecipe) return "failed";
    const result = await saveRecipe(input);
    if (result !== "saved") return result;
    if (andLog) {
      await handleQuickMealAdd(
        {
          key: input.name.toLowerCase().trim(),
          name: input.name,
          cal: input.perServing.calories,
          pro: input.perServing.protein,
          carb: input.perServing.carbs,
          fat: input.perServing.fat,
          ...(input.perServing.fiber != null
            ? { fiber: input.perServing.fiber }
            : {}),
          portionSize: "1 serving",
          kind: "recipe",
          recipe: input.recipe,
        },
        targetMeal
      );
    } else {
      toast.success(`Saved ${input.name}`, { id: "food-recipe-saved" });
    }
    return "saved";
  };

  const handleUpdateRecipe = async (
    food: FoodFavourite,
    input: RecipeInput
  ): Promise<"saved" | "taken" | "failed"> => {
    if (!updateFavourite) return "failed";
    const result = await updateFavourite(food, {
      name: input.name,
      servingSize: "1 serving",
      calories: input.perServing.calories,
      protein: input.perServing.protein,
      carbs: input.perServing.carbs,
      fat: input.perServing.fat,
      fiber: input.perServing.fiber ?? null,
      recipe: input.recipe,
    });
    if (result === "saved") {
      toast.success(`Saved ${input.name}`, { id: `food-saved-${food.id}` });
    }
    return result;
  };

  /* wave2 D: empty-focus Quick Add payload. Non-null only while the
     input is FOCUSED and EMPTY — the dropdown then renders the same
     `quickMeals` the retired chip strip consumed, as instant-add rows
     (tap routes through the unchanged handleQuickMealAdd, long-press
     remove through the unchanged handleRemoveFavourite). Cold-start
     accounts whose items are only seeded defaults (no favourites, no
     recent real history) get the section framed as examples — the
     same distinction the old above/below-composer placement encoded.
     `showQuickAdd` is kept as its own boolean for the dropdown's
     visibility: the section carries `handleQuickMealAdd`, which reads
     `inputRef`, and comparing the section during render reads as a ref
     access to the React Compiler. */
  const showQuickAdd = inputFocused && !nlInput.trim() && quickMeals.length > 0;
  /* More opens the rest of the ranked list. Examples are never more than
     the six seeded meals, so a new account is not offered More. */
  const canShowMoreRecents =
    hasStrongQuickAddSuggestions &&
    !moreRecentsOpen &&
    quickMealsRanked.length > quickMeals.length;
  const quickAddSection: QuickAddSection | null = showQuickAdd
    ? {
        items:
          moreRecentsOpen && hasStrongQuickAddSuggestions
            ? quickMealsRanked
            : quickMeals,
        onShowMore: canShowMoreRecents
          ? () => setMoreRecentsDate(selectedDate)
          : undefined,
        asExamples: !hasStrongQuickAddSuggestions,
        adding: quickAdding,
        onAdd: handleQuickMealAdd,
        onEditPortion: openPortionFor,
        onRemove: handleRemoveFavourite,
      }
    : null;

  // Retry the subscription as well as acknowledging the gesture. A terminated
  // listener otherwise leaves a failed diary read stuck until a full reload.
  const {
    isRefreshing: pullRefreshing,
    pull,
    readyAt: pullReadyAt,
    bindProps: pullBindProps,
  } = usePullToRefresh({
    onRefresh: refreshMeals,
    minDisplayMs: 600,
    excludeSelector: "[data-food-row]",
  });

  const dateBar = (
    <FoodDateBar
      selectedDate={selectedDate}
      isToday={isToday}
      onPrev={() => changeDate(-1)}
      onNext={() => changeDate(1)}
      onPick={(next) => {
        if (next < minDateStr || next > todayStr) return;
        setSelectedDate(next);
        trackFoodEvent("food_date_navigated", { direction: "pick" });
      }}
      canGoBack={canGoBack}
      canGoForward={canGoForward}
      minDate={minDateStr}
      maxDate={todayStr}
    />
  );
  const readError = mealsError ? (
    <Card
      tone="flat"
      role="alert"
      className="flex items-center justify-between gap-3"
    >
      <p className="text-sm">Couldn’t load your food diary.</p>
      <Button
        variant="secondary"
        className="min-h-[44px]"
        disabled={mealsLoading}
        onClick={() => {
          void refreshMeals();
        }}
      >
        {mealsLoading ? "Retrying…" : "Retry"}
      </Button>
    </Card>
  ) : null;
  // Keep date navigation available during a cold read or failure. A failed
  // read is never painted as a successful day with zero calories.
  if (meals.length === 0 && (mealsLoading || mealsError)) {
    // The cold-read and failed-read states are the same page: same shell,
    // same title, same offline slot, same rhythm. A bare stack here made
    // the title pop in when the meals arrived and sat on an 18px half
    // step the spacing scale does not have.
    return (
      <PageShell
        {...pullBindProps}
        title="Food"
        titleHidden
        lead={dateBar}
        actions={<FoodTargetsLink />}
        banner={<FoodOfflineBanner />}
      >
        {mealsError ? readError : <FoodSkeleton header={false} />}
      </PageShell>
    );
  }

  return (
    <PageShell
      {...pullBindProps}
      title="Food"
      /* No large title (Food11 call 1; DESIGN_GUIDE §14m rule 2): the
         wheel names the screen, so the title is for screen readers and
         the date switcher takes its place. One header row: the day, and
         the targets gear at its other end. */
      titleHidden
      lead={dateBar}
      actions={<FoodTargetsLink />}
      banner={<FoodOfflineBanner />}
    >
      <PullToRefreshIndicator
        pull={pull}
        readyAt={pullReadyAt}
        refreshing={pullRefreshing}
      />
      {readError}

      {/* The wheel, then the week it belongs to, then the macros (Food11
          call 4), 16px apart: at 8 the week's bars ran into the macros'
          names. The week strip sat above the
          calorie card until then, a section of its own. The wheel and the
          macros are remounted per day, each under a key of its own: as
          siblings with the day alone as their key, React lost the old
          wheel on a day change and its node stayed on the page, a wheel
          more for each day visited (Food.dayHero.test.tsx). */}
      <m.div variants={pageItemVariant}>
        <m.div
          data-testid="food-hero-swipe-zone"
          data-no-page-swipe
          className="food-day-card space-y-4 touch-pan-y"
          style={{ x: daySwipe.offsetX }}
          {...daySwipe.bindProps}
        >
          <FoodHeroCard
            key={`wheel-${selectedDate}`}
            drawIn={heroDrawIn && !heroArriving}
            holdWheel={logFlight.holdWheel}
            selectedDate={selectedDate}
            isToday={isToday}
            dailyTargets={dailyTargets}
            dailyTotals={dailyTotals}
            onTapDrillDown={openHeroSheet}
          />
          {/* Isolated as Home's strip is: a bad day's data costs the strip,
              not the diary under it. Not inside the hero: that is remounted
              on every day change, which would drop the focus from the day
              just tapped. */}
          <SectionErrorBoundary sectionName="food-week-strip">
            <FoodWeekStrip days={weekDays} onSelect={setSelectedDate} />
          </SectionErrorBoundary>
          {/* No macros on a day before the account began with nothing
              logged on it (Food10 (3)), as the hero draws no wheel for it. */}
          {!(
            beforeStart(selectedDate, accountStartKey) &&
            dailyTotals.calories === 0
          ) && (
            <FoodMacroRow
              key={`macros-${selectedDate}`}
              drawIn={heroDrawIn && !heroArriving}
              dailyTargets={dailyTargets}
              dailyTotals={dailyTotals}
            />
          )}
        </m.div>
      </m.div>
      <FoodLogFlight
        flight={foodFlight}
        onArrive={logFlight.arrive}
        onDone={logFlight.finish}
      />
      {/* Mounted from the first open on, so it closes with its animation
          and its queued Pro sheet opens after it has gone. */}
      {heroSheetUsed && (
        <Suspense fallback={null}>
          <HeroDrillDownSheet
            open={heroSheetOpen}
            onOpenChange={setHeroSheetOpen}
            selectedDate={selectedDate}
            isToday={isToday}
            dailyTotals={{
              calories: dailyTotals.calories,
              protein: dailyTotals.protein,
              carbs: dailyTotals.carbs,
              fat: dailyTotals.fat,
              fiber: dailyTotals.fiber,
              sugar: dailyTotals.sugar,
              sodium: dailyTotals.sodium,
            }}
            meals={visibleTodaysMeals}
            dailyTargets={dailyTargets}
            weekDays={weekDays}
            incompleteDates={Array.from(incompleteFoodDays)}
            onOpenWeek={() => {
              setHeroSheetOpen(false);
              navigate("/history?view=food&range=1W");
            }}
            partialDay={
              visibleTodaysMeals.length > 0 &&
              uid &&
              !accountProfile?.customCalorieTarget
                ? {
                    marked: dayMarkedIncomplete,
                    onToggle: () => {
                      haptic("light");
                      const nextIncomplete = !dayMarkedIncomplete;
                      void setFoodDayIncomplete(
                        uid,
                        selectedDate,
                        nextIncomplete,
                        todayStr
                      ).then(
                        () => {
                          toast.success(
                            nextIncomplete
                              ? "Day marked partial and left out of calorie learning"
                              : "Day counted in calorie learning again"
                          );
                        },
                        () => {
                          toast.error("Couldn’t save day status. Try again.");
                        }
                      );
                    },
                  }
                : undefined
            }
          />
        </Suspense>
      )}

      {/* FOOD-02: the refuel handoff. Renders ONLY when arriving via a
          finish screen's "Log recovery food" link (`recoveryFoodPath`: the
          run's, and the lift's since App1 Q30), today, and until
          dismissed — a transient contextual chip, not a new structural
          section (Food6 IA untouched). Frames the existing composer with
          one calm data-derived line in the session's colour; no separate
          flow, no prescription, finalTarget unchanged. */}
      {refuelSport && isToday && (
        <m.div variants={pageItemVariant}>
          <div
            className={`flex items-center gap-3 rounded-xl px-4 py-3 ${
              refuelSport === "run" ? "bg-running/10" : "bg-lifting/10"
            }`}
          >
            <p className="flex-1 text-sm text-foreground">
              {refuelSport === "run"
                ? "Nice run. Refuel with carbs and protein."
                : "Nice workout. Refuel with protein and carbs."}
              {(() => {
                const proteinLeft = Math.max(
                  0,
                  Math.round(dailyTargets.protein - dailyTotals.protein)
                );
                const carbsLeft = Math.max(
                  0,
                  Math.round(dailyTargets.carbs - dailyTotals.carbs)
                );
                if (proteinLeft === 0 && carbsLeft === 0) return null;
                return (
                  <span className="text-muted-foreground">
                    {" "}
                    You have{" "}
                    <span className="font-mono tabular-nums font-semibold text-foreground">
                      {proteinLeft}g
                    </span>{" "}
                    protein and{" "}
                    <span className="font-mono tabular-nums font-semibold text-foreground">
                      {carbsLeft}g
                    </span>{" "}
                    carbs left today.
                  </span>
                );
              })()}
            </p>
            <IconButton
              aria-label="Dismiss refuel reminder"
              icon={<X className="w-4 h-4" aria-hidden="true" />}
              onClick={() =>
                setSearchParams(
                  (params) => {
                    const updated = new URLSearchParams(params);
                    updated.delete("context");
                    return updated;
                  },
                  { replace: true }
                )
              }
            />
          </div>
        </m.div>
      )}

      {/* Logging group: the composer and slot, then the eligible usual.
          The composer leads so the page's main input, and its Scan button,
          are on screen when the page opens (owner call). With the usual row
          above it, the text box sat under the tab bar for a habitual user
          on a 390x844 phone and on an SE. The usual row follows as the
          one-tap repeat; `companion-food.capture.spec.ts` checks, at 375px
          wide, that the Scan button clears the tab bar and that the usual
          row's Log comes after it. */}
      <m.div variants={pageItemVariant}>
        <FoodComposerCard
          ref={suggestionsRef}
          nlInput={nlInput}
          setNlInput={setNlInput}
          nlParsing={nlParsing}
          inputFocused={inputFocused}
          setInputFocused={(v) => {
            if (v && !inputFocused) {
              trackFoodEvent("food_composer_focused");
              // Opens a logging attempt, to be paired with `food_log_saved`
              // so an abandoned attempt is visible as an unmatched start.
              // `slot` is the targeted slot when the user picked one, and
              // the slot the clock implies otherwise.
              trackFoodEvent("food_log_start", {
                slot: targetMeal ?? mealSlotFor(undefined),
              });
            }
            // The no-match prompt is for the moment after the scan.
            if (!v) setDescribeHint(false);
            setInputFocused(v);
          }}
          setSuggestionsActive={setSuggestionsActive}
          placeholderPrompt={
            describeHint
              ? "What is this product?"
              : /* Focused, the field asks for a search: an example left
                   standing there ("Eggs", where the rotation stopped)
                   read as a query over the unfiltered Log again list
                   (owner's recording, 29 November 2026). */
                inputFocused
                ? NL_EXAMPLE_PROMPTS[0]
                : NL_EXAMPLE_PROMPTS[placeholderIdx]
          }
          onParse={handleNLParse}
          inputRef={inputRef}
          showSuggestions={showSuggestions || showQuickAdd}
          suggestions={suggestions}
          suggestionsFill={suggestionsFill}
          offResults={offResults}
          pantryResults={pantrySuggestions}
          quickAdd={quickAddSection}
          offEmpty={offEmpty}
          offFailure={offFailure}
          onRetryOff={retryOffSearch}
          offSearchQuery={offSearchQuery}
          onSelectSuggestion={handleSuggestionSelect}
          onSelectOff={handleOFFSelect}
          onSelectPantry={handlePantrySelect}
          onEditPantryPortion={(fav) => {
            setSuggestionsActive(false);
            setInputFocused(false);
            setPortionMeal(pantryToQuickAdd(fav));
          }}
          onOpenMyFoods={() => {
            setSuggestionsActive(false);
            setInputFocused(false);
            setMyFoodsOpen(true);
          }}
          scanUsage={scanUsage}
          scanOverrides={scanOverrides}
          voice={{
            supported: voiceInput.supported,
            listening: voiceInput.listening,
            onToggle: () => voiceInput.toggle(nlInput),
          }}
          onManualOpen={() => setManualOpen(true)}
        />
        {/* The guide's hint on a first visit (FV1). */}
        <GuideHint
          id="food-composer"
          when
          body={foodComposerBody(isPro)}
          onClose={() => setComposerHintClosed(true)}
        />
      </m.div>
      {usual && (
        /* One row: what and how much on the left, Edit and Log on the
           right. It sits under the composer, where on a 390x844 phone it
           decides whether the one-tap Log clears the tab bar, so it takes
           the least height that keeps the name whole: the name gets its
           own line rather than sharing one with the figures, where it
           truncated first. Edit is the pencil the Quick Add rows already
           use for the same sheet. Both controls stay 44px.

           Log is the food orange, not brand purple (owner call): it
           is in Food's colour, as the camera and the send arrow in the
           composer's field are, and since Food11 it is the page's one
           filled control. Purple stays for Pro ("Try Pro free").
           CLAUDE.md's Button mapping records the exception;
           mealSlotPickerIdentity.test.tsx pins it.

           The group takes its name FROM the visible heading, so the two
           cannot disagree.

           At larger text the two controls drop under the words together,
           at the right, once the words would have less than 7em beside
           them: at double size on a 320px screen, "Your usual at
           breakfast" ran 74px past the card. */
        <Card
          size="compact"
          tone="flat"
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-labelledby={usualHeadingId}
        >
          <div className="min-w-0 grow basis-[7em]">
            <p
              id={usualHeadingId}
              className="text-micro leading-tight text-muted-foreground"
            >
              {usualMealHeading(usualSlot)}
            </p>
            <p className="text-base font-semibold leading-snug truncate">
              {usual.name}
            </p>
            <p className="text-xs leading-tight text-muted-foreground truncate">
              <span className="font-mono tabular-nums">
                {formatCalories(usual.cal)}
              </span>{" "}
              {CALORIE_UNIT}
              {usualPortion && ` · ${usualPortion}`}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <IconButton
              aria-label="Adjust portion or meal"
              disabled={quickAdding !== null}
              onClick={() => openPortionFor(usual)}
              icon={<Pencil className="size-4" />}
            />
            {/* Logs to the slot the heading names. With no slot selected
                the heading names the hour's slot, and a meal saved without
                one is filed by the diary's own hour rule, which differs. */}
            <Button
              variant="nutrition"
              disabled={quickAdding !== null}
              onClick={() => void handleQuickMealAdd(usual, usualSlot)}
            >
              Log
            </Button>
          </div>
        </Card>
      )}
      {/* What fits the rest of today, where "Your usual" stands when there
          is one (owner, 26 December 2026, DESIGN_DECISIONS §14bd). */}
      {finishLeft && (
        <FinishDayRow
          count={finishFoods.length}
          foods={finishFoods.map((s) => s.food.name)}
          onOpen={() => {
            trackFoodEvent("food_fits_opened", {
              itemCount: finishFoods.length,
            });
            setFinishOpen(true);
          }}
        />
      )}
      {finishOpen && finishLeft && (
        <Suspense fallback={null}>
          <FinishDaySheet
            gap={finishLeft}
            suggestions={finishFoods}
            onClose={() => setFinishOpen(false)}
            onLog={async (scaled) => {
              const ok = await handleQuickMealAdd(scaled, usualSlot);
              if (ok) trackFoodEvent("food_fits_logged");
              return ok;
            }}
          />
        </Suspense>
      )}
      {copyMeal && uid && (
        <Suspense fallback={null}>
          <CopyMealSheet
            key={uid}
            uid={uid}
            slot={copyMeal.slot}
            sourceDate={copyMeal.date}
            sources={getMealsForDate(copyMeal.date).filter(
              (m) =>
                !pendingDeleteIds.has(m.id) && mealSlotFor(m) === copyMeal.slot
            )}
            today={todayStr}
            minDate={minDateStr}
            budgetFor={(date, accepted) => ({
              eaten: sumMealTotals(
                getMealsForDate(date).filter(
                  (m) => !pendingDeleteIds.has(m.id) && !accepted.includes(m.id)
                )
              ).calories,
              target: dayTargets.get(date)?.calories,
            })}
            onClose={() => setCopyMeal(null)}
          />
        </Suspense>
      )}
      {copyingEntries && (
        <Suspense fallback={null}>
          <CopyEntrySheet
            sources={copyingEntries}
            todayKey={todayStr}
            minDate={minDateStr}
            onClose={() => setCopyingEntries(null)}
            onSave={handleCopyEntry}
          />
        </Suspense>
      )}

      {scanGrowFrom && (
        <ScanGrow
          from={scanGrowFrom}
          scannerShown={scannerShown}
          onDone={() => setScanGrowFrom(null)}
        />
      )}
      {scanOpen && (
        <Suspense
          fallback={
            <div className="py-12 text-center text-muted-foreground text-sm motion-safe:animate-pulse">
              Loading scanner…
            </div>
          }
        >
          <FoodAnalyzer
            key={scanSession}
            onCameraShown={() => setScannerShown(true)}
            date={selectedDate}
            meal={targetMeal}
            /* Pass the day's effective calorie target so AI scans
               whose aggregate exceeds 150% of it open the
               "review items" prompt before persisting. Already
               includes day-type fuel adjustments (lift/run
               bonus calories) via useEffectiveTargets, so the
               threshold scales with the user's planned day. */
            effectiveDailyTarget={dailyTargets.finalTarget}
            day={dayBudget}
            /* No AI on this plan: the scanner opens on Barcode,
               which is free, and its photo tabs carry the Pro offer. The
               offer closes the scanner before opening the Pro sheet, the
               same hand-off as onRequestManualLog below. */
            photoLock={
              scanOverrides.locked
                ? {
                    onUpgrade: () => {
                      setScanOpen(false);
                      setTimeout(handleUpgrade, 50);
                    },
                  }
                : null
            }
            noReadsLeft={
              scanUsage.limit > 0 &&
              !scanUsage.loading &&
              scanUsage.remaining === 0
            }
            aiConsent={aiConsent.gate}
            onSaved={() => {
              setScanOpen(false);
            }}
            onRequestManualLog={() => {
              // AI photo failure fallback. The camera modal stays
              // open after AI errors (single-tap retry intent), so
              // the toast's Log manually action needs to close the
              // scanner AND open the manual drawer so the user has
              // a clear next path without finding their way back to
              // Food.tsx's CTA themselves.
              setScanOpen(false);
              setTimeout(() => setManualOpen(true), 50);
            }}
            notFoundBarcode={scanForkCode}
            onDescribeProduct={() => {
              // F2d's primary choice: the composer, asking what the
              // product is, with nothing typed for the person.
              setScanOpen(false);
              setScanForkCode(null);
              setDescribeHint(true);
              setTimeout(() => {
                inputRef.current?.focus();
                setSuggestionsActive(true);
              }, 100);
            }}
            onTypeProductDetails={(code) => {
              setScanOpen(false);
              setScanForkCode(null);
              manualSavedRef.current = false;
              setManualBarcode(code);
              setTimeout(() => setManualOpen(true), 50);
            }}
            onRequestTypedInput={() => {
              // Camera denied fallback path — close the scanner and
              // focus the NL composer so the user can type the meal
              // instead. setTimeout to let the modal teardown finish
              // before requesting focus (otherwise iOS Safari rejects
              // the focus call).
              setScanOpen(false);
              setTimeout(() => {
                inputRef.current?.focus();
                setSuggestionsActive(true);
              }, 100);
            }}
          />
        </Suspense>
      )}

      {/* Diary feed — one chronological timeline, newest first (the
          2026-07 interview decision; reverses Food6d's four fixed slot
          sections). The slot is row metadata now: auto-derived by
          mealSlotFor, shown in each row's caption, and moved via the
          row's edit sheet. Targeting a slot for NEW logs stays on the
          composer pills. */}
      <m.div variants={pageItemVariant} className="space-y-4">
        {/* Keyed by day, as the hero above is: a new day is a new list,
            not the old day's rows folding away among the new ones, sliding
            in from the direction stepped on the date bar. */}
        <div
          key={selectedDate}
          className={cn(
            dateDir !== 0 &&
              "motion-safe:transition-[opacity,transform] motion-safe:duration-200 motion-safe:ease-out motion-safe:starting:opacity-0",
            dateDir > 0 && "motion-safe:starting:[transform:translateX(16px)]",
            dateDir < 0 && "motion-safe:starting:[transform:translateX(-16px)]"
          )}
        >
          <FoodTimeline
            meals={visibleTodaysMeals}
            sessions={dayTrainingSessions}
            distanceUnit={distanceUnit}
            onOpenSession={openDiarySession}
            openRowId={openRowId}
            setOpenRowId={setOpenRowId}
            onDelete={deleteDiaryRow}
            onEdit={setEditingGroup}
            onRepeat={repeatDiaryRow}
            isToday={isToday}
            heading={logHeading(selectedDate, todayStr)}
          />
        </div>

        {visibleTodaysMeals.length <= 1 &&
          !mealsLoading &&
          previousDayCopy &&
          uid && (
            <Button
              variant="secondary"
              fullWidth
              /* Room round its two lines, where it takes two. */
              className="py-2.5"
              loading={copyingPreviousDay}
              onClick={() => void handleCopyPreviousDay()}
            >
              <span className="text-balance">
                {isToday
                  ? "Copy yesterday’s meals"
                  : "Copy the day before’s meals"}{" "}
                <span className="font-mono tabular-nums text-muted-foreground">
                  ({previousDayCopy.mealCount}{" "}
                  {previousDayCopy.mealCount === 1 ? "meal" : "meals"} ·{" "}
                  {formatCalories(previousDayCopy.totalCalories)} {CALORIE_UNIT}
                  )
                </span>
              </span>
            </Button>
          )}

        {/* What asks something is under the log, so the day's meals start on
            the first screen and a question arriving late moves none of them
            (§14ay). */}
        {/* A plan that now holds more or less training than the target counts
            offers the target that fits it (G1), for every account. With
            nothing to ask, someone losing weight through a race build whose
            running leaves little is offered a slower cut (G2). Then a target
            under what the body uses at rest is said, with a slower pace
            (`LowTargetLine`), and last week's steps are set against the
            activity level the target assumes (whole-app grill Q31): an offer
            of the level they fall in. The steps' offer is the phone's only;
            never on the web. */}
        {isToday && (
          <PlanLevelOffer targets={dailyTargets}>
            <RaceCutOffer targets={dailyTargets}>
              <StepActivityOffer targets={dailyTargets} />
            </RaceCutOffer>
          </PlanLevelOffer>
        )}

        {/* Water for the day on screen, past days included (Mob2, call
            2). Isolated: a failed water read costs this row, not the
            diary above it. */}
        <SectionErrorBoundary sectionName="food-water">
          <Suspense fallback={null}>
            <FoodWaterRow date={selectedDate} />
          </Suspense>
        </SectionErrorBoundary>

        {uid && (
          <MyFoodsRow
            count={keptFoodCount}
            onOpen={() => {
              haptic("light");
              setMyFoodsOpen(true);
            }}
          />
        )}

        {isToday && <MetabolismCard targets={dailyTargets} />}
      </m.div>

      {/* The page's one Pro offer, under the diary (owner, 28 November
          2026: one Pro prompt a screen, below the main content): the
          personal target when it is ready, otherwise the photo logging
          line. Both sat higher, the card between the wheel and the week
          and the line under the composer. */}
      <m.div variants={pageItemVariant}>
        <FoodProOffer
          isToday={isToday}
          personalTarget={dailyTargets.personalTarget}
          currentTarget={dailyTargets.finalTarget}
          scan={scanUsage}
          photoLineWaits={proLineWaits}
        />
      </m.div>

      <Suspense fallback={null}>
        <ManualFoodLogger
          date={selectedDate}
          /* Pass the user's pre-selected meal slot through so a
             manual entry honours the same "Add to" meal selection
             selection as NL / quick-add. Null when no slot is
             selected — ManualFoodLogger omits the meal field in
             that case (no default slot, matches NL convention). */
          meal={targetMeal}
          open={manualOpen}
          barcode={manualBarcode}
          onSaved={() => {
            manualSavedRef.current = true;
          }}
          onClose={() => {
            setManualOpen(false);
            const code = manualBarcode;
            const saved = manualSavedRef.current;
            manualSavedRef.current = false;
            setManualBarcode(null);
            /* Back from a product's form without saving: the scanner
               reopens on the no-match choice for the same code. */
            if (code && !saved) {
              setScannerShown(false);
              setScanGrowFrom(null);
              setScanForkCode(code);
              setScanSession((n) => n + 1);
              setScanOpen(true);
            }
          }}
        />
      </Suspense>
      {offDrawerFood && (
        <Suspense fallback={null}>
          <ServingSizeDrawer
            food={offDrawerFood}
            open
            onClose={() => setOffDrawerFood(null)}
            onConfirm={handleOFFConfirm}
            day={dayBudget}
          />
        </Suspense>
      )}

      {/* Mount the sheet only while a group is being edited and key it
          on the group id. Each open gets a fresh component instance so
          the stepper's local target state can't be stomped by a parent
          re-render rebuilding the `source` prop with a new identity. */}
      {portionMeal && (
        <Suspense fallback={null}>
          <QuickMealPortionSheet
            key={portionMeal.key}
            meal={portionMeal}
            onClose={() => setPortionMeal(null)}
            slot={usualSlot}
            onLog={async (scaled, slot) => {
              const ok = await handleQuickMealAdd(scaled, slot);
              if (ok && scaled.favouriteId) {
                void touchFavourite?.(scaled.favouriteId);
              }
              return ok;
            }}
            day={dayBudget}
          />
        </Suspense>
      )}
      {myFoodsOpen && (
        <Suspense fallback={null}>
          <MyFoodsSheet
            open
            favourites={visibleFavourites}
            error={favouritesError}
            onRetry={retryFavourites}
            onClose={() => setMyFoodsOpen(false)}
            onLog={handleLogMyFood}
            onChoosePortion={(food) => {
              setMyFoodsOpen(false);
              setPortionMeal(favouriteToQuickAdd(food));
            }}
            onCreateCustomFood={() => {
              setMyFoodsOpen(false);
              setCustomFoodSheet({ mode: "create" });
            }}
            onCreateRecipe={() => {
              setMyFoodsOpen(false);
              setRecipeSheet({ mode: "create" });
            }}
            onEdit={(food) => {
              setMyFoodsOpen(false);
              if (food.recipe || food.kind === "recipe") {
                setRecipeSheet({ mode: "edit", food });
              } else {
                setCustomFoodSheet({ mode: "edit", food });
              }
            }}
            uid={uid}
            onOpenGroceryList={() => {
              setMyFoodsOpen(false);
              setGroceryOpen(true);
            }}
          />
        </Suspense>
      )}
      {groceryOpen && (
        <Suspense fallback={null}>
          <GroceryListSheet
            open
            uid={uid}
            onClose={() => setGroceryOpen(false)}
            favourites={visibleFavourites}
          />
        </Suspense>
      )}
      {customFoodSheet && (
        <Suspense fallback={null}>
          <CustomFoodSheet
            key={customFoodSheet.food?.id ?? "create-custom"}
            open
            initial={customFoodSheet.food ?? null}
            onClose={() => setCustomFoodSheet(null)}
            onSave={(input) =>
              customFoodSheet.mode === "edit" && customFoodSheet.food
                ? handleUpdateCustomFood(customFoodSheet.food, input)
                : handleCreateCustomFood(input, false)
            }
            onSaveAndLog={
              customFoodSheet.mode === "create"
                ? (input) => handleCreateCustomFood(input, true)
                : undefined
            }
            onDelete={
              customFoodSheet.mode === "edit" && customFoodSheet.food
                ? () => {
                    const target = customFoodSheet.food!;
                    setCustomFoodSheet(null);
                    void handleRemoveFavourite(target.id, target.name);
                  }
                : undefined
            }
          />
        </Suspense>
      )}
      {recipeSheet && (
        <Suspense fallback={null}>
          <RecipeBuilderSheet
            key={recipeSheet.food?.id ?? "create-recipe"}
            open
            initial={recipeSheet.food ?? null}
            favourites={visibleFavourites}
            onClose={() => setRecipeSheet(null)}
            onSave={(input) =>
              recipeSheet.mode === "edit" && recipeSheet.food
                ? handleUpdateRecipe(recipeSheet.food, input)
                : handleCreateRecipe(input, false)
            }
            onSaveAndLog={
              recipeSheet.mode === "create"
                ? (input) => handleCreateRecipe(input, true)
                : undefined
            }
            onDelete={
              recipeSheet.mode === "edit" && recipeSheet.food
                ? () => {
                    const target = recipeSheet.food!;
                    setRecipeSheet(null);
                    void handleRemoveFavourite(target.id, target.name);
                  }
                : undefined
            }
          />
        </Suspense>
      )}
      {editingGroup && (
        <Suspense fallback={null}>
          <EditServingsSheet
            key={editingGroup.id}
            source={{
              foodName: editingGroup.foodName,
              currentCount: editingGroup.meals.length,
              currentTotalCalories: editingGroup.meals.reduce(
                (s, m) => s + safeNum(m.totalCalories),
                0
              ),
              currentTotalProtein: editingGroup.meals.reduce(
                (s, m) => s + safeNum(m.totalProtein),
                0
              ),
              currentTotalCarbs: editingGroup.meals.reduce(
                (s, m) => s + safeNum(m.totalCarbs),
                0
              ),
              currentTotalFat: editingGroup.meals.reduce(
                (s, m) => s + safeNum(m.totalFat),
                0
              ),
              // F5a: if all docs in the group share one slot, that's
              // the current. Mixed-state groups (rare, e.g. user moved
              // one of two duplicates) get null so the picker renders
              // un-selected and any pick snaps the whole group to that
              // slot.
              currentMeal: (() => {
                const first = editingGroup.meals[0]?.meal ?? null;
                const allSame = editingGroup.meals.every(
                  (m) => (m.meal ?? null) === first
                );
                return allSame ? first : null;
              })(),
              /* A row of one entry is corrected by amount; a row of
                 repeats keeps the stepper that repeats or removes them. */
              currentPortion:
                editingGroup.meals.length === 1
                  ? entryPortion(editingGroup.meals[0])
                  : null,
              /* One entry of several foods is corrected food by food. */
              currentItems:
                editingGroup.meals.length === 1 &&
                (editingGroup.meals[0].items?.length ?? 0) > 1
                  ? editingGroup.meals[0].items
                  : null,
            }}
            onCancel={() => setEditingGroup(null)}
            onSave={applyServingsChange}
            onCopyMeal={() => {
              setCopyMeal({
                date: selectedDate,
                slot: mealSlotFor(editingGroup.meals[0]),
              });
              setEditingGroup(null);
            }}
            onCopy={() => {
              setCopyingEntries(editingGroup.meals);
              setEditingGroup(null);
            }}
            /* The day without this row, which the sheet adds back at the
               edited amount. */
            day={{
              ...dayBudget,
              calories:
                dayBudget.calories -
                editingGroup.meals.reduce(
                  (s, m) => s + safeNum(m.totalCalories),
                  0
                ),
              protein:
                dayBudget.protein -
                editingGroup.meals.reduce(
                  (s, m) => s + safeNum(m.totalProtein),
                  0
                ),
            }}
            onDelete={() => {
              // Reuse the same optimistic-hide + Undo-toast path the
              // swipe uses, then close the sheet. Capture ids before the
              // state clear since editingGroup is nulled synchronously.
              handleDeleteMeal(
                editingGroup.meals.map((m) => m.id),
                editingGroup.foodName
              );
              setEditingGroup(null);
            }}
          />
        </Suspense>
      )}
      {/* Suspicious-value override prompt for the NL parse path.
          AI-parsed and locally-parsed entries with a single item
          above the warn threshold (5000 cal / 300g protein etc)
          land here. Save anyway commits the entry as-is; Edit
          dismisses the dialog and resets parsing state so the
          user can adjust their input. */}
      <ConfirmDialog
        open={nlWarnTitle !== null}
        title={nlWarnTitle ?? ""}
        description={nlWarnDescription}
        confirmLabel="Save anyway"
        cancelLabel="Edit"
        onConfirm={async () => {
          const save = nlPendingSave;
          setNlWarnTitle(null);
          setNlPendingSave(null);
          if (save) await save();
        }}
        onCancel={() => {
          setNlWarnTitle(null);
          setNlPendingSave(null);
          setNlParsing(false);
        }}
      />
      {/* #978 — contextual inline paywall at the AI-scan gate. Opened by
          handleUpgrade (free users only); ProModal owns its own web Stripe
          checkout path. featureKey drives the AI-food hero + analytics. */}
      {showProModal && (
        <Suspense fallback={null}>
          <ProModal
            featureKey="ai_food_logging"
            onClose={() => setShowProModal(false)}
          />
        </Suspense>
      )}

      {/* The one AI question, for the composer and the scanner alike. It
          raises itself above the scanner when a photo asks. */}
      {aiConsent.sheet.open && (
        <Suspense fallback={null}>
          <AiConsentSheet {...aiConsent.sheet} />
        </Suspense>
      )}
    </PageShell>
  );
}

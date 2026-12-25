import { cn } from "@/lib/utils";
import {
  FIELD_EDGE,
  FIELD_FOCUS_RING,
  PRESS_ROUND,
} from "@/components/ui/buttonClasses";
import {
  DURATION_BASE,
  DURATION_SLOW,
  EASE_DRAWER,
  EASE_OUT,
  SPRING_SNAP,
} from "@/lib/motion";
import {
  useState,
  useMemo,
  useRef,
  useEffect,
  useCallback,
  useDeferredValue,
  memo,
  Suspense,
} from "react";
import { createPortal } from "react-dom";
import EmptyState from "@/components/ui/EmptyState";
import { useNavigate } from "react-router-dom";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { lazyRetry } from "@/lib/lazyRetry";
import { Spinner } from "@/components/ui/Spinner";
import { EXERCISE_CATEGORIES, getExercisesByCategory } from "@/lib/exercises";
import type { Exercise } from "@/lib/exercises";
import { Search, X, Plus, Check, ArrowLeftRight, Pencil } from "lucide-react";
import { m, AnimatePresence } from "framer-motion";
import { useMotionSafe } from "@/hooks/useMotionSafe";
import { useLatestCallback } from "@/hooks/useLatestCallback";
import { haptic } from "@/lib/haptic";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { useWorkouts } from "@/hooks/useWorkouts";
import { recentExercises } from "@/lib/recentExercises";
import { useUidForStorageKey } from "@/lib/auth";
import {
  isCustomExerciseId,
  useCustomExercises,
  type CustomExercise,
} from "@/lib/customExercises";
import SectionHeading from "@/components/ui/SectionHeading";
import { FilterChip } from "@/components/ui/FilterChip";
import { SelectPlate } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import { toast } from "@/lib/toast";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useBackDismiss } from "@/lib/backDismiss";

const ALL_CATEGORIES = ["All", ...EXERCISE_CATEGORIES] as const;
const EQUIPMENT_FILTERS = [
  { label: "Any kit", match: null },
  { label: "Barbell", match: "Barbell" },
  { label: "Dumbbells", match: "Dumbbells" },
  { label: "Machine", match: "Machine" },
  { label: "Cable", match: "Cable Machine" },
  { label: "Bodyweight", match: "Bodyweight" },
] as const;
type EquipmentFilterLabel = (typeof EQUIPMENT_FILTERS)[number]["label"];
const EQUIPMENT_LABELS = EQUIPMENT_FILTERS.map(({ label }) => label);
const ExerciseFormContent = lazyRetry(
  () => import("@/components/ExerciseFormContent")
);
const CreateExerciseSheet = lazyRetry(
  () => import("@/components/program/CreateExerciseSheet")
);

const CLEARED_TOAST_ID = "picker-selection-cleared";

function initialCategoryFor(exerciseId?: string): string {
  return (
    (exerciseId &&
      EXERCISE_CATEGORIES.find((category) =>
        getExercisesByCategory(category).some(
          (exercise) => exercise.id === exerciseId
        )
      )) ||
    "All"
  );
}

interface Props {
  open: boolean;
  /** Return false after reporting a failed add; the picker keeps the draft. */
  onSelect: (exercise: Exercise) => void | boolean | Promise<void | boolean>;
  onMultiSelect?: (
    exercises: Exercise[]
  ) => void | boolean | Promise<void | boolean>;
  onClose: () => void;
  headerTitle?: string;
  existingExerciseIds?: string[];
  onRemoveExercise?: (exerciseId: string) => void;
  /** One exercise, for a swap or a replace, named by its action ("Swap for
   *  today", "Replace"): a row's circle does the action at once, and so
   *  does the detail sheet's button. Without it the picker adds, as many
   *  as are ticked. */
  pickAction?: string;
  /** The exercise a Replace or a swap stands in for (Lift8 (4)): the picker
   *  opens on its muscle group, not all of them, and marks it "Current"
   *  rather than offering it as its own replacement. */
  currentExerciseId?: string;
  /** Whether user-defined custom exercises can be browsed or created here.
   *  Set false on programme day surfaces backed by catalog-only server commands. */
  allowCustom?: boolean;
}

export default function ExercisePicker({
  open,
  onSelect,
  onMultiSelect,
  onClose,
  headerTitle = "Select exercise",
  existingExerciseIds,
  onRemoveExercise,
  pickAction,
  currentExerciseId,
  allowCustom = true,
}: Props) {
  const [searchQuery, setSearchQuery] = useState("");
  const motionSafe = useMotionSafe();
  const [selectedCategory, setSelectedCategory] = useState<string>(() =>
    initialCategoryFor(currentExerciseId)
  );
  const [selectedEquipment, setSelectedEquipment] =
    useState<EquipmentFilterLabel>("Any kit");
  // The plan owns exercises already in the workout. Keep only additions in
  // local state so reopening this mounted picker for another day cannot show
  // the previous day's checkmarks.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [removingIds, setRemovingIds] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const savingRef = useRef(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [pendingProgressName, setPendingProgressName] = useState<string | null>(
    null
  );
  /* The row body opens the form guide; its trailing circle selects an
   * exercise. A new exercise's detail action commits it and any selections
   * already made in the list. */
  const [detail, setDetail] = useState<Exercise | null>(null);
  const storageUid = useUidForStorageKey();
  const {
    exercises: rawCustomExercises,
    create: createCustom,
    update: updateCustom,
    remove: removeCustom,
  } = useCustomExercises(storageUid);
  const customExercises = useMemo(
    () => (allowCustom ? rawCustomExercises : []),
    [allowCustom, rawCustomExercises]
  );
  const [creatorState, setCreatorState] = useState<{
    open: boolean;
    initialName?: string;
    editing?: CustomExercise | null;
  }>({ open: false });
  const navigate = useNavigate();
  const searchRef = useRef<HTMLInputElement>(null);
  /** "Selection cleared" is up, with its Undo. */
  const clearedToast = useRef(false);
  const progressPromptRef = useRef<HTMLParagraphElement>(null);
  const progressActionRef = useRef<HTMLButtonElement>(null);
  const hadProgressPrompt = useRef(false);
  const pickerRef = useFocusTrap<HTMLDivElement>(open);
  const wasOpen = useRef(false);

  const preExistingIds = useMemo(
    () => new Set(existingExerciseIds ?? []),
    [existingExerciseIds]
  );

  useEffect(() => {
    if (open && !wasOpen.current) {
      setSelectedIds(new Set());
      setShowDiscardConfirm(false);
      setPendingProgressName(null);
      setDetail(null);
      setCreatorState({ open: false });
      setSearchQuery("");
      setSelectedCategory(initialCategoryFor(currentExerciseId));
      setSelectedEquipment("Any kit");
    }
    wasOpen.current = open;
  }, [open, currentExerciseId]);

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true });
  }, [open]);

  /* Its Undo is for the picks of this opening, so it goes with the picker. */
  useEffect(() => {
    if (!open) return;
    return () => {
      if (clearedToast.current) toast.dismiss(CLEARED_TOAST_ID);
      clearedToast.current = false;
    };
  }, [open]);

  useEffect(() => {
    if (pendingProgressName) {
      progressPromptRef.current?.focus({ preventScroll: true });
    } else if (hadProgressPrompt.current && detail) {
      progressActionRef.current?.focus({ preventScroll: true });
    }
    hadProgressPrompt.current = pendingProgressName !== null;
  }, [pendingProgressName, detail]);

  const normalizedSearchQuery = searchQuery.trim().toLowerCase();

  const filteredExercises = useMemo(() => {
    const catalogueInCategory =
      selectedCategory === "All"
        ? EXERCISE_CATEGORIES.flatMap((cat) => getExercisesByCategory(cat))
        : getExercisesByCategory(selectedCategory);
    const customInCategory =
      selectedCategory === "All"
        ? customExercises
        : customExercises.filter((e) => e.category === selectedCategory);
    const inCategory: Exercise[] = [
      ...customInCategory,
      ...catalogueInCategory,
    ];
    const equipmentMatch =
      EQUIPMENT_FILTERS.find((item) => item.label === selectedEquipment)
        ?.match ?? null;
    const inEquipment = equipmentMatch
      ? inCategory.filter((e) => e.equipment === equipmentMatch)
      : inCategory;
    if (!normalizedSearchQuery) return inEquipment;
    return inEquipment.filter((e) =>
      e.name.toLowerCase().includes(normalizedSearchQuery)
    );
  }, [
    customExercises,
    normalizedSearchQuery,
    selectedCategory,
    selectedEquipment,
  ]);

  const allExercises = useMemo(() => {
    return [
      ...customExercises,
      ...EXERCISE_CATEGORIES.flatMap((cat) => getExercisesByCategory(cat)),
    ];
  }, [customExercises]);

  /* Recently used — the modern-picker feature (Hevy/Strong): the six
     most recent distinct exercises from logged workouts lead the list
     when browsing All. */
  const { workouts } = useWorkouts();
  const recent = useMemo(
    () => recentExercises(workouts, allExercises, 6),
    [workouts, allExercises]
  );

  /* What a replacement most often is: the same muscle, and a compound for a
     compound. The group's whole list, in catalogue order, asked the person
     to find it. */
  const current = pickAction
    ? allExercises.find((e) => e.id === currentExerciseId)
    : undefined;
  const browsing =
    !normalizedSearchQuery &&
    selectedEquipment === "Any kit" &&
    selectedCategory === initialCategoryFor(currentExerciseId);
  const closest = useMemo(() => {
    if (!current || !browsing) return [];
    /* The catalogue's own equal swaps, then a compound for a compound. */
    const score = (e: Exercise) =>
      (current.alternatives?.includes(e.id) ? 2 : 0) +
      (e.mechanic === current.mechanic ? 1 : 0);
    return allExercises
      .filter(
        (e) =>
          e.id !== current.id &&
          (e.muscleGroup === current.muscleGroup ||
            current.alternatives?.includes(e.id))
      )
      .sort((a, b) => score(b) - score(a))
      .slice(0, 4);
  }, [allExercises, browsing, current]);
  /* The exercise being replaced is named by the sheet and is not offered as
     its own replacement; a search still finds it, marked "Current". */
  const listed = useMemo(() => {
    if (!current || normalizedSearchQuery) return filteredExercises;
    const above = new Set(closest.map((e) => e.id));
    return filteredExercises.filter(
      (e) => e.id !== current.id && !above.has(e.id)
    );
  }, [closest, current, filteredExercises, normalizedSearchQuery]);

  const sections = useMemo<PickerSection[]>(
    () =>
      [
        {
          id: "recent",
          title: "Recent",
          rows:
            !normalizedSearchQuery &&
            selectedCategory === "All" &&
            selectedEquipment === "Any kit"
              ? recent.filter((e) => e.id !== current?.id)
              : [],
        },
        {
          id: "closest",
          title: `Closest to ${current?.name ?? ""}`,
          rows: closest,
        },
        {
          id: "all",
          title: normalizedSearchQuery
            ? listed.length === 1
              ? "1 result"
              : `${listed.length} results`
            : `${selectedCategory === "All" ? "All exercises" : selectedCategory} (${listed.length})`,
          rows: listed,
        },
      ].filter((section) => section.rows.length > 0),
    [
      closest,
      current,
      listed,
      normalizedSearchQuery,
      recent,
      selectedCategory,
      selectedEquipment,
    ]
  );

  const newlySelectedCount = useMemo(() => {
    return [...selectedIds].filter((id) => !preExistingIds.has(id)).length;
  }, [selectedIds, preExistingIds]);
  const batchCount =
    saving && selectedIds.size > 0 ? pendingCount : newlySelectedCount;

  const isSelected = (id: string) =>
    preExistingIds.has(id) || selectedIds.has(id);

  /* A swap or a replace picks one exercise, and the circle picks it: no
     bar to confirm it in. A swap can be undone from the exercise's menu
     ("Back to …"), and Finish asks before a swap reaches the plan, so a
     third check on the way in only cost a tap on every swap. */
  const commitPick = async (exercise: Exercise) => {
    if (exercise.id === currentExerciseId || savingRef.current) return;
    haptic("light");
    savingRef.current = true;
    setSaving(true);
    try {
      if ((await onSelect(exercise)) === false) return;
      setDetail(null);
      onClose();
    } catch {
      toast.error("Couldn’t change the exercise. Try again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const removeExistingExercise = async (id: string) => {
    if (!onRemoveExercise || removingIds.has(id)) return;
    setRemovingIds((previous) => new Set(previous).add(id));
    try {
      await onRemoveExercise(id);
    } catch {
      toast.error("Couldn’t remove the exercise. Try again.");
    } finally {
      setRemovingIds((previous) => {
        const next = new Set(previous);
        next.delete(id);
        return next;
      });
    }
  };

  const toggleSelection = (id: string) => {
    if (id === currentExerciseId) return;
    haptic("light");
    if (preExistingIds.has(id)) {
      // Keep the checkmark until the plan reports a successful removal.
      void removeExistingExercise(id);
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    }
  };

  /* The rows' two actions keep one identity, so a tick or a letter typed
     draws the rows it changes and not the whole library. */
  const pickRow = useLatestCallback(
    (exercise: Exercise) => void commitPick(exercise)
  );
  const toggleRow = useLatestCallback(toggleSelection);

  const handleAddSelected = async (includeId?: string) => {
    if (savingRef.current) return;
    const newlySelected = allExercises.filter(
      (e) =>
        (selectedIds.has(e.id) || e.id === includeId) &&
        !preExistingIds.has(e.id)
    );
    if (newlySelected.length === 0) {
      onClose();
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setPendingCount(newlySelected.length);
    setShowDiscardConfirm(false);
    try {
      if (onMultiSelect) {
        if ((await onMultiSelect(newlySelected)) === false) {
          return;
        }
      } else {
        for (const exercise of newlySelected) {
          if ((await onSelect(exercise)) === false) {
            return;
          }
        }
      }
      setSelectedIds(new Set());
      setDetail(null);
      onClose();
    } catch {
      toast.error("Couldn’t add the exercises. Try again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleClose = useCallback(() => {
    // An in-flight add belongs to this opening. Keep it visible until the
    // result arrives so an older completion cannot close a new picker session.
    if (savingRef.current) return;
    setPendingProgressName(null);
    if (newlySelectedCount >= 2) {
      setShowDiscardConfirm(true);
    } else {
      setSelectedIds(new Set());
      onClose();
    }
  }, [newlySelectedCount, onClose]);

  useBackDismiss(open && !detail && !creatorState.open, handleClose);

  // With the detail sheet or custom-exercise creator open, Escape belongs to
  // that sheet. While progress confirmation is shown, Escape cancels it and
  // keeps the sheet open. Capture before Vaul's own Escape handler.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (pendingProgressName) {
        e.preventDefault();
        e.stopPropagation();
        setPendingProgressName(null);
        return;
      }
      if (!detail && !creatorState.open) handleClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, pendingProgressName, detail, creatorState.open, handleClose]);

  const confirmDiscard = () => {
    if (savingRef.current) return;
    const progressName = pendingProgressName;
    setShowDiscardConfirm(false);
    setPendingProgressName(null);
    setSelectedIds(new Set());
    setDetail(null);
    onClose();
    if (progressName) {
      navigate(`/history/exercise/${encodeURIComponent(progressName)}`);
    }
  };

  const viewProgress = (name: string) => {
    if (newlySelectedCount > 0) {
      setPendingProgressName(name);
      return;
    }
    setDetail(null);
    onClose();
    navigate(`/history/exercise/${encodeURIComponent(name)}`);
  };

  /* Close asks before it drops two picks or more, so this gives them back:
     it is one tap, beside the list. */
  const clearSelection = () => {
    haptic("light");
    setShowDiscardConfirm(false);
    setSelectedIds(new Set());
    if (newlySelectedCount < 2) return;
    const cleared = selectedIds;
    clearedToast.current = true;
    toast("Selection cleared", {
      id: CLEARED_TOAST_ID,
      action: {
        label: "Undo",
        onClick: () => {
          if (savingRef.current) return;
          haptic("light");
          setSelectedIds((prev) => new Set([...cleared, ...prev]));
        },
      },
    });
  };

  const clearSearch = () => {
    setSearchQuery("");
    searchRef.current?.focus({ preventScroll: true });
  };

  /* Said when nothing matches. The kit stays on through a search, so it can
     be what hides an exercise the library has: it is named, and a copy of
     that exercise is not offered. */
  const inLibrary = allExercises.find(
    (e) => e.name.toLowerCase() === normalizedSearchQuery
  );
  const canCreate = allowCustom && !inLibrary;
  const kitHides =
    selectedEquipment !== "Any kit" &&
    inLibrary?.equipment !==
      EQUIPMENT_FILTERS.find((item) => item.label === selectedEquipment)?.match;
  const nothingFound = kitHides
    ? `The kit is set to ${selectedEquipment}. Try Any kit${canCreate ? ", or create it as a custom exercise" : ""}`
    : canCreate
      ? "Try a different search term or create it as a custom exercise"
      : selectedCategory !== "All"
        ? "Try a different search term or muscle group"
        : "Try a different search term";

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <m.div
            key="picker-backdrop"
            initial={motionSafe({ opacity: 0 })}
            animate={{ opacity: 1 }}
            exit={motionSafe({ opacity: 0 })}
            transition={{ duration: DURATION_BASE, ease: EASE_OUT }}
            className="pointer-events-auto fixed inset-0 z-[69]"
            style={{ backgroundColor: "rgba(0,0,0,0.4)" }}
            onClick={handleClose}
          />

          <m.div
            key="picker-modal"
            ref={pickerRef}
            role="dialog"
            aria-modal="true"
            aria-label={headerTitle}
            initial={motionSafe({ y: "100%" })}
            animate={{ y: 0 }}
            exit={motionSafe({ y: "100%" })}
            transition={{ duration: DURATION_SLOW, ease: EASE_DRAWER }}
            className="pointer-events-auto fixed inset-0 z-[70] flex flex-col bg-background pl-[var(--safe-left)] pr-[var(--safe-right)]"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 pt-[calc(0.75rem+var(--safe-top))] pb-2">
              <IconButton
                variant="secondary"
                aria-label="Close exercise picker"
                icon={<X className="size-5" />}
                onClick={handleClose}
              />
              <p className="text-body font-semibold text-foreground">
                {headerTitle}
              </p>
              {allowCustom ? (
                <IconButton
                  variant="secondary"
                  aria-label="Create custom exercise"
                  icon={<Plus className="size-5" />}
                  onClick={() => {
                    haptic("light");
                    setCreatorState({
                      open: true,
                      initialName: searchQuery.trim(),
                    });
                  }}
                />
              ) : (
                <span className="size-11" aria-hidden="true" />
              )}
            </div>

            {/* Discard confirmation */}
            <AnimatePresence>
              {showDiscardConfirm && (
                <m.div
                  initial={motionSafe({ height: 0, opacity: 0 })}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={motionSafe({ height: 0, opacity: 0 })}
                  transition={{ duration: DURATION_BASE, ease: EASE_OUT }}
                  className="overflow-hidden px-4 pb-3"
                >
                  {/* The question keeps 8em beside its two answers, or
                      the answers go under it. */}
                  <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-muted chip-edge">
                    <p className="min-w-[min(100%,8em)] flex-1 text-sm text-foreground">
                      Discard {newlySelectedCount} selections?
                    </p>
                    <div className="ml-auto flex items-center gap-2">
                      <Button
                        variant="ghost"
                        disabled={saving}
                        onClick={() => {
                          setShowDiscardConfirm(false);
                        }}
                      >
                        Keep browsing
                      </Button>
                      <Button
                        variant="destructive-tinted"
                        disabled={saving}
                        onClick={confirmDiscard}
                      >
                        Discard
                      </Button>
                    </div>
                  </div>
                </m.div>
              )}
            </AnimatePresence>

            {/* The search, and the kit beside it: as a row of chips the kit
                took a row from the list. The two part at large text. */}
            <div className="px-4 pb-2 flex flex-wrap items-center gap-2">
              <div className="relative min-w-[min(100%,9rem)] flex-1">
                <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  ref={searchRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    const nextQuery = e.target.value;
                    if (nextQuery.trim() && !normalizedSearchQuery) {
                      setSelectedCategory("All");
                    }
                    setSearchQuery(nextQuery);
                  }}
                  placeholder="Search exercises…"
                  aria-label="Search exercises"
                  className={cn(
                    "h-[44px] w-full text-ellipsis rounded-xl bg-card pl-9 text-base text-foreground placeholder:text-muted-foreground dark:border-transparent dark:bg-muted",
                    searchQuery ? "pr-11" : "pr-2",
                    FIELD_EDGE,
                    FIELD_FOCUS_RING
                  )}
                />
                {searchQuery && (
                  <IconButton
                    aria-label="Clear search"
                    icon={<X className="size-4" />}
                    onClick={clearSearch}
                    className="absolute inset-y-0 right-0 text-muted-foreground"
                  />
                )}
              </div>
              {/* It narrows a search too, so it stays up through one. */}
              <SelectPlate
                aria-label="Filter by equipment"
                value={selectedEquipment}
                options={EQUIPMENT_LABELS}
                onChange={setSelectedEquipment}
                filled={selectedEquipment !== "Any kit"}
              />
            </div>

            {/* Filter pills */}
            <div
              data-no-page-swipe
              className="flex shrink-0 overflow-x-auto gap-2 px-4 pb-2"
              style={{ scrollbarWidth: "none" }}
            >
              {ALL_CATEGORIES.map((cat) => (
                <FilterChip
                  key={cat}
                  picked={selectedCategory === cat}
                  ticked
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat}
                </FilterChip>
              ))}
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto min-h-0 px-4 pb-28 pt-2">
              <PickerSections
                sections={sections}
                isSelected={isSelected}
                isBusy={(id) =>
                  saving ||
                  removingIds.has(id) ||
                  (preExistingIds.has(id) && !onRemoveExercise)
                }
                currentExerciseId={currentExerciseId}
                pickAction={pickAction}
                onPick={pickRow}
                onToggle={toggleRow}
                onOpen={setDetail}
                canClear={newlySelectedCount > 0 && !saving}
                onClear={pickAction ? undefined : clearSelection}
              />
              {filteredExercises.length === 0 && (
                <div className="space-y-3">
                  <EmptyState
                    compact
                    drawIn={false}
                    icon={Search}
                    headline="No exercises found"
                    sub={nothingFound}
                  />
                  {canCreate && (
                    <Button
                      variant="secondary"
                      fullWidth
                      onClick={() => {
                        haptic("light");
                        setCreatorState({
                          open: true,
                          initialName: searchQuery.trim(),
                        });
                      }}
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      {searchQuery.trim()
                        ? `Create “${searchQuery.trim()}”`
                        : "Create custom exercise"}
                    </Button>
                  )}
                </div>
              )}
            </div>

            {/* Batch selection bar: adding only. A swap or a replace is
                done by its row's circle. */}
            <AnimatePresence>
              {!pickAction && batchCount > 0 && (
                <m.div
                  initial={{ y: "100%" }}
                  animate={{ y: 0 }}
                  exit={{ y: "100%" }}
                  transition={SPRING_SNAP}
                  className="px-4 pt-4 pb-[calc(1rem+var(--safe-bottom))] border-t border-border"
                >
                  <ul
                    data-no-page-swipe
                    aria-label="Picked exercises"
                    className="-mx-4 -mt-2 mb-3 flex gap-2.5 overflow-x-auto px-4 pt-2 [scrollbar-width:none]"
                  >
                    {allExercises
                      .filter(
                        (e) =>
                          selectedIds.has(e.id) && !preExistingIds.has(e.id)
                      )
                      .map((e) => (
                        <li key={e.id} className="relative shrink-0">
                          <button
                            type="button"
                            aria-label={`Remove ${e.name}`}
                            onClick={() =>
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                next.delete(e.id);
                                return next;
                              })
                            }
                            className={cn(
                              "block rounded-xl bg-lifting/15",
                              PRESS_ROUND
                            )}
                          >
                            <ExerciseThumb exerciseId={e.id} />
                            <span className="absolute -right-1.5 -top-1.5 flex size-[20px] items-center justify-center rounded-full bg-foreground text-background">
                              <X className="size-[12px]" strokeWidth={3} />
                            </span>
                          </button>
                        </li>
                      ))}
                  </ul>
                  <Button
                    variant="primary"
                    fullWidth
                    loading={saving}
                    onClick={() => void handleAddSelected()}
                  >
                    Add {batchCount} exercise
                    {batchCount !== 1 ? "s" : ""}
                  </Button>
                </m.div>
              )}
            </AnimatePresence>
          </m.div>

          {/* Exercise detail shares the Form content with the history page.
              Adding here commits this exercise and any list selections;
              "View full progress" exits the picker. */}
          <BottomSheet
            open={detail !== null}
            onOpenChange={(o) => {
              if (o || savingRef.current) return;
              if (pendingProgressName) {
                setPendingProgressName(null);
              } else {
                setDetail(null);
              }
            }}
            title={detail?.name ?? null}
            maxHeight="max-h-[95dvh]"
            // Above the picker (z-[69]/z-[70]): at the sheet's own z-50 it
            // opened behind it, invisible, with the page made inert.
            overlayClassName="z-[80]"
            className="z-[81]"
          >
            {detail && (
              <>
                {/* The form scrolls; the actions under it stay in reach. */}
                <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3">
                  <Suspense
                    fallback={
                      <div className="flex justify-center py-12">
                        <Spinner label="Loading exercise demo" />
                      </div>
                    }
                  >
                    <ExerciseFormContent
                      exerciseName={detail.name}
                      active
                      compactGuide
                    />
                  </Suspense>
                </div>
                <div className="border-t border-border/30 px-4 pt-3 pb-4">
                  {pendingProgressName ? (
                    <div className="rounded-xl bg-muted p-3 chip-edge">
                      <p
                        ref={progressPromptRef}
                        tabIndex={-1}
                        aria-live="polite"
                        className="text-small text-foreground"
                      >
                        Discard {newlySelectedCount} selection
                        {newlySelectedCount === 1 ? "" : "s"} and view{" "}
                        {pendingProgressName} progress?
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setPendingProgressName(null);
                          }}
                        >
                          Keep browsing
                        </Button>
                        <Button
                          variant="destructive-tinted"
                          onClick={confirmDiscard}
                        >
                          Discard and view
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <Button
                        variant={
                          !pickAction && preExistingIds.has(detail.id)
                            ? "secondary"
                            : "primary"
                        }
                        fullWidth
                        loading={saving}
                        disabled={
                          detail.id === currentExerciseId ||
                          saving ||
                          removingIds.has(detail.id) ||
                          (preExistingIds.has(detail.id) && !onRemoveExercise)
                        }
                        onClick={() => {
                          if (!pickAction) {
                            if (preExistingIds.has(detail.id)) {
                              toggleSelection(detail.id);
                            } else {
                              void handleAddSelected(detail.id);
                            }
                            return;
                          }
                          commitPick(detail);
                        }}
                      >
                        {detail.id === currentExerciseId
                          ? "Current exercise"
                          : pickAction
                            ? pickAction
                            : preExistingIds.has(detail.id)
                              ? "Remove from workout"
                              : newlySelectedCount +
                                    (selectedIds.has(detail.id) ? 0 : 1) >
                                  1
                                ? `Add ${newlySelectedCount + (selectedIds.has(detail.id) ? 0 : 1)} exercises to workout`
                                : "Add to workout"}
                      </Button>
                      {isCustomExerciseId(detail.id) && (
                        <Button
                          variant="ghost"
                          fullWidth
                          className="mt-2"
                          disabled={saving}
                          onClick={() => {
                            const match = customExercises.find(
                              (c) => c.id === detail.id
                            );
                            if (!match) return;
                            setDetail(null);
                            setCreatorState({ open: true, editing: match });
                          }}
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                          Edit custom exercise
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        fullWidth
                        className="mt-2"
                        disabled={saving}
                        ref={progressActionRef}
                        onClick={() => viewProgress(detail.name)}
                      >
                        View full progress
                      </Button>
                    </>
                  )}
                </div>
              </>
            )}
          </BottomSheet>

          {creatorState.open && (
            <Suspense fallback={null}>
              <CreateExerciseSheet
                key={
                  creatorState.editing?.id ?? creatorState.initialName ?? "new"
                }
                open
                onClose={() => setCreatorState({ open: false })}
                initial={creatorState.editing ?? null}
                initialName={creatorState.initialName}
                defaultCategory={
                  selectedCategory === "All" ? undefined : selectedCategory
                }
                onSave={(input) => {
                  if (creatorState.editing) {
                    return updateCustom(creatorState.editing.id, input);
                  }
                  const created = createCustom(input);
                  if (created) {
                    setSearchQuery("");
                    if (pickAction) {
                      commitPick(created);
                    } else {
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        next.add(created.id);
                        return next;
                      });
                    }
                  }
                  return created;
                }}
                onDelete={
                  creatorState.editing
                    ? (id) => {
                        removeCustom(id);
                        setSelectedIds((prev) => {
                          if (!prev.has(id)) return prev;
                          const next = new Set(prev);
                          next.delete(id);
                          return next;
                        });
                      }
                    : undefined
                }
              />
            </Suspense>
          )}
        </>
      )}
    </AnimatePresence>,
    document.body
  );
}

interface PickerSection {
  id: string;
  title: string;
  rows: Exercise[];
}

/** More rows than a phone shows at once. */
const FIRST_ROWS = 16;

/** The sections cut to what the sheet opens on. */
function firstRows(sections: PickerSection[]): PickerSection[] {
  let left = FIRST_ROWS;
  return sections.map((section) => {
    const rows = section.rows.slice(0, left);
    left -= rows.length;
    return { ...section, rows };
  });
}

/** The picker's list: one card of rows a section, as every list in the app
 *  is; each row was a card of its own. Recent leads when browsing All, and
 *  what stands closest leads a swap.
 *
 *  The library is over 150 rows. The sheet opens on the first of them and
 *  the rest follow once it is up, and a letter typed shows in the field
 *  before the rows it leaves are drawn. */
function PickerSections({
  sections,
  isSelected,
  isBusy,
  currentExerciseId,
  pickAction,
  onPick,
  onToggle,
  onOpen,
  canClear,
  onClear,
}: {
  sections: PickerSection[];
  isSelected: (id: string) => boolean;
  /** A row whose circle cannot be tapped now. */
  isBusy: (id: string) => boolean;
  currentExerciseId?: string;
  pickAction?: string;
  onPick: (exercise: Exercise) => void;
  onToggle: (id: string) => void;
  onOpen: (exercise: Exercise) => void;
  /** A tick has been made here. Its room beside the first heading is kept
   *  without one, so the first tick does not move the list. */
  canClear: boolean;
  /** Takes every tick made here off again; absent in a swap. */
  onClear?: () => void;
}) {
  const drawn = useDeferredValue(sections, firstRows(sections));
  const first = useRef<HTMLElement>(null);
  return drawn.map((section, i) => (
    <section
      key={section.id}
      ref={i === 0 ? first : undefined}
      tabIndex={i === 0 ? -1 : undefined}
      aria-label={i === 0 ? section.title : undefined}
      className="space-y-2"
    >
      <SectionHeading
        size="compact"
        action={
          i === 0 && onClear ? (
            /* Above the card of rows, which paints over the foot of its
               tap area otherwise and took the tap. */
            <button
              type="button"
              onClick={(e) => {
                /* The button goes with the last tick. A keyboard on it is
                   handed the list, not dropped to the top of the page. */
                if (e.currentTarget === document.activeElement)
                  first.current?.focus({ preventScroll: true });
                onClear();
              }}
              style={{ visibility: canClear ? undefined : "hidden" }}
              className="relative z-[1] rounded-md text-sm font-semibold text-muted-foreground before:absolute before:inset-x-0 before:-inset-y-[12px] before:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Clear selection
            </button>
          ) : undefined
        }
      >
        {section.title}
      </SectionHeading>
      <div className="@container overflow-hidden rounded-xl bg-card surface-flat">
        {section.rows.map((exercise) => (
          <ExerciseRow
            key={exercise.id}
            exercise={exercise}
            isSelected={isSelected(exercise.id)}
            isRemoving={isBusy(exercise.id)}
            isCurrent={exercise.id === currentExerciseId}
            pickAction={pickAction}
            onPick={onPick}
            onToggle={onToggle}
            onOpen={onOpen}
          />
        ))}
      </div>
    </section>
  ));
}

/** One picker row: the exercise's picture (`ExerciseThumb`, as on Train's
 *  list, so the drawing where there is one and the category's muscles
 *  where there is not), name and meta, and a circle that fills once
 *  it is picked. Tapping the picture or the name opens the exercise's form. With
 *  a `pickAction` the circle does that action rather than ticking. */
const ExerciseRow = memo(function ExerciseRow({
  exercise,
  isSelected,
  isRemoving = false,
  isCurrent = false,
  pickAction,
  onPick,
  onToggle,
  onOpen,
}: {
  exercise: Exercise;
  isSelected: boolean;
  isRemoving?: boolean;
  /** The exercise being replaced: shown, never offered. */
  isCurrent?: boolean;
  pickAction?: string;
  onPick: (exercise: Exercise) => void;
  onToggle: (id: string) => void;
  onOpen: (exercise: Exercise) => void;
}) {
  return (
    <div
      className={cn(
        "ds-cv-exercise-row row-divider flex min-h-[64px] w-full items-center gap-2 py-1.5 pl-3 pr-1.5 [--row-start:4.5rem]",
        isSelected && "bg-lifting/15"
      )}
    >
      {/* Body → detail sheet (owner request 2026-09-02: tap to SEE it). */}
      <button
        type="button"
        onClick={() => onOpen(exercise)}
        aria-label={`${exercise.name} details`}
        className="flex-1 min-w-0 flex items-center gap-3 text-left min-h-[44px] active:opacity-80"
      >
        {/* At the largest text sizes the name needs the picture's room: it
            was squeezed to nothing between the picture and the circle. */}
        <span className="shrink-0 @max-[11rem]:hidden">
          <ExerciseThumb exerciseId={exercise.id} />
        </span>
        <div className="flex-1 min-w-0">
          <p className="line-clamp-3 text-balance text-sm font-semibold text-foreground">
            {exercise.name}
          </p>
          <p className="line-clamp-2 text-xs text-muted-foreground">
            {exercise.muscleGroup} · {exercise.equipment}
          </p>
        </div>
      </button>
      {/* Trailing circle → select/unselect. Keeps the checkbox role the
          batch-add flow is built on; the 44px target is the button, the
          32px circle is its visual; both in px, so larger text is the name's. */}
      {isCurrent ? (
        <span className="w-16 shrink-0 text-center text-xs font-medium text-muted-foreground">
          Current
        </span>
      ) : pickAction ? (
        <button
          type="button"
          aria-label={`${pickAction}: ${exercise.name}`}
          onClick={() => onPick(exercise)}
          className={cn(
            "size-[44px] shrink-0 flex items-center justify-center rounded-full",
            PRESS_ROUND
          )}
        >
          <span className="flex size-[32px] items-center justify-center rounded-full bg-muted dark:border-[1.5px] dark:border-control-edge dark:bg-transparent">
            <ArrowLeftRight className="size-[16px] text-foreground" />
          </span>
        </button>
      ) : (
        <button
          type="button"
          role="checkbox"
          aria-checked={isSelected}
          aria-label={exercise.name}
          onClick={() => onToggle(exercise.id)}
          disabled={isRemoving}
          className={cn(
            "size-[44px] shrink-0 flex items-center justify-center rounded-full",
            PRESS_ROUND
          )}
        >
          {isSelected ? (
            <span className="flex size-[32px] items-center justify-center rounded-full bg-lifting-fill text-white">
              <Check className="size-[16px]" strokeWidth={3} />
            </span>
          ) : (
            <span className="flex size-[32px] items-center justify-center rounded-full bg-muted dark:border-[1.5px] dark:border-control-edge dark:bg-transparent">
              <Plus className="size-[16px] text-foreground" />
            </span>
          )}
        </button>
      )}
    </div>
  );
});

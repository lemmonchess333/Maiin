import { useMemo, useRef, useState } from "react";
import SectionHeading from "@/components/ui/SectionHeading";
import Card from "@/components/ui/Card";
import FigureField from "@/components/food/FigureField";
import { ShoeIcon } from "@/components/icons/TroposIcons";
import { Skeleton } from "@/components/LoadingSkeleton";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import { joinFacts } from "@/utils/formatters";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { useShoes, type MileageRecount, type Shoe } from "@/hooks/useShoes";
import { cn } from "@/lib/utils";
import { Plus, Star, Archive, RotateCw } from "lucide-react";
import { toast } from "@/lib/toast";
import { searchShoes, type ShoeModel } from "@/lib/shoeDatabase";
import { logger } from "@/lib/logger";
import { storedKmLabel } from "@/lib/runLabels";
import {
  distanceIn,
  distanceToMetres,
  distanceUnitLabel,
  SHOE_MAX_DEFAULT_KM,
  SHOE_MAX_MIN_KM,
} from "@/lib/distanceUnits";
import { readDecimal } from "@/lib/decimalText";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { haptic } from "@/lib/haptic";
import { SHOE_ROLES, SHOE_ROLE_SHORT, type ShoeRole } from "@/lib/shoeRotation";

function MileageBar({ shoe }: { shoe: Shoe }) {
  const unit = useDistanceUnit();
  const pct = Math.min((shoe.totalKm / shoe.maxKm) * 100, 100);
  // Domain-coded running wear bar: coral through normal life, escalating
  // only once the shoe nears (85%) or passes (100%) retirement.
  const wearClass =
    pct < 85 ? "bg-running" : pct < 100 ? "bg-warning" : "bg-destructive";

  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        <span className="text-xl font-semibold text-foreground">
          {storedKmLabel(shoe.totalKm, unit)}
        </span>{" "}
        of {storedKmLabel(shoe.maxKm, unit)}
        {pct >= 100 && " · due for replacement"}
      </p>
      <div className="h-1.5 rounded-full track-cut overflow-hidden">
        <div
          className={cn("h-full rounded-full transition-[width]", wearClass)}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

const runsWord = (n: number) =>
  `${n.toLocaleString()} run${n === 1 ? "" : "s"}`;

/** What the recalculation counted, and the runs it left out and why. */
function recountMessage({
  totalRuns,
  counted,
  olderWithoutShoe,
}: MileageRecount): string {
  if (totalRuns === 0) return "No runs yet, so nothing to recalculate.";
  const result =
    counted > 0
      ? `Recalculated mileage from ${runsWord(counted)}.`
      : "None of your runs were in these shoes.";
  if (olderWithoutShoe === 0) return result;
  return olderWithoutShoe === 1
    ? `${result} 1 older run had no shoe saved, so it wasn’t counted.`
    : `${result} ${olderWithoutShoe.toLocaleString()} older runs had no shoe saved, so they weren’t counted.`;
}

/** The shape of a pair, so the page does not jump when the pairs land. */
function LoadingShoes() {
  return (
    <div role="status" aria-label="Loading shoes" className="space-y-2">
      {[0, 1].map((i) => (
        <Card key={i} tone="flat" aria-hidden="true" className="space-y-3">
          <Skeleton className="h-4 w-2/5" />
          <Skeleton className="h-6 w-1/2" stagger={i} />
          <Skeleton className="h-1.5 w-full" stagger={i} />
        </Card>
      ))}
    </div>
  );
}

export default function ShoesManager() {
  const unit = useDistanceUnit();
  const {
    shoes,
    activeShoes,
    addShoe,
    retireShoe,
    unretireShoe,
    setDefault,
    setRole,
    reconcileMileageFromRuns,
    loading,
    error,
    retry,
  } = useShoes();
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState("");
  const [newBrand, setNewBrand] = useState("");
  /* Seeded in the reader's unit — a miles user should see 373, not 600,
     in a box labelled "mi". */
  const [newMax, setNewMax] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  /* The limit refused at Save, said under its field until it is changed. */
  const [maxRefused, setMaxRefused] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [adding, setAdding] = useState(false);
  const [pendingRetire, setPendingRetire] = useState<Shoe | null>(null);
  const addingRef = useRef(false);
  const defaultBusyRef = useRef(false);
  const retiringIdsRef = useRef<Set<string>>(new Set());

  // Only show suggestions when the user is actively typing into the name
  // field and hasn't yet picked an exact match (substring match against
  // the current query, not an identity check — once you've picked
  // "Pegasus 41" the exact string becomes your own query, so we close
  // the panel rather than keep offering the same row).
  const suggestions = useMemo<ShoeModel[]>(() => {
    if (!showSuggestions || !newName.trim()) return [];
    const matches = searchShoes(newName, 6);
    if (
      matches.length === 1 &&
      matches[0].name.toLowerCase() === newName.trim().toLowerCase()
    ) {
      return [];
    }
    return matches;
  }, [newName, showSuggestions]);

  const handleSelectSuggestion = (shoe: ShoeModel) => {
    setNewName(shoe.name);
    setNewBrand(shoe.brand);
    setNewMax(storedKmLabel(shoe.recommendedMaxKm, unit, false));
    setShowSuggestions(false);
  };

  const handleSetDefault = async (shoeId: string) => {
    if (defaultBusyRef.current) return;
    defaultBusyRef.current = true;
    haptic("light");
    try {
      await setDefault(shoeId);
    } catch (err) {
      logger.error("[ShoesManager] setDefault failed", err);
      toast.error("Couldn’t change your default shoe. Try again.");
    } finally {
      defaultBusyRef.current = false;
    }
  };

  const handleRole = async (shoeId: string, role: ShoeRole | null) => {
    haptic("light");
    try {
      await setRole(shoeId, role);
    } catch (err) {
      logger.error("[ShoesManager] setRole failed", err);
      toast.error("Couldn’t save. Try again.");
    }
  };

  // One-shot reconciler for users whose mileage may have drifted while the
  // auto-assign-default-shoe bug was live. Safe to re-run: it rebuilds
  // totals from `runs` rather than incrementing, so repeated taps converge
  // on the same number.
  const handleRecalculate = async () => {
    if (recalculating) return;
    setRecalculating(true);
    try {
      toast.success(recountMessage(await reconcileMileageFromRuns()));
    } catch (err) {
      logger.error("[ShoesManager] reconcileMileageFromRuns failed", err);
      toast.error("Couldn’t recalculate mileage. Try again.");
    } finally {
      setRecalculating(false);
    }
  };

  if (loading) return <LoadingShoes />;

  if (error)
    return (
      <ErrorState
        title="Couldn’t load your shoes"
        description="Check your connection and try again."
        retry={{ label: "Retry", onClick: retry }}
      />
    );

  const retired = shoes.filter((s) => s.retired);
  // Before the first pair the page is one thing: what this is for, and the
  // way to add them. Its heading and small Add come with something to head.
  const empty = activeShoes.length === 0 && !showAdd;

  const minReplaceDisplay = Math.round(
    distanceIn(SHOE_MAX_MIN_KM * 1000, unit)
  );

  const handleRetire = async (shoeId: string) => {
    if (retiringIdsRef.current.has(shoeId)) return;
    retiringIdsRef.current.add(shoeId);
    try {
      await retireShoe(shoeId);
    } catch (err) {
      logger.error("[ShoesManager] retireShoe failed", err);
      toast.error("Couldn’t retire the shoe. Try again.");
    } finally {
      retiringIdsRef.current.delete(shoeId);
    }
  };

  const handleUseAgain = async (shoe: Shoe) => {
    haptic("light");
    try {
      await unretireShoe(shoe.id);
    } catch (err) {
      logger.error("[ShoesManager] unretireShoe failed", err);
      toast.error("Couldn’t bring the shoe back. Try again.");
    }
  };

  const handleAdd = async () => {
    if (!newName.trim() || adding || addingRef.current) return;
    /* `maxKm` is stored in kilometres, so a value typed in miles has to
       convert on the way IN — the one place in this component where the
       conversion runs toward storage. Left empty, it is the default. The
       input's `min` does not stop typing, so the floor is held here against
       the displayed unit minimum (so 31 mi, shown as the floor, is accepted
       rather than rejected at 49.89 km). */
    const typed = newMax.trim();
    const typedNumber = readDecimal(typed);
    if (
      typed !== "" &&
      (typedNumber === null || typedNumber < minReplaceDisplay)
    ) {
      setMaxRefused(true);
      return;
    }
    const maxKm =
      typedNumber === null
        ? SHOE_MAX_DEFAULT_KM
        : Math.max(SHOE_MAX_MIN_KM, distanceToMetres(typedNumber, unit) / 1000);
    addingRef.current = true;
    setAdding(true);
    try {
      await addShoe(newName.trim(), newBrand.trim(), maxKm);
    } catch (err) {
      logger.error("[ShoesManager] addShoe failed", err);
      toast.error("Couldn’t add the shoe. Try again.");
      return;
    } finally {
      addingRef.current = false;
      setAdding(false);
    }
    setNewName("");
    setNewBrand("");
    setNewMax("");
    setShowAdd(false);
    setShowSuggestions(false);
  };

  return (
    <div className="space-y-3">
      {!empty && (
        <SectionHeading
          action={
            <Button
              variant="ghost"
              size="md"
              onClick={() => setShowAdd(!showAdd)}
              leftIcon={<Plus className="size-4" />}
            >
              Add
            </Button>
          }
        >
          My shoes
        </SectionHeading>
      )}

      {showAdd && (
        <Card tone="flat" className="space-y-3">
          {/* Name with typeahead — the panel sits above the brand field
              via absolute positioning so it never pushes layout. Brand
              and max-km auto-fill when the user picks a known model. */}
          <div className="relative space-y-1">
            <label
              htmlFor="shoe-name"
              className="block text-sm text-muted-foreground"
            >
              Shoe name
            </label>
            <input
              id="shoe-name"
              type="text"
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                setShowSuggestions(true);
              }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => {
                // 150ms delay so a mousedown on the suggestion row fires
                // first (otherwise the onBlur hides the panel before the
                // click handler can run).
                window.setTimeout(() => setShowSuggestions(false), 150);
              }}
              placeholder="e.g. Pegasus 41"
              className="ds-input"
            />
            {suggestions.length > 0 && (
              <div
                role="listbox"
                aria-label="Shoe suggestions"
                className="absolute left-0 right-0 top-full mt-1 z-10 rounded-xl bg-card border border-transparent dark:border-border elevated-shadow overflow-hidden"
              >
                {suggestions.map((s) => (
                  <button
                    key={`${s.brand}-${s.name}`}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelectSuggestion(s)}
                    className="row-divider relative flex min-h-11 w-full items-center justify-between gap-2 px-[12px] py-2 text-left transition-colors [--row-start:12px] hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                  >
                    <span className="text-base text-foreground">{s.name}</span>
                    <span className="shrink-0 text-sm text-muted-foreground">
                      {s.brand}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="shoe-brand"
              className="block text-sm text-muted-foreground"
            >
              Brand (optional)
            </label>
            <input
              id="shoe-brand"
              type="text"
              value={newBrand}
              onChange={(e) => setNewBrand(e.target.value)}
              placeholder="e.g. Nike"
              className="ds-input"
            />
          </div>

          {/* The label and the line under it say what the number is for: as
              a placeholder it went once someone typed, and "600" explained
              nothing. */}
          <FigureField
            id="shoe-max-km"
            label="Replace at"
            unit={distanceUnitLabel(unit)}
            value={newMax}
            placeholder={storedKmLabel(SHOE_MAX_DEFAULT_KM, unit, false)}
            invalid={maxRefused}
            describedBy={maxRefused ? "shoe-max-km-error" : "shoe-max-km-hint"}
            disabled={adding}
            onChange={(value) => {
              setMaxRefused(false);
              setNewMax(value);
            }}
          />
          {maxRefused && (
            <p
              id="shoe-max-km-error"
              role="alert"
              className="text-sm text-destructive-strong"
            >
              Enter at least {storedKmLabel(SHOE_MAX_MIN_KM, unit)}.
            </p>
          )}
          <p id="shoe-max-km-hint" className="text-xs text-muted-foreground">
            We’ll flag the shoe for replacement at this mileage. Most daily
            trainers last {storedKmLabel(500, unit, false)}–
            {storedKmLabel(800, unit)}; racing flats closer to{" "}
            {storedKmLabel(250, unit)}.
          </p>
          <Button
            variant="neutral"
            size="lg"
            fullWidth
            disabled={!newName.trim()}
            onClick={handleAdd}
            loading={adding}
          >
            Save
          </Button>
        </Card>
      )}

      {empty && (
        <Card tone="flat">
          <EmptyState
            compact
            icon={ShoeIcon}
            headline={
              retired.length > 0 ? "No shoes in use" : "No shoes added yet"
            }
            sub="Add the pair you run in. Your runs count up their distance, so you know when to replace them."
            action={{
              label: "Add your shoes",
              variant: "neutral",
              onClick: () => setShowAdd(true),
            }}
          />
        </Card>
      )}

      {activeShoes.map((shoe) => (
        <Card key={shoe.id} tone="flat" className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-base font-semibold text-foreground break-words">
                {shoe.name}
              </p>
              <p className="text-sm text-muted-foreground">
                {joinFacts([shoe.brand, shoe.isDefault && "Your default pair"])}
              </p>
            </div>
            <div className="-mr-2 -mt-2 flex shrink-0 items-center">
              <IconButton
                variant="ghost"
                onClick={() => void handleSetDefault(shoe.id)}
                icon={
                  <Star
                    className="size-5"
                    fill={shoe.isDefault ? "currentColor" : "none"}
                  />
                }
                className={
                  shoe.isDefault ? "text-achievement" : "text-muted-foreground"
                }
                aria-label={
                  shoe.isDefault
                    ? `${shoe.name} is your default shoe`
                    : `Set ${shoe.name} as default`
                }
                title="Set as default"
              />
              <IconButton
                variant="ghost"
                onClick={() => setPendingRetire(shoe)}
                icon={<Archive className="size-5" />}
                className="text-muted-foreground"
                aria-label={`Retire ${shoe.name}`}
                title="Retire shoe"
              />
            </div>
          </div>
          <MileageBar shoe={shoe} />
          <div
            role="group"
            aria-label={`Rotation role for ${shoe.name}`}
            className="flex flex-wrap gap-1.5"
          >
            {SHOE_ROLES.map((role) => {
              const active = shoe.role === role;
              return (
                <Button
                  key={role}
                  variant="secondary"
                  size="md"
                  aria-pressed={active}
                  onClick={() => handleRole(shoe.id, active ? null : role)}
                  className={cn(
                    /* Five on one line at 393: "Recovery" alone under four read
                       as a different kind of thing. */
                    "rounded-full px-[10px] text-xs",
                    active
                      ? "bg-segment-selected font-semibold text-segment-selected-foreground hover:bg-segment-selected"
                      : "font-medium"
                  )}
                >
                  {SHOE_ROLE_SHORT[role]}
                </Button>
              );
            })}
          </div>
        </Card>
      ))}

      {activeShoes.length > 0 && (
        <Button
          variant="ghost"
          size="md"
          fullWidth
          onClick={handleRecalculate}
          disabled={recalculating}
          className="text-muted-foreground"
          leftIcon={
            <RotateCw
              className={cn(
                "size-4",
                recalculating && "motion-safe:animate-spin"
              )}
            />
          }
        >
          {recalculating ? "Recalculating…" : "Recalculate from your runs"}
        </Button>
      )}

      {retired.length > 0 && (
        <SettingsGroup title="Retired" className="pt-3">
          {retired.map((shoe) => (
            <SettingsRow
              key={shoe.id}
              label={shoe.name}
              description={joinFacts([
                shoe.brand,
                storedKmLabel(shoe.totalKm, unit),
              ])}
              trailing={
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Use ${shoe.name} again`}
                  onClick={() => void handleUseAgain(shoe)}
                >
                  Use again
                </Button>
              }
            />
          ))}
        </SettingsGroup>
      )}

      <ConfirmDialog
        open={pendingRetire !== null}
        title={pendingRetire ? `Retire ${pendingRetire.name}?` : "Retire shoe?"}
        description="They keep their mileage and move to Retired. You can use them again whenever you like."
        confirmLabel="Retire shoe"
        destructive
        onConfirm={() => {
          const target = pendingRetire;
          setPendingRetire(null);
          if (target) void handleRetire(target.id);
        }}
        onCancel={() => setPendingRetire(null)}
      />
    </div>
  );
}

import { useMemo, useRef, useState } from "react";
import SectionHeading from "@/components/ui/SectionHeading";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { useShoes, type Shoe } from "@/hooks/useShoes";
import { cn } from "@/lib/utils";
import { Plus, Star, Archive, Footprints, RotateCw } from "lucide-react";
import { toast } from "@/lib/toast";
import { searchShoes, type ShoeModel } from "@/lib/shoeDatabase";
import { logger } from "@/lib/logger";
import { Spinner } from "@/components/ui/Spinner";
import { storedKmLabel } from "@/lib/runLabels";
import {
  distanceIn,
  distanceToMetres,
  distanceUnitLabel,
  SHOE_MAX_DEFAULT_KM,
  SHOE_MAX_MIN_KM,
} from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useUid } from "@/lib/auth";
import { haptic } from "@/lib/haptic";
import { SHOE_ROLES, SHOE_ROLE_SHORT, useShoeRoles } from "@/lib/shoeRotation";

function MileageBar({ shoe }: { shoe: Shoe }) {
  const unit = useDistanceUnit();
  const pct = Math.min((shoe.totalKm / shoe.maxKm) * 100, 100);
  // Domain-coded running wear bar: coral through normal life, escalating
  // only once the shoe nears (85%) or passes (100%) retirement.
  const wearClass =
    pct < 85 ? "bg-running" : pct < 100 ? "bg-warning" : "bg-destructive";

  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground font-mono tabular-nums">
          {storedKmLabel(shoe.totalKm, unit)}
        </span>
        <span className="text-muted-foreground font-mono tabular-nums">
          {storedKmLabel(shoe.maxKm, unit)}
        </span>
      </div>
      <div className="h-2 rounded-full track-cut overflow-hidden">
        <div
          className={cn("h-full rounded-full transition-[width]", wearClass)}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function ShoesManager() {
  const unit = useDistanceUnit();
  const storageUid = useUid();
  const { roles, assignRole } = useShoeRoles(storageUid);
  const {
    shoes,
    activeShoes,
    addShoe,
    retireShoe,
    setDefault,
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

  // One-shot reconciler for users whose mileage may have drifted while the
  // auto-assign-default-shoe bug was live. Safe to re-run: it rebuilds
  // totals from `runs` rather than incrementing, so repeated taps converge
  // on the same number.
  const handleRecalculate = async () => {
    if (recalculating) return;
    setRecalculating(true);
    try {
      const { totalRuns } = await reconcileMileageFromRuns();
      toast.success(
        totalRuns > 0
          ? `Recalculated mileage from ${totalRuns} run${totalRuns === 1 ? "" : "s"}.`
          : "No runs yet, so nothing to recalculate."
      );
    } catch (err) {
      logger.error("[ShoesManager] reconcileMileageFromRuns failed", err);
      toast.error("Couldn’t recalculate mileage. Try again.");
    } finally {
      setRecalculating(false);
    }
  };

  if (loading)
    return (
      <div className="flex items-center gap-2 py-4">
        <Spinner size="sm" variant="primary" label="Loading shoes" />
        <p className="text-xs text-muted-foreground">Loading shoes…</p>
      </div>
    );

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

  const handleAdd = async () => {
    if (!newName.trim() || adding || addingRef.current) return;
    /* `maxKm` is stored in kilometres, so a value typed in miles has to
       convert on the way IN — the one place in this component where the
       conversion runs toward storage. Left empty, it is the default. The
       input's `min` does not stop typing, so the floor is held here against
       the displayed unit minimum (so 31 mi, shown as the floor, is accepted
       rather than rejected at 49.89 km). */
    const typed = newMax.trim();
    const typedNumber = Number(typed);
    if (
      typed !== "" &&
      (!Number.isFinite(typedNumber) || typedNumber < minReplaceDisplay)
    ) {
      toast.error(
        `Replace at needs to be at least ${storedKmLabel(SHOE_MAX_MIN_KM, unit)}.`
      );
      return;
    }
    const maxKm =
      typed === ""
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
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Footprints className="size-5 text-primary" />
            <SectionHeading size="compact" as="h3">
              My shoes
            </SectionHeading>
          </div>
          <div className="flex items-center gap-1">
            {activeShoes.length > 0 && (
              <Button
                variant="ghost"
                size="md"
                onClick={handleRecalculate}
                disabled={recalculating}
                aria-label="Recalculate mileage from run history"
                className="text-muted-foreground"
                leftIcon={
                  <RotateCw
                    className={cn(
                      "size-3.5",
                      recalculating && "motion-safe:animate-spin"
                    )}
                  />
                }
              >
                {recalculating ? "Recalculating…" : "Recalculate"}
              </Button>
            )}
            <Button
              variant="ghost"
              size="md"
              onClick={() => setShowAdd(!showAdd)}
              leftIcon={<Plus className="size-3.5" />}
            >
              Add
            </Button>
          </div>
        </div>
      )}

      {showAdd && (
        <div className="p-3 rounded-xl bg-card border border-border space-y-3 surface-flat dark:border-transparent">
          {/* Name with typeahead — the panel sits above the brand field
              via absolute positioning so it never pushes layout. Brand
              and max-km auto-fill when the user picks a known model. */}
          <div className="relative">
            <input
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
              placeholder="Shoe name (e.g. Pegasus 41)"
              aria-label="Shoe name"
              className="ds-input text-sm"
            />
            {suggestions.length > 0 && (
              <div
                role="listbox"
                aria-label="Shoe suggestions"
                className="absolute left-0 right-0 top-full mt-1 z-10 rounded-xl bg-card border border-border elevated-shadow overflow-hidden"
              >
                {suggestions.map((s) => (
                  <button
                    key={`${s.brand}-${s.name}`}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelectSuggestion(s)}
                    className="w-full min-h-11 text-left px-3 py-2 hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary transition-colors flex items-center justify-between gap-2 border-b border-border/40 last:border-0"
                  >
                    <span className="text-sm text-foreground">{s.name}</span>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {s.brand}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <input
            type="text"
            value={newBrand}
            onChange={(e) => setNewBrand(e.target.value)}
            placeholder="Brand (e.g. Nike)"
            aria-label="Brand"
            className="ds-input text-sm"
          />

          {/* Max km — previously only had "Max km" as a placeholder which
              disappeared once the user typed, leaving "600" unexplained.
              The label + helper text make it clear this is the
              replacement-alert threshold, not some mystery number. */}
          <div className="space-y-1">
            <label
              htmlFor="shoe-max-km"
              className="block text-xs font-medium text-foreground"
            >
              Replace at
            </label>
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <input
                  id="shoe-max-km"
                  type="number"
                  inputMode="numeric"
                  min={minReplaceDisplay}
                  value={newMax}
                  placeholder={storedKmLabel(SHOE_MAX_DEFAULT_KM, unit, false)}
                  onChange={(e) => setNewMax(e.target.value)}
                  aria-describedby="shoe-max-km-hint"
                  className="ds-input pr-10 text-sm"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">
                  {distanceUnitLabel(unit)}
                </span>
              </div>
              <Button variant="neutral" onClick={handleAdd} loading={adding}>
                Save
              </Button>
            </div>
            <p id="shoe-max-km-hint" className="text-xs text-muted-foreground">
              We’ll flag the shoe for replacement at this mileage. Most daily
              trainers last {storedKmLabel(500, unit, false)}–
              {storedKmLabel(800, unit)}; racing flats closer to{" "}
              {storedKmLabel(250, unit, false)}.
            </p>
          </div>
        </div>
      )}

      {empty && (
        <EmptyState
          icon={Footprints}
          headline={
            retired.length > 0 ? "No shoes in use" : "No shoes added yet"
          }
          sub="Add the pair you run in. Your runs count up their distance, so you know when to replace them."
          action={{ label: "Add your shoes", onClick: () => setShowAdd(true) }}
        />
      )}

      {activeShoes.map((shoe) => (
        <div
          key={shoe.id}
          className="p-3 rounded-xl bg-card border border-border space-y-2 surface-flat dark:border-transparent"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-foreground">{shoe.name}</p>
              {shoe.brand && (
                <p className="text-xs text-muted-foreground">{shoe.brand}</p>
              )}
            </div>
            <div className="flex items-center gap-1">
              <IconButton
                variant="ghost"
                onClick={() => void handleSetDefault(shoe.id)}
                icon={
                  <Star
                    className="size-4"
                    fill={shoe.isDefault ? "currentColor" : "none"}
                  />
                }
                className={cn(
                  "rounded-lg transition-colors",
                  shoe.isDefault
                    ? "text-achievement"
                    : "text-muted-foreground hover:text-achievement"
                )}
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
                icon={<Archive className="size-4" />}
                className="rounded-lg text-muted-foreground hover:text-destructive-strong transition-colors"
                aria-label={`Retire ${shoe.name}`}
                title="Retire shoe"
              />
            </div>
          </div>
          <MileageBar shoe={shoe} />
          <div
            role="group"
            aria-label={`Rotation role for ${shoe.name}`}
            className="flex flex-wrap gap-1.5 pt-1"
          >
            {SHOE_ROLES.map((role) => {
              const active = roles[shoe.id] === role;
              return (
                <Button
                  key={role}
                  variant="outline"
                  size="md"
                  aria-pressed={active}
                  onClick={() => {
                    haptic("light");
                    assignRole(shoe.id, active ? null : role);
                  }}
                  className={cn(
                    "rounded-full px-3 text-xs",
                    active
                      ? "border-transparent bg-segment-selected font-semibold text-segment-selected-foreground"
                      : "font-medium text-muted-foreground"
                  )}
                >
                  {SHOE_ROLE_SHORT[role]}
                </Button>
              );
            })}
          </div>
        </div>
      ))}

      {retired.length > 0 && (
        <div className="pt-2 space-y-2">
          <SectionHeading size="compact">Retired</SectionHeading>
          <div className="space-y-1">
            {retired.map((shoe) => (
              <div
                key={shoe.id}
                className="flex items-center justify-between py-2 px-3 rounded-lg bg-muted/30"
              >
                <div>
                  <p className="text-xs font-medium text-muted-foreground">
                    {shoe.name}
                  </p>
                  <p className="text-xs font-mono tabular-nums text-muted-foreground">
                    {storedKmLabel(shoe.totalKm, unit)} logged
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingRetire !== null}
        title={pendingRetire ? `Retire ${pendingRetire.name}?` : "Retire shoe?"}
        description="Retired shoes keep their logged mileage and move out of your active rotation."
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

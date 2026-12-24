import { useEffect, useState } from "react";
import { useShoes } from "@/hooks/useShoes";
import { Check, ChevronDown, Plus } from "lucide-react";
import { ShoeIcon } from "@/components/icons/TroposIcons";
import { useNavigate } from "react-router-dom";
import { storedKmLabel } from "@/lib/runLabels";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useUidForStorageKey } from "@/lib/auth";
import {
  SHOE_ROLE_LABEL,
  recommendedShoeForActivity,
  useShoeRoles,
} from "@/lib/shoeRotation";
import type { ActivityType } from "@/types/run";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import Button from "@/components/ui/Button";
import { BottomSheet } from "@/components/ui/BottomSheet";

interface Props {
  selectedShoeId: string | null;
  onSelect: (shoeId: string) => void;
  /** "card" stands alone (RunTilePicker / RunLaunchCard); "row" sits flush
   *  inside a grouped card (RunSetupModal). */
  variant?: "card" | "row";
  /** Optional run activity type for smart shoe-rotation auto-selection. */
  activityType?: ActivityType | null;
}

export default function ShoeSelector({
  selectedShoeId,
  onSelect,
  variant = "card",
  activityType = null,
}: Props) {
  const unit = useDistanceUnit();
  const storageUid = useUidForStorageKey();
  const { activeShoes, defaultShoe, loading } = useShoes();
  const { roles } = useShoeRoles(storageUid);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const recommended = recommendedShoeForActivity(
    activeShoes,
    defaultShoe,
    roles,
    activityType
  );

  // Auto-apply a role-matched shoe once when the runner hasn't manually picked
  // one yet and has tagged their rotation for this run type.
  useEffect(() => {
    if (
      !loading &&
      selectedShoeId === null &&
      recommended?.matchedRole &&
      recommended.shoeId
    ) {
      onSelect(recommended.shoeId);
    }
  }, [
    loading,
    selectedShoeId,
    recommended?.matchedRole,
    recommended?.shoeId,
    onSelect,
  ]);

  if (loading) return null;

  const isRow = variant === "row";

  /* Phase B2: no-shoes affordance. Deep-links straight to /settings/shoes
     so users with no shoes can discover shoe-mileage tracking without hunting
     through Settings. */
  if (activeShoes.length === 0) {
    return (
      <Button
        variant="ghost"
        fullWidth
        onClick={() => navigate("/settings/shoes")}
        className={cn(
          "h-auto min-h-[48px] flex-wrap justify-between gap-x-3 gap-y-1 text-left font-normal",
          isRow
            ? "rounded-none px-4 py-3"
            : "rounded-xl border border-border/50 bg-card p-3 surface-flat dark:border-transparent"
        )}
      >
        <span className="flex min-w-[min(100%,8em)] flex-1 items-center gap-3">
          <ShoeIcon
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="text-sm text-muted-foreground">
            Track your shoe mileage
          </span>
        </span>
        <span className="ml-auto flex items-center gap-1 text-xs font-semibold text-running-strong">
          <Plus className="size-3.5" aria-hidden="true" />
          Add shoes
        </span>
      </Button>
    );
  }

  const fallbackShoe = recommended
    ? (activeShoes.find((s) => s.id === recommended.shoeId) ?? defaultShoe)
    : defaultShoe;
  const selected = selectedShoeId
    ? (activeShoes.find((s) => s.id === selectedShoeId) ?? fallbackShoe)
    : fallbackShoe;
  const selectedDistance = selected
    ? storedKmLabel(selected.totalKm, unit)
    : null;
  const selectedRole = selected ? roles[selected.id] : undefined;

  return (
    <>
      <Button
        variant="ghost"
        fullWidth
        aria-label={
          selected
            ? `Shoe: ${selected.name}, ${selectedDistance}`
            : "Select shoe"
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          haptic("light");
          setOpen(true);
        }}
        className={cn(
          "h-auto min-h-[48px] justify-between gap-3 text-left font-normal",
          isRow
            ? "rounded-none px-4 py-3"
            : "rounded-xl border border-border/50 bg-card p-3 surface-flat dark:border-transparent"
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-3">
          <ShoeIcon
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-foreground">
              {selected?.name ?? "Choose shoe"}
            </span>
            {selectedRole && (
              <span className="block truncate text-xs text-muted-foreground">
                {SHOE_ROLE_LABEL[selectedRole]}
              </span>
            )}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {selectedDistance && (
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {selectedDistance}
            </span>
          )}
          <ChevronDown
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
        </span>
      </Button>

      <BottomSheet
        open={open}
        onOpenChange={setOpen}
        title="Running shoes"
        description="Choose the pair to log mileage on for this run."
      >
        <div className="space-y-3 px-4 pb-6 pt-3">
          <div className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/50 bg-card surface-flat dark:border-transparent">
            {activeShoes.map((shoe) => {
              const isSelected = shoe.id === selected?.id;
              const role = roles[shoe.id];
              return (
                <Button
                  key={shoe.id}
                  variant="ghost"
                  fullWidth
                  onClick={() => {
                    haptic("light");
                    onSelect(shoe.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "h-auto min-h-[52px] justify-between gap-3 rounded-none px-4 py-3 text-left font-normal",
                    isSelected && "bg-running/8"
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-foreground">
                      {shoe.name}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      <span className="font-mono tabular-nums">
                        {storedKmLabel(shoe.totalKm, unit)}
                      </span>
                      {role ? ` · ${SHOE_ROLE_LABEL[role]}` : ""}
                      {shoe.isDefault ? " · Default" : ""}
                    </span>
                  </span>
                  {isSelected && (
                    <Check
                      className="size-4 shrink-0 text-running-strong"
                      aria-hidden="true"
                    />
                  )}
                </Button>
              );
            })}
          </div>
          <Button
            variant="outline"
            fullWidth
            leftIcon={<Plus className="size-4" />}
            onClick={() => {
              setOpen(false);
              navigate("/settings/shoes");
            }}
          >
            Manage shoes
          </Button>
        </div>
      </BottomSheet>
    </>
  );
}

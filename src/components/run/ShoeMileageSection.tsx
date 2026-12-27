import { Link } from "react-router-dom";
import SectionLabel from "@/components/ui/SectionLabel";
import { ChevronRight } from "lucide-react";
import { ShoeIcon } from "@/components/icons/TroposIcons";
import { useShoes, type Shoe } from "@/hooks/useShoes";
import { storedKmLabel } from "@/lib/runLabels";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { PRESS_CARD } from "@/components/ui/buttonClasses";

function MileagePill({ shoe }: { shoe: Shoe }) {
  const unit = useDistanceUnit();
  const pct =
    shoe.maxKm > 0
      ? Math.max(0, Math.min((shoe.totalKm / shoe.maxKm) * 100, 100))
      : 0;
  // Domain-coded running wear bar: coral through normal life, escalating
  // only once the shoe nears (85%) or passes (100%) retirement.
  const wearClass =
    pct < 85 ? "bg-running" : pct < 100 ? "bg-warning" : "bg-destructive";
  const remainingKm = Math.max(0, shoe.maxKm - shoe.totalKm);

  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-foreground truncate">
          {shoe.name}
          {shoe.isDefault && (
            <SectionLabel as="span" className="ml-1.5">
              Default
            </SectionLabel>
          )}
        </p>
        <p className="text-xs font-mono tabular-nums text-muted-foreground shrink-0">
          {storedKmLabel(shoe.totalKm, unit, false)} /{" "}
          {storedKmLabel(shoe.maxKm, unit)}
        </p>
      </div>
      <div className="h-1.5 rounded-full track-cut overflow-hidden">
        <div
          className={`h-full rounded-full transition-[width] ${wearClass}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {pct >= 85 && (
        <p
          className={`text-xs ${pct >= 100 ? "text-destructive-strong" : "text-warning-strong"}`}
        >
          {pct >= 100 ? (
            "Time to replace"
          ) : (
            <>
              <span className="font-mono tabular-nums">
                {storedKmLabel(remainingKm, unit)}
              </span>{" "}
              until replacement
            </>
          )}
        </p>
      )}
    </div>
  );
}

export default function ShoeMileageSection() {
  const { activeShoes, loading } = useShoes();

  if (loading) return null;
  if (activeShoes.length === 0) return null;

  return (
    <Link
      // Deep-link to the focused Shoes page (ShoesManager) rather than the
      // generic Settings list — the shoe mileage card is about shoes, so
      // tapping it should land on shoes (mirrors the Food-gear pattern).
      to="/settings/shoes"
      onClick={() => haptic("light")}
      className={cn(
        "block rounded-2xl bg-card p-4 space-y-3 surface-flat focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        PRESS_CARD
      )}
    >
      <div className="flex items-center gap-2">
        <ShoeIcon className="size-4 text-muted-foreground" />
        <SectionLabel className="flex-1">Shoe mileage</SectionLabel>
        <ChevronRight className="size-4 text-muted-foreground" />
      </div>
      <div className="space-y-3">
        {activeShoes.slice(0, 3).map((shoe) => (
          <MileagePill key={shoe.id} shoe={shoe} />
        ))}
      </div>
      {activeShoes.length > 3 && (
        <p className="text-xs text-muted-foreground">
          <span className="font-mono tabular-nums">
            +{activeShoes.length - 3}
          </span>{" "}
          more in Settings
        </p>
      )}
    </Link>
  );
}

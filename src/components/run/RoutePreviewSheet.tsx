import SectionLabel from "@/components/ui/SectionLabel";
import { useId, useRef, useState } from "react";
import { MapPin, Mountain, Clock } from "lucide-react";
import {
  movingSecondsBetween,
  routeTotalDistance,
  totalElevationGain,
  type GPSPoint,
} from "../../lib/gps";
import type { SavedRouteSource } from "../../lib/savedRoutes";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import RunMap from "./RunMapLazy";
import { distanceLabel } from "@/lib/runLabels";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { elevationLabel } from "@/lib/runLabels";
import { formatDuration } from "@/utils/formatters";

interface RoutePreviewSheetProps {
  open: boolean;
  onClose: () => void;
  points: GPSPoint[];
  defaultName: string;
  source: SavedRouteSource;
  /** Show the name field + Save action. False when previewing an already-saved route. */
  showSave: boolean;
  onFollow: (points: GPSPoint[], source: SavedRouteSource) => void;
  onSave: (
    name: string,
    points: GPSPoint[],
    source: SavedRouteSource
  ) => Promise<boolean>;
  darkMode?: boolean;
}

/** Default assumed pace (6:30/km) for the est-time when the route has no times. */
const DEFAULT_PACE_SEC_PER_KM = 390;

function estDuration(points: GPSPoint[]): { sec: number; estimated: boolean } {
  const first = points[0];
  const last = points[points.length - 1];
  // Moving time, as the run counted it: its pauses are not the route's.
  const sec =
    first?.timestamp && last?.timestamp && points.length > 1
      ? movingSecondsBetween(first, last)
      : 0;
  if (sec > 0) return { sec, estimated: false };
  const km = routeTotalDistance(points) / 1000;
  return { sec: km * DEFAULT_PACE_SEC_PER_KM, estimated: true };
}

function Stat({
  icon,
  value,
  label,
}: {
  icon: React.ReactNode;
  value: string;
  label: string;
}) {
  return (
    <div className="flex flex-1 flex-col items-center gap-0.5">
      <span className="text-muted-foreground" aria-hidden="true">
        {icon}
      </span>
      <span className="font-mono text-base font-bold tabular-nums text-foreground">
        {value}
      </span>
      <SectionLabel as="span">{label}</SectionLabel>
    </div>
  );
}

/**
 * Preview a route before following it — map line + distance / elevation / est.
 * time, with Follow now (+ Save to library when it's a fresh import). The
 * "don't load a route blind" quality step (Komoot/Strava pattern).
 */
export default function RoutePreviewSheet({
  open,
  onClose,
  points,
  defaultName,
  source,
  showSave,
  onFollow,
  onSave,
  darkMode,
}: RoutePreviewSheetProps) {
  const unit = useDistanceUnit();
  const [name, setName] = useState(defaultName);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const titleId = useId();

  const dist = routeTotalDistance(points);
  const elev = totalElevationGain(points);
  const { sec, estimated } = estDuration(points);

  const handleSave = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    haptic("light");
    try {
      const ok = await onSave(name.trim() || defaultName, points, source);
      toast[ok ? "success" : "error"](
        ok ? "Route saved" : "Couldn’t save route"
      );
      if (ok) onClose();
    } catch {
      toast.error("Couldn’t save route");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      closeOnBackdrop={!saving}
      closeOnEscape={!saving}
      labelledBy={titleId}
      size="sm"
    >
      <div className="p-5">
        <h3 id={titleId} className="mb-3 text-base font-bold text-foreground">
          Route preview
        </h3>

        {points.length > 1 && (
          <div className="mb-4 h-44 overflow-hidden rounded-xl">
            <RunMap
              points={points}
              currentPoint={null}
              interactive={true}
              height="h-full"
              darkMode={!!darkMode}
              withoutMap="The route’s details are below."
            />
          </div>
        )}

        <div className="mb-4 flex rounded-xl bg-muted/50 py-3">
          <Stat
            icon={<MapPin className="size-4" />}
            value={distanceLabel(dist, unit)}
            label="Distance"
          />
          <Stat
            icon={<Mountain className="size-4" />}
            value={elevationLabel(elev, unit)}
            label="Elev gain"
          />
          <Stat
            icon={<Clock className="size-4" />}
            value={`${estimated ? "~" : ""}${formatDuration(sec)}`}
            label="Est. time"
          />
        </div>

        {showSave && (
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Route name"
            aria-label="Route name"
            className="ds-input mb-4 text-sm"
          />
        )}

        <div className="flex gap-2">
          {showSave && (
            <Button
              variant="outline"
              className="flex-1"
              loading={saving}
              onClick={handleSave}
            >
              Save
            </Button>
          )}
          <Button
            variant="sport"
            className="flex-1"
            disabled={saving}
            onClick={() => {
              haptic("light");
              onFollow(points, source);
              onClose();
            }}
          >
            Follow now
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * A new privacy zone, placed on a map (mockup): the zone round where you
 * are, how far it reaches, and your last run as it would be kept.
 */
import { Suspense, useEffect, useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Spinner } from "@/components/ui/Spinner";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { haversine } from "@/lib/gps";
import { lazyRetry } from "@/lib/lazyRetry";
import type { PrivacyZone } from "@/lib/privacyZones";
import { readRecentRunTraces, type TracedRun } from "@/lib/savedRuns";
import { toast } from "@/lib/toast";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatDayMonth } from "@/utils/formatters";
import type { ZonePlace } from "./PrivacyZoneMap";

const PrivacyZoneMap = lazyRetry(() => import("./PrivacyZoneMap"));

const RADII = [
  { value: 200, label: "200 m" },
  { value: 500, label: "500 m" },
  { value: 750, label: "750 m" },
  { value: 1000, label: "1 km" },
];

/** Runs looked at for the one drawn, newest first. */
const RUNS_READ = 5;
/** A run this near the zone is the one worth drawing on its map. */
const NEAR_METRES = 1500;

function currentPlace(): Promise<ZonePlace | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
}

export default function PrivacyZoneSheet({
  open,
  onOpenChange,
  uid,
  zones,
  addZone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  uid: string | null;
  zones: PrivacyZone[];
  addZone: (zone: Omit<PrivacyZone, "id">) => Promise<void>;
}) {
  const darkMode = useIsDarkTheme();
  const [start, setStart] = useState<ZonePlace | null>(null);
  const [place, setPlace] = useState<ZonePlace | null>(null);
  const [run, setRun] = useState<TracedRun | null>(null);
  const [radius, setRadius] = useState(500);
  const [name, setName] = useState(() =>
    zones.some((z) => z.name.toLowerCase() === "home") ? "" : "Home"
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !uid) return;
    let live = true;
    void Promise.all([
      currentPlace(),
      readRecentRunTraces(uid, RUNS_READ),
    ]).then(([here, { runs }]) => {
      if (!live) return;
      const near = here
        ? runs.find((r) =>
            r.points.some(
              (p) => haversine(p.lat, p.lon, here.lat, here.lon) < NEAR_METRES
            )
          )
        : runs[0];
      const at = here ?? near?.points[0] ?? null;
      if (!at) {
        toast.error("Couldn’t get your location");
        onOpenChange(false);
        return;
      }
      setStart({ lat: at.lat, lon: at.lon });
      setPlace({ lat: at.lat, lon: at.lon });
      setRun(near ?? null);
    });
    return () => {
      live = false;
    };
  }, [open, uid, onOpenChange]);

  const save = async () => {
    if (!place || saving) return;
    setSaving(true);
    try {
      await addZone({ name: name.trim(), ...place, radiusMeters: radius });
      toast.success("Privacy zone added");
      onOpenChange(false);
    } catch {
      toast.error("Couldn’t save privacy zone. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="New privacy zone"
      maxHeight="max-h-[94dvh]"
    >
      <div className="min-h-0 space-y-4 overflow-y-auto px-[16px] pb-6 pt-4">
        <div className="relative isolate h-[320px] overflow-hidden rounded-2xl bg-muted">
          {start ? (
            <Suspense fallback={null}>
              <PrivacyZoneMap
                start={start}
                radius={radius}
                run={run?.points ?? null}
                darkMode={darkMode}
                onMove={setPlace}
              />
            </Suspense>
          ) : (
            <div className="flex h-full items-center justify-center">
              <Spinner label="Finding where you are" />
            </div>
          )}
          <p className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 whitespace-nowrap rounded-full bg-card px-3 py-1.5 text-xs font-semibold text-foreground shadow-[var(--ds-shadow-pill)] dark:bg-muted">
            Drag the map to move it
          </p>
        </div>

        <SegmentedControl
          ariaLabel="Zone size"
          options={RADII}
          value={radius}
          onChange={setRadius}
        />

        <p className="text-sm text-muted-foreground">
          {run
            ? `Your run on ${formatDayMonth(parseLocalDate(run.day))}. The dashed part is left out when a run is saved or shared.`
            : "The part of a run inside the circle is left out when it’s saved or shared."}
        </p>

        <label className="block space-y-1.5">
          <span className="text-sm font-semibold text-foreground">Name</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Home"
            className="ds-input"
          />
        </label>

        <Button
          size="lg"
          fullWidth
          disabled={!place || !name.trim()}
          loading={saving}
          onClick={() => void save()}
        >
          Save zone
        </Button>
      </div>
    </BottomSheet>
  );
}

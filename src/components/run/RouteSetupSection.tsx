import SectionHeading from "@/components/ui/SectionHeading";
import { Suspense, useId, useRef, useState } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { Trash2, Route, Share } from "lucide-react";
import type { GPSPoint } from "@/lib/gps";
import { routeTotalDistance } from "@/lib/gps";
import { coordsToPoints, type SavedRouteSource } from "@/lib/savedRoutes";
import { useSavedRoutes } from "@/hooks/useSavedRoutes";
import { distanceLabel } from "@/lib/runLabels";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useShareRoute } from "@/hooks/useShareRoute";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { haptic } from "@/lib/haptic";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Dialog } from "@/components/ui/Dialog";
import { toast } from "@/lib/toast";
import GpxImportButton from "./GpxImportButton";
import RoutePreviewSheet from "./RoutePreviewSheet";
import RevealBoundary from "@/components/RevealBoundary";

// Lazy: the planner owns its own MapLibre instance — keep the maplibre chunk
// out of the run-setup path until the user actually opens the builder.
const RoutePlannerSheet = lazyRetry(() => import("./RoutePlannerSheet"), {
  reloadOnChunkError: false,
});

interface RouteSetupSectionProps {
  targetRoute: GPSPoint[] | null;
  routeSource: SavedRouteSource | null;
  onLoadRoute: (points: GPSPoint[], source: SavedRouteSource) => void;
  onClearRoute: () => void;
  /** Best-known current position, forwarded to the route planner as its
   *  opening centre. The run page pre-warms GPS on this screen, so a fix is
   *  usually already in hand by the time the planner is opened. */
  currentPosition?: { lat: number; lon: number } | null;
}

interface PreviewState {
  points: GPSPoint[];
  name: string;
  source: SavedRouteSource;
  showSave: boolean;
}

/**
 * Run-setup route controls: import a route (GPX) or pick a saved one to follow,
 * with a preview-before-follow sheet; share saved routes; and — once a route is
 * loaded — Following · X km with Save / Clear. Routes persist to
 * users/{uid}/savedRoutes so they can be re-followed and shared.
 */
export default function RouteSetupSection({
  targetRoute,
  routeSource,
  onLoadRoute,
  onClearRoute,
  currentPosition = null,
}: RouteSetupSectionProps) {
  // The maps in the two sheets draw the theme on screen.
  const darkTheme = useIsDarkTheme();
  const unit = useDistanceUnit();
  const { routes, save, remove } = useSavedRoutes();
  const shareRouteWithPrivacy = useShareRoute();
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const titleId = useId();

  const openSave = () => {
    if (!targetRoute) return;
    haptic("light");
    setName(`Route · ${distanceLabel(routeTotalDistance(targetRoute), unit)}`);
    setSaveOpen(true);
  };

  const confirmSave = async () => {
    if (!targetRoute || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    haptic("light");
    try {
      const ok = await save({
        name: name.trim() || "Saved route",
        points: targetRoute,
        source: routeSource ?? "gpx",
      });
      setSaveOpen(false);
      toast[ok ? "success" : "error"](
        ok ? "Route saved" : "Couldn’t save route"
      );
    } catch {
      toast.error("Couldn’t save route");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (targetRoute) {
    return (
      <>
        <div className="flex items-center justify-between gap-2 rounded-xl bg-running/8 px-3 py-2">
          <span className="text-sm font-medium text-running-strong">
            Following a route ·{" "}
            <span className="font-mono tabular-nums">
              {distanceLabel(routeTotalDistance(targetRoute), unit)}
            </span>
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={openSave}
              className="min-h-[44px] px-2 text-xs font-semibold text-running-strong"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                haptic("light");
                onClearRoute();
              }}
              className="min-h-[44px] px-2 text-xs text-muted-foreground underline"
            >
              Clear
            </button>
          </div>
        </div>

        <Dialog
          open={saveOpen}
          onClose={() => {
            if (!saving) setSaveOpen(false);
          }}
          closeOnBackdrop={!saving}
          closeOnEscape={!saving}
          labelledBy={titleId}
          size="sm"
        >
          <div className="p-5">
            <h3
              id={titleId}
              className="mb-3 text-base font-bold text-foreground"
            >
              Save route
            </h3>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Route name"
              aria-label="Route name"
              className="ds-input mb-4 text-sm"
            />
            <div className="flex gap-2">
              <Button
                variant="outline"
                on="page"
                className="flex-1"
                disabled={saving}
                onClick={() => setSaveOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="sport"
                className="flex-1"
                loading={saving}
                onClick={confirmSave}
              >
                Save
              </Button>
            </div>
          </div>
        </Dialog>
      </>
    );
  }

  return (
    <div className="space-y-3">
      {/* Route planner v1 (running roadmap P2) + GPX import side-by-side so
          route actions take one calm row instead of two full-width stacked
          boxes; falls back to 1 column at narrow/large-text widths. */}
      <div className="@container space-y-1">
        <div className="grid grid-cols-2 gap-2 @max-[18em]:grid-cols-1">
          <Button
            variant="secondary"
            on="page"
            fullWidth
            leftIcon={<Route className="size-4" />}
            onClick={() => {
              haptic("light");
              setPlannerOpen(true);
            }}
          >
            Plan a route
          </Button>
          <GpxImportButton
            className="w-full"
            onRoute={(points, gpxName) =>
              setPreview({
                points,
                name: gpxName || "Imported route",
                source: "gpx",
                showSave: true,
              })
            }
          />
        </div>
        <p className="px-1 text-xs text-muted-foreground">
          Build on the map or import a GPX file from another app or friend
        </p>
      </div>

      {routes.length > 0 && (
        <div className="space-y-2">
          <SectionHeading size="compact" className="px-1">
            Saved routes
          </SectionHeading>
          <ul className="space-y-2">
            {routes.map((r) => (
              <li
                key={r.id}
                className="flex items-center gap-1 rounded-xl bg-card px-2 surface-flat"
              >
                <button
                  type="button"
                  onClick={() => {
                    haptic("light");
                    setPreview({
                      points: coordsToPoints(r.coords, r.segmentStarts),
                      name: r.name,
                      source: r.source,
                      showSave: false,
                    });
                  }}
                  className="flex min-h-[48px] flex-1 items-center justify-between gap-2 px-1 text-left"
                >
                  <span className="truncate text-sm font-medium text-foreground">
                    {r.name}
                  </span>
                  <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                    {distanceLabel(r.distanceMeters, unit)}
                  </span>
                </button>
                <IconButton
                  aria-label={`Share route ${r.name}`}
                  icon={<Share />}
                  className="text-muted-foreground"
                  onClick={() => {
                    haptic("light");
                    shareRouteWithPrivacy(
                      r.name,
                      coordsToPoints(r.coords, r.segmentStarts)
                    );
                  }}
                />
                <IconButton
                  aria-label={`Delete route ${r.name}`}
                  icon={<Trash2 />}
                  className="text-muted-foreground"
                  onClick={() => {
                    haptic("medium");
                    remove(r.id);
                  }}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {preview && (
        <RoutePreviewSheet
          open
          onClose={() => setPreview(null)}
          points={preview.points}
          defaultName={preview.name}
          source={preview.source}
          showSave={preview.showSave}
          darkMode={darkTheme}
          onFollow={onLoadRoute}
          onSave={(n, points, source) => save({ name: n, points, source })}
        />
      )}

      {plannerOpen && (
        <RevealBoundary
          onError={() => {
            setPlannerOpen(false);
            toast.error("Needs a connection to load the route planner.");
          }}
        >
          <Suspense fallback={null}>
            <RoutePlannerSheet
              open
              onClose={() => setPlannerOpen(false)}
              initialCenter={currentPosition}
              darkMode={darkTheme}
              onSave={(n, points) =>
                save({ name: n, points, source: "planned" })
              }
              onFollow={(points) => onLoadRoute(points, "planned")}
            />
          </Suspense>
        </RevealBoundary>
      )}
    </div>
  );
}

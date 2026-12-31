/**
 * RunLaunchShell — full-height pre-run launch frame for `/run` (Decision #3).
 *
 * Replaces the blank lower 60% of the waiting screen with a live MapLibre
 * backdrop (outdoor) or calm indoor cockpit (treadmill / denied GPS), keeping
 * launch controls in a bottom thumb-zone sheet over `bg-background`.
 */
import type { CSSProperties, ReactNode } from "react";
import { ChevronLeft, HelpCircle } from "lucide-react";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import { BackButton } from "@/components/ui/BackButton";
import SegmentedControl from "@/components/ui/SegmentedControl";
import RunMapLazy from "./RunMapLazy";
import MapDisc from "./MapDisc";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { haptic } from "@/lib/haptic";
import { runPoseUrl } from "@/lib/runPoses";
import { cn } from "@/lib/utils";
import type { GPSPoint } from "@/lib/gps";

export type LaunchPlace = "outdoor" | "treadmill";

interface RunLaunchShellProps {
  place: LaunchPlace;
  onPlaceChange?: (place: LaunchPlace) => void;
  /** Pre-run warm GPS fix used to centre the outdoor map before Start. */
  warmPoint?: GPSPoint | null;
  gpsPermission?: PermissionState | null;
  /** Optional ghost polyline when re-running or following a route. */
  targetRoute?: GPSPoint[] | null;
  /** Warmed GPS signal chip rendered in the top floating chrome outdoors. */
  gpsSignal?: ReactNode;
  onBack: () => void;
  onHelp?: () => void;
  children: ReactNode;
}

const MAP_OVERLAY_OFFSET = { "--map-overlay-top": "6.5rem" } as CSSProperties;

export default function RunLaunchShell({
  place,
  onPlaceChange,
  warmPoint = null,
  gpsPermission = null,
  targetRoute = null,
  gpsSignal,
  onBack,
  onHelp,
  children,
}: RunLaunchShellProps) {
  const darkTheme = useIsDarkTheme();
  const isOutdoor = place === "outdoor";
  const gpsDenied = isOutdoor && gpsPermission === "denied";
  const showMap = isOutdoor && !gpsDenied;
  const showGpsSignal = showMap && Boolean(gpsSignal);

  const back = () => {
    haptic("light");
    onBack();
  };
  const help = () => {
    haptic("light");
    onHelp?.();
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-background text-foreground overflow-hidden">
      {/* Upper viewport: live map, treadmill cockpit, or denied-GPS card */}
      <div className="relative flex flex-1 flex-col min-h-[140px] overflow-hidden">
        {showMap && (
          <div
            className="absolute inset-0 z-0"
            style={MAP_OVERLAY_OFFSET}
            data-testid="run-launch-map"
          >
            <RunMapLazy
              points={[]}
              currentPoint={warmPoint}
              targetRoute={targetRoute ?? undefined}
              interactive
              darkMode={darkTheme}
              height="h-full"
              withoutMap="Your run still records its route and distance."
            />
          </div>
        )}

        {/* Top chrome: floats cleanly over the map or sits flat on bg-background */}
        <header className="relative z-20 flex flex-col px-[16px] pt-2 pb-1.5 shrink-0 pointer-events-none">
          <div className="flex items-center justify-between gap-[6px] pointer-events-auto">
            {showMap ? (
              <MapDisc aria-label="Back" icon={ChevronLeft} onClick={back} />
            ) : (
              <BackButton onClick={back} />
            )}

            {onPlaceChange && (
              <div
                className={cn(
                  "min-w-0 flex-1 max-w-[14rem] rounded-xl",
                  showMap &&
                    "bg-card px-[4px] shadow-[var(--ds-shadow-pill)] dark:bg-muted"
                )}
              >
                <SegmentedControl
                  ariaLabel="Run location"
                  size="sm"
                  value={place}
                  onChange={(next) => {
                    haptic("light");
                    onPlaceChange(next);
                  }}
                  options={[
                    { value: "outdoor", label: "Outdoor" },
                    { value: "treadmill", label: "Treadmill" },
                  ]}
                />
              </div>
            )}

            {onHelp && showMap ? (
              <MapDisc
                aria-label="How runs work"
                icon={HelpCircle}
                onClick={help}
              />
            ) : onHelp ? (
              <IconButton
                aria-label="How runs work"
                className="-mr-[12px]"
                icon={<HelpCircle className="size-5" />}
                onClick={help}
              />
            ) : (
              <span className="size-11 shrink-0" aria-hidden="true" />
            )}
          </div>

          {showGpsSignal && (
            <div className="mt-2 flex items-center pointer-events-auto">
              <div className="rounded-full shadow-[var(--ds-shadow-pill)]">
                {gpsSignal}
              </div>
            </div>
          )}
        </header>

        {/* Treadmill indoor cockpit */}
        {!isOutdoor && (
          <div
            className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 py-4 text-center"
            data-testid="run-launch-treadmill"
          >
            {/* Our runner, as on the distance cards, in place of an icon in
                a tinted box: this is a run about to start, and the page had
                nothing else to look at. */}
            <img
              src={runPoseUrl("run-easy")}
              alt=""
              className="h-[min(200px,26svh)] w-auto"
              decoding="async"
            />
            <p className="mt-4 text-base font-semibold text-foreground">
              Indoor treadmill
            </p>
            <p className="mt-1 max-w-xs text-sm text-muted-foreground text-balance">
              GPS stays off to save battery. Timer and audio cues run live.
              Enter the belt’s distance when you finish.
            </p>
          </div>
        )}

        {/* Denied-GPS fallback */}
        {gpsDenied && (
          <div
            className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-4 overflow-hidden"
            data-testid="run-launch-nogps"
          >
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full text-border opacity-60"
              viewBox="0 0 375 320"
              fill="none"
            >
              <circle
                cx="187"
                cy="160"
                r="58"
                stroke="currentColor"
                strokeWidth="1"
                strokeDasharray="4 6"
              />
              <circle
                cx="187"
                cy="160"
                r="108"
                stroke="currentColor"
                strokeWidth="1"
                strokeDasharray="4 6"
              />
              <circle
                cx="187"
                cy="160"
                r="158"
                stroke="currentColor"
                strokeWidth="1"
                strokeDasharray="4 6"
              />
            </svg>
            <div
              role="note"
              aria-label="Location access"
              className="relative z-10 w-full max-w-xs rounded-2xl border border-transparent bg-card p-4 text-left space-y-3 surface-flat"
            >
              <div className="flex items-center gap-2">
                <span
                  className="size-2.5 shrink-0 rounded-full bg-warning"
                  aria-hidden="true"
                />
                <p className="text-sm font-bold text-foreground">
                  Location access is off
                </p>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Turn on GPS in your device settings to map your route, or switch
                to Treadmill for indoor runs.
              </p>
              {onPlaceChange && (
                <Button
                  variant="neutral"
                  fullWidth
                  onClick={() => {
                    haptic("light");
                    onPlaceChange("treadmill");
                  }}
                >
                  Use treadmill
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom thumb-zone launch sheet */}
      <div className="relative z-20 shrink-0 max-h-[74%] overflow-y-auto rounded-t-3xl border-t border-border/50 bg-background px-4 pt-2.5 pb-[calc(1rem+var(--safe-bottom))] shadow-[var(--ds-shadow-nav)] dark:border-white/[0.08]">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-10 rounded-full bg-border"
        />
        {children}
      </div>
    </div>
  );
}

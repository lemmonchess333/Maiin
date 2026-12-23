/**
 * RunTilePicker — the freeform "pick a run" launch cockpit.
 *
 * The default waiting-phase surface when there's NO confident planned run
 * (freeform users, rest days, completed days, ad-hoc). Framed by
 * RunLaunchShell (live MapLibre backdrop outdoors, calm indoor cockpit on
 * treadmill, location-off fallback when GPS is denied), with the four
 * direct-launch types — Easy / Tempo / Long / Free — as a segmented control
 * and one coral Start CTA in thumb reach. Structured sessions that need setup
 * (Intervals, Race, Follow a route) live one tap deeper behind "More options",
 * which opens the full RunSetupModal.
 */
import { useState, type ReactNode } from "react";
import { Play, SlidersHorizontal } from "lucide-react";
import Button from "@/components/ui/Button";
import SegmentedControl from "@/components/ui/SegmentedControl";
import RunLaunchShell, { type LaunchPlace } from "./RunLaunchShell";
import ShoeSelector from "./ShoeSelector";
import CoachedRunRow from "./CoachedRunRow";
import HeatPanel from "./HeatPanel";
import { haptic } from "@/lib/haptic";
import type { CoachedRun } from "@/lib/coachedRun";
import type { CoachVoice } from "@/lib/coachVoice";
import { formatDuration } from "@/utils/formatters";
import {
  ACTIVITY_TYPES,
  DIRECT_LAUNCH_TYPES,
  chooserPaceFor,
} from "./runConfigDefaults";
import type { ActivityType, RunPlace } from "@/types/run";
import type { PaceTable } from "@/lib/runPaces";
import type { GPSPoint } from "@/lib/gps";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";

interface RunTilePickerProps {
  /** For the personalised pace band on the selected run type; null when no benchmark. */
  paceTable: PaceTable | null;
  selectedShoeId: string | null;
  onSelectShoe: (shoeId: string) => void;
  onPickType: (type: ActivityType, place?: RunPlace) => void;
  onMoreOptions: () => void;
  onBack: () => void;
  onHelp?: () => void;
  /** RUN-04: the user's recurring launch type (two most recent eligible runs
   *  shared it). Pre-selects that type in the segmented control and shows a
   *  quiet recognition caption — still requires the explicit Start tap. */
  repeatType?: ActivityType | null;
  /** The GPS signal, warmed while this screen is open, in the floating chrome. */
  gpsSignal?: ReactNode;
  /** Controlled Outdoor / Treadmill toggle state (falls back to local state). */
  place?: LaunchPlace;
  onPlaceChange?: (place: LaunchPlace) => void;
  /** Latest warm GPS fix used to centre the outdoor map before Start. */
  warmPoint?: GPSPoint | null;
  gpsPermission?: PermissionState | null;
  /** Optional ghost polyline when following a route. */
  targetRoute?: GPSPoint[] | null;
  /** A hot or extreme day (heatAdjustment.ts): the heat line and today's
   *  coolest hour still ahead. A free run has no planned targets to adjust
   *  and no session to swap. */
  heat?: {
    level: "hot" | "extreme";
    line: string;
    coolest?: string | null;
  } | null;
  /** Run32 step 2 pre-start ghost offer ("Race your best"), shown outdoors. */
  ghostOffer?: ReactNode;
  /** The guided run picked, or null for none. The page holds it, so it is
   *  still picked after "More options" and back. */
  coached?: CoachedRun | null;
  onCoachedChange?: (run: CoachedRun | null) => void;
  /** Who talks through a guided run; null before the person was asked. */
  coachVoice?: CoachVoice | null;
}

export default function RunTilePicker({
  paceTable,
  selectedShoeId,
  onSelectShoe,
  onPickType,
  onMoreOptions,
  onBack,
  onHelp,
  repeatType = null,
  gpsSignal,
  place,
  onPlaceChange,
  warmPoint = null,
  gpsPermission = null,
  targetRoute = null,
  heat = null,
  ghostOffer = null,
  coached = null,
  onCoachedChange = () => {},
  coachVoice = null,
}: RunTilePickerProps) {
  const unit = useDistanceUnit();
  const [localPlace, setLocalPlace] = useState<LaunchPlace>("outdoor");
  const effectivePlace = place ?? localPlace;
  const handlePlaceChange = onPlaceChange ?? setLocalPlace;

  const [pickedType, setPickedType] = useState<ActivityType | null>(null);
  // A guided run sets the type it runs as; picking another type ends it.
  const selectedType: ActivityType =
    coached?.type ?? pickedType ?? repeatType ?? "easy";

  const tiles = DIRECT_LAUNCH_TYPES.map((type) =>
    ACTIVITY_TYPES.find((a) => a.type === type)!
  );
  const selectedOpt = tiles.find((t) => t.type === selectedType) ?? tiles[0];
  const selectedBand = chooserPaceFor(selectedOpt.type, paceTable, unit);
  const repeatOpt = repeatType
    ? ACTIVITY_TYPES.find((a) => a.type === repeatType)
    : undefined;

  const handleStart = () => {
    haptic();
    if (effectivePlace === "treadmill") {
      onPickType(selectedType, "treadmill");
    } else {
      onPickType(selectedType);
    }
  };

  return (
    <RunLaunchShell
      place={effectivePlace}
      onPlaceChange={handlePlaceChange}
      warmPoint={warmPoint}
      gpsPermission={gpsPermission}
      targetRoute={targetRoute}
      gpsSignal={gpsSignal}
      onBack={onBack}
      onHelp={onHelp}
    >
      <div className="space-y-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h1 className="text-h1 font-extrabold leading-tight tracking-tight text-foreground">
              Start a run
            </h1>
            <span className="text-xs font-semibold text-running-strong">
              {coached ? (
                formatDuration(coached.minutes * 60)
              ) : selectedBand ? (
                <span className="font-mono tabular-nums">{selectedBand}</span>
              ) : (
                selectedOpt.cardDescription
              )}
            </span>
          </div>
          {repeatOpt && (
            <p className="text-xs text-muted-foreground">
              Usually {repeatOpt.name.toLowerCase()}
            </p>
          )}
        </div>

        <SegmentedControl
          ariaLabel="Run type"
          layout="fill-wrap"
          value={selectedType}
          onChange={(nextType) => {
            setPickedType(nextType);
            if (nextType !== coached?.type) onCoachedChange(null);
          }}
          options={tiles.map((opt) => ({
            value: opt.type,
            label: opt.label,
          }))}
        />

        {/* A hot or extreme day outdoors: the heat line, under the selector so
            a note arriving with the weather never shifts the controls above it. */}
        {heat && effectivePlace === "outdoor" && (
          <HeatPanel
            level={heat.level}
            line={heat.line}
            coolest={heat.coolest}
          />
        )}

        {effectivePlace === "outdoor" && ghostOffer}

        <div className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border/50 bg-card surface-flat dark:border-transparent">
          <CoachedRunRow
            value={coached?.id}
            onChange={onCoachedChange}
            voice={coachVoice}
          />
          <ShoeSelector
            variant="row"
            selectedShoeId={selectedShoeId}
            onSelect={onSelectShoe}
          />
        </div>

        <div className="space-y-2 pt-1">
          <Button
            variant="sport"
            size="lg"
            fullWidth
            leftIcon={<Play className="size-5" fill="currentColor" />}
            onClick={handleStart}
            className="text-base"
            data-guide-anchor="first-run"
          >
            {effectivePlace === "treadmill"
              ? "Start on the treadmill"
              : "Start run"}
          </Button>
          <Button
            variant="outline"
            fullWidth
            leftIcon={<SlidersHorizontal className="size-4" />}
            onClick={onMoreOptions}
          >
            More options
          </Button>
        </div>
      </div>
    </RunLaunchShell>
  );
}

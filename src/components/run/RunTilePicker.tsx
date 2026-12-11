/**
 * RunTilePicker — the freeform "pick a run" surface (run fast-launch arc,
 * 2026-07).
 *
 * The default waiting-phase surface when there's NO confident planned run
 * (freeform users, rest days, completed days, ad-hoc). Four one-tap tiles —
 * Easy / Tempo / Long / Free — launch straight into the run (a real gesture,
 * so audio primes). Structured sessions that need setup (Intervals, Guided,
 * Race, Follow a route) and any run on the treadmill (its own switch, Pgm8)
 * live one tap deeper behind "More options", which opens the full
 * RunSetupModal.
 *
 * Runna parity: simple session types are one tap; structured setup is one tap
 * deeper. See scratchpad spec `spec-run-fast-launch.md` §10.
 */
import {
  ArrowLeft,
  ChevronRight,
  Footprints,
  HelpCircle,
  PersonStanding,
  RotateCcw,
  Zap,
  Route,
  SlidersHorizontal,
} from "lucide-react";
import type { ReactNode } from "react";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import ShoeSelector from "./ShoeSelector";
import HeatPanel from "./HeatPanel";
import { haptic } from "@/lib/haptic";
import {
  ACTIVITY_TYPES,
  DIRECT_LAUNCH_TYPES,
  chooserPaceFor,
} from "./runConfigDefaults";
import type { ActivityType } from "@/types/run";
import type { PaceTable } from "@/lib/runPaces";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Footprints,
  PersonStanding,
  Zap,
  Route,
};

interface RunTilePickerProps {
  /** For the personalised pace band on each tile; null when no benchmark. */
  paceTable: PaceTable | null;
  selectedShoeId: string | null;
  onSelectShoe: (shoeId: string) => void;
  onPickType: (type: ActivityType) => void;
  onMoreOptions: () => void;
  onBack: () => void;
  onHelp?: () => void;
  /** RUN-04: the user's recurring launch type (two most recent eligible runs
   *  shared it). Renders a compact "Repeat <type>" recognition row above the
   *  grid — a visible choice through the SAME onPickType gesture path, never
   *  an auto-start. Null/omitted → picker renders exactly as before. */
  repeatType?: ActivityType | null;
  /** The GPS signal, warmed while this screen is open, at the header's
   *  end. */
  gpsSignal?: ReactNode;
  /** A hot or extreme day (heatAdjustment.ts): the heat line and today's
   *  coolest hour still ahead. A free run has no planned targets to adjust
   *  and no session to swap. */
  heat?: {
    level: "hot" | "extreme";
    line: string;
    coolest?: string | null;
  } | null;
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
  heat = null,
}: RunTilePickerProps) {
  const unit = useDistanceUnit();
  const tiles = DIRECT_LAUNCH_TYPES.map((type) =>
    ACTIVITY_TYPES.find((a) => a.type === type)!
  );
  const repeatOpt = repeatType
    ? ACTIVITY_TYPES.find((a) => a.type === repeatType)
    : undefined;
  const repeatBand = repeatOpt
    ? chooserPaceFor(repeatOpt.type, paceTable, unit)
    : null;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-background text-foreground px-4">
      {/* At large text the signal drops under the heading rather than
          pushing it off the screen. */}
      <header className="flex flex-wrap items-center gap-x-2 min-h-14 py-1.5 shrink-0">
        <IconButton
          aria-label="Back"
          variant="ghost"
          icon={<ArrowLeft className="size-5" />}
          onClick={onBack}
        />
        <h1 className="ml-1 text-h1 leading-tight tracking-tight font-extrabold">
          Start a run
        </h1>
        {(gpsSignal || onHelp) && (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-1 max-w-full">
            {gpsSignal}
            {onHelp && (
              <IconButton
                aria-label="How runs work"
                variant="ghost"
                icon={<HelpCircle className="size-5" />}
                onClick={onHelp}
              />
            )}
          </div>
        )}
      </header>

      {/* From the top, under the heading: centred, the tiles left a blank
          third of the screen above them on a tall phone. */}
      <div className="flex-1 flex flex-col gap-3 min-h-0 overflow-y-auto pt-2 pb-[calc(1rem+var(--safe-bottom))]">
        {repeatOpt && (
          /* RUN-04: recognition row for the user's recurring type. Same
             onPickType gesture path as the tiles (audio primes, config via
             buildTileConfig at the call site) — a visible choice, never an
             auto-start. Crisp running-accented border on bg-card instead of
             a full-row pink wash. */
          <button
            type="button"
            onClick={() => {
              haptic();
              onPickType(repeatOpt.type);
            }}
            className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-running/40 bg-card px-4 py-3 text-left surface-flat active:scale-[0.97] transition-transform"
          >
            <RotateCcw
              className="size-5 shrink-0 text-running"
              aria-hidden="true"
            />
            <div className="flex-1 min-w-0">
              <span className="block text-sm font-bold text-foreground">
                Repeat {repeatOpt.name.toLowerCase()}
              </span>
              <span className="text-xs text-muted-foreground">
                {repeatBand ? (
                  <span className="font-mono tabular-nums">{repeatBand}</span>
                ) : (
                  "Your last two runs"
                )}
              </span>
            </div>
            <ChevronRight
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </button>
        )}
        <div className="grid grid-cols-2 gap-2" data-guide-anchor="first-run">
          {tiles.map((opt) => {
            const Icon = ICON_MAP[opt.icon] ?? Footprints;
            const band = chooserPaceFor(opt.type, paceTable, unit);
            return (
              <button
                key={opt.type}
                type="button"
                onClick={() => {
                  haptic();
                  onPickType(opt.type);
                }}
                className="flex min-h-[96px] flex-col items-start justify-between gap-2 rounded-2xl border border-border/50 bg-card p-4 text-left surface-flat dark:border-transparent active:scale-[0.97] transition-transform"
              >
                <Icon className="size-5 text-running" aria-hidden="true" />
                <div>
                  <span className="block text-base font-bold text-foreground">
                    {opt.name}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {band ? (
                      <span className="font-mono tabular-nums">{band}</span>
                    ) : (
                      opt.cardDescription
                    )}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* A hot or extreme day: the heat line, under the tiles so a note
            arriving with the weather never moves them under a thumb. */}
        {heat && (
          <HeatPanel
            level={heat.level}
            line={heat.line}
            coolest={heat.coolest}
          />
        )}

        <Button
          variant="outline"
          fullWidth
          leftIcon={<SlidersHorizontal className="size-4" />}
          onClick={onMoreOptions}
        >
          More options
        </Button>

        <ShoeSelector selectedShoeId={selectedShoeId} onSelect={onSelectShoe} />
      </div>
    </div>
  );
}

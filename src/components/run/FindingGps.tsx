import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { m, useIsPresent } from "framer-motion";
import { LocateFixed, MapPinOff, Play, X } from "lucide-react";
import MapDisc from "@/components/run/MapDisc";
import { TreadmillIcon } from "@/components/icons/TroposIcons";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import { Button } from "@/components/ui/Button";
import type { GPSSignalQuality } from "@/hooks/useGPS";
import { gpsSignalBars, gpsSignalQualityLabel } from "@/lib/gpsSignal";
import { isRoughLocation } from "@/lib/gpsStart";
import { DURATION_FAST, EASE_OUT } from "@/lib/motion";
import { THEME } from "@/lib/theme";
import { cn } from "@/lib/utils";

const BARS = [8, 12, 16, 20] as const;
/** What has just come up under a finger takes no tap for this long: the
 *  sheet after the countdown, which a tap skips, and the rows as the second
 *  one opens. */
const SETTLE_MS = 500;

/** The signal beside the title: the bars, and how sure the phone is. */
function Signal({
  accuracy,
  quality,
}: {
  accuracy: number | null;
  quality: GPSSignalQuality;
}) {
  const { lit, colour } = gpsSignalBars(quality);
  return (
    <span className="flex items-end gap-2 pb-1">
      <span aria-hidden="true" className="flex items-end gap-[3px]">
        {BARS.map((height, i) => (
          <span
            key={height}
            data-lit={i < lit}
            className="w-[6px] rounded-[2px] bg-muted-foreground/30 motion-safe:transition-colors"
            style={{ height, ...(i < lit ? { background: colour } : {}) }}
          />
        ))}
      </span>
      {/* The bars are hidden from VoiceOver, and weak vs good is colour
          and count alone. The quality is named here so it is not. */}
      <span className="sr-only" aria-live="polite">
        {gpsSignalQualityLabel(quality)}
      </span>
      {accuracy !== null && (
        <span className="font-mono text-base font-semibold leading-none tabular-nums text-muted-foreground">
          {`±${Math.round(accuracy).toLocaleString()} m`}
        </span>
      )}
    </span>
  );
}

/** What stands in the middle of the map that shows when there is no place
 *  to mark: the search, or that location is off. Never a circle, which
 *  would read as an accuracy. */
function Middle({ off, cover }: { off: boolean; cover: number }) {
  return (
    <div
      aria-hidden="true"
      className="absolute left-1/2 z-10"
      style={{ top: `calc((100% - ${cover}px) / 2)` }}
    >
      {off ? (
        <span className="absolute flex size-[76px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-card chip-edge">
          <MapPinOff className="size-8 text-muted-foreground" />
        </span>
      ) : (
        <span className="gps-search">
          <span />
          <span />
          <span />
          <LocateFixed />
        </span>
      )}
    </div>
  );
}

/**
 * Finding GPS: a run waiting for the fix its clock starts on (Run25 call 2),
 * on the run's own map (owner, 26 December 2026, DESIGN_DECISIONS §14bc). It
 * was a page of its own with rings that meant nothing, and the map came up
 * new behind the run. The map under this is the run's: when the fix comes
 * the sheet turns into the run's panel and nothing is loaded again.
 *
 * For the first 15 seconds the one thing to do is wait, so Start now is
 * quiet. After that it is the coral button, and Track without GPS opens
 * under On a treadmill, into room kept for it from the start: nothing on
 * the sheet moves under a finger.
 *
 * A location still rough by then is a phone setting and not the sky, which
 * no standing in the open helps: the words say which, and Settings opens
 * above Start now, where nothing under a finger moves for it.
 *
 * Dark in both themes, as the countdown before it and the run after it are.
 */
export default function FindingGps({
  accuracy,
  quality,
  located,
  seconds,
  denied,
  failed,
  native,
  onStartNow,
  onTreadmill,
  onNoGps,
  onOpenSettings,
  onCancel,
  onCoverChange,
}: {
  accuracy: number | null;
  quality: GPSSignalQuality;
  /** The map marks a place, however rough. */
  located: boolean;
  /** How long it has looked. */
  seconds: number;
  denied: boolean;
  /** The phone says it cannot get a signal. */
  failed: boolean;
  native: boolean;
  onStartNow: () => void;
  onTreadmill: () => void;
  onNoGps: () => void;
  onOpenSettings: () => void;
  onCancel: () => void;
  /** How much of the map's foot the sheet covers, in px. */
  onCoverChange: (px: number) => void;
}) {
  const leaving = !useIsPresent();
  const late = seconds >= 15 || failed;
  const rough = late && isRoughLocation(accuracy);
  /* Which of the two the timer has been round for. */
  const now = late ? "late" : "early";
  const [settled, setSettled] = useState<typeof now | null>(null);
  useEffect(() => {
    const id = window.setTimeout(() => setSettled(now), SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [now]);

  const sheetRef = useRef<HTMLDivElement>(null);
  const [cover, setCover] = useState(0);
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet || leaving) return;
    const measure = () => {
      setCover(sheet.offsetHeight);
      onCoverChange(sheet.offsetHeight);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [leaving, onCoverChange]);

  const noGps = (
    <SettingsRow
      icon={MapPinOff}
      tone="running"
      label="Track without GPS"
      description="Record time and enter distance afterwards."
      onClick={onNoGps}
    />
  );
  const treadmill = (
    <SettingsRow
      icon={TreadmillIcon}
      tone="running"
      label="On a treadmill"
      description="Record an indoor run."
      onClick={onTreadmill}
    />
  );

  const openSettings = (
    <Button
      variant="neutral"
      size="lg"
      fullWidth
      className="mt-5"
      onClick={onOpenSettings}
    >
      Open Settings
    </Button>
  );

  let words: ReactNode;
  if (denied) {
    words = (
      <>
        <h2 className="text-h2 font-extrabold">
          <span role="status">Location is off for Tropos</span>
        </h2>
        <p className="mt-2 text-base leading-snug text-muted-foreground">
          {native
            ? "Turn it on in Settings and this run records your route, distance and pace."
            : "Allow location for this site in your browser’s settings and this run records your route, distance and pace."}
        </p>
        {native && openSettings}
        <SettingsGroup className="mt-4">
          {noGps}
          {treadmill}
        </SettingsGroup>
      </>
    );
  } else {
    words = (
      <>
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <h2 className="text-h2 font-extrabold">
            <span role="status">
              {rough
                ? native
                  ? "Precise Location looks off"
                  : "Only a rough location"
                : late
                  ? "Still looking"
                  : "Finding GPS"}
            </span>
          </h2>
          <Signal accuracy={accuracy} quality={quality} />
        </div>
        {rough ? (
          <p className="mt-2 text-base leading-snug text-muted-foreground">
            {native
              ? "Turn it on for Tropos in Settings to record your route and distance."
              : "Allow a precise location for this site in your browser’s settings to record your route and distance."}
          </p>
        ) : (
          <>
            <p className="mt-2 text-base font-medium leading-snug">
              Your run starts by itself when GPS finds you.
            </p>
            <p className="text-base leading-snug text-muted-foreground">
              {failed
                ? "Can’t get a GPS signal right now. Move outside, or track without GPS below."
                : "Stand in the open, away from buildings."}
            </p>
          </>
        )}
        {rough && native && openSettings}
        <Button
          variant={late && !(rough && native) ? "sport" : "secondary"}
          size="lg"
          fullWidth
          className={rough && native ? "mt-3" : "mt-5"}
          leftIcon={<Play className="size-[17px] fill-current" aria-hidden />}
          onClick={onStartNow}
        >
          Start now
        </Button>
        <p className="mt-2 text-center text-xs leading-snug text-muted-foreground">
          Time starts now. Distance waits for GPS.
        </p>
        {/* Both rows, unseen, keep the room the second one opens into. */}
        <div className="mt-4 grid">
          <div
            aria-hidden="true"
            inert
            className="invisible col-start-1 row-start-1"
          >
            <SettingsGroup>
              {treadmill}
              {noGps}
            </SettingsGroup>
          </div>
          <SettingsGroup
            className={cn(
              "gps-ways col-start-1 row-start-1",
              late && settled !== "late" && "pointer-events-none"
            )}
          >
            {treadmill}
            {late && noGps}
          </SettingsGroup>
        </div>
      </>
    );
  }

  return (
    <m.div
      className="dark on-photo on-stage pointer-events-none absolute inset-0 z-40 text-foreground"
      exit={{ opacity: 0 }}
      transition={{ duration: DURATION_FAST, ease: EASE_OUT }}
      inert={leaving}
    >
      {!leaving && !located && <Middle off={denied} cover={cover} />}
      {!leaving && (
        <MapDisc
          aria-label="Cancel"
          icon={X}
          onClick={onCancel}
          className="pointer-events-auto absolute left-[calc(var(--safe-left)+1rem)] top-[calc(var(--safe-top)+0.75rem)]"
        />
      )}
      <div
        ref={sheetRef}
        className={cn(
          "absolute inset-x-0 bottom-0",
          settled && "pointer-events-auto"
        )}
        style={leaving ? { height: cover } : undefined}
      >
        {/* The map runs into the sheet. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-full h-16 translate-y-6 bg-gradient-to-t from-background to-transparent"
        />
        <div
          className="sheet-surface relative h-full max-h-[calc(100svh-var(--safe-top)-4.5rem)] touch-pan-y overflow-y-auto rounded-t-3xl px-[16px] pb-[calc(var(--safe-bottom)+1.25rem)] pl-[calc(var(--safe-left)+16px)] pr-[calc(var(--safe-right)+16px)] pt-6"
          style={{
            background: `linear-gradient(180deg, ${THEME.surface} 0%, ${THEME.bg} 100%)`,
          }}
        >
          {!leaving && words}
        </div>
      </div>
    </m.div>
  );
}
